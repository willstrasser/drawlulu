import { db } from "@/lib/db";
import { rounds, prompts } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { generateImage } from "@/lib/image-gen";
import { isTrolled, trollPrompt } from "@/lib/troll";
import { withGameContext } from "@/lib/api/with-game-context";
import { jsonResponse } from "@/lib/api/json";
import { log } from "@/lib/logger";

const MOCK_IMAGE = "https://placehold.co/512x512.png";

export const POST = withGameContext(
  { requireRound: true, requireHost: true },
  async (_request, { round }) => {
    const roundPrompts = await db
      .select()
      .from(prompts)
      .where(eq(prompts.roundId, round!.id));

    const results = await Promise.allSettled(
      roundPrompts.map(async (p) => {
        // No real prompt? The AI draws someone failing at it instead, and
        // the player is stuck with that image.
        const imagePrompt = isTrolled(p.sanitizedPrompt)
          ? trollPrompt(p.targetWord)
          : p.sanitizedPrompt!;
        const imageUrl =
          process.env.MOCK_IMAGES === "true"
            ? MOCK_IMAGE
            : await generateImage(imagePrompt, p.id).catch((error) => {
                // One retry: a transient failure otherwise leaves the player
                // with "No image generated" for the whole round.
                log.error(
                  "generate",
                  "Image generation failed; retrying",
                  error,
                  {
                    promptId: p.id,
                  },
                );
                return generateImage(imagePrompt, p.id);
              });
        await db.update(prompts).set({ imageUrl }).where(eq(prompts.id, p.id));
        return { promptId: p.id, imageUrl };
      }),
    );

    const generated: { promptId: string; imageUrl: string }[] = [];
    for (const [i, r] of results.entries()) {
      if (r.status === "rejected") {
        log.error("generate", "Image generation failed for prompt", r.reason, {
          promptId: roundPrompts[i]?.id,
        });
      } else {
        generated.push(r.value);
      }
    }

    await db
      .update(rounds)
      .set({ status: "guessing" })
      .where(eq(rounds.id, round!.id));

    return jsonResponse({ generated });
  },
);
