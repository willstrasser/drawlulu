import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import { isWordCard, type WordCard } from "@/lib/cards";
import { log } from "@/lib/logger";

/**
 * Claude via Vercel AI Gateway (Anthropic Messages API), for one billing
 * balance, spend limits and request logs that outlive Hobby's log retention.
 * Authenticates with AI_GATEWAY_API_KEY when set, else the project's OIDC
 * token (automatic on Vercel; `vercel env pull` locally, valid 12h). Built
 * per call so a long-running step picks up a refreshed token.
 */
async function gatewayClient(): Promise<Anthropic> {
  const apiKey = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  return new Anthropic({ apiKey, baseURL: "https://ai-gateway.vercel.sh" });
}

const MIN_TABOOS = 5;
const MAX_CONTINUATIONS = 3;
// Searches per call. Each one adds a round trip; 8 pushed a 12-card run to
// ~230s against the 300s function limit.
const MAX_SEARCHES = 5;

export type GenerateCardsInput = {
  total: number;
  /** Category → how many cards it is short of the target. */
  deficits: Map<string, number>;
  /** Every category currently in the deck. */
  categories: string[];
  /** Objectives already in the deck (any state) — must not be repeated. */
  existingObjectives: string[];
  /**
   * Epoch ms by which generation must finish. Each request's timeout is the
   * time left, with no retries, so a slow run fails with an error instead of
   * being killed at the function's duration limit.
   */
  deadline: number;
  /** The run's date, so picks are topical and in season. */
  today: Date;
};

export async function generateCards({
  total,
  deficits,
  categories,
  existingObjectives,
  deadline,
  today,
}: GenerateCardsInput): Promise<WordCard[]> {
  const shortList = [...deficits]
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `- ${c}: needs ${n}`)
    .join("\n");
  const todayLabel = today.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  const prompt = `You are refreshing the card deck for Drawlulu, a party game where one player writes a prompt for an AI image generator so the others can guess a target word, without using any of that card's taboo words.

Today is ${todayLabel}. Use web search to find what people are talking about right now (this week's news, releases, sports, memes, culture), and mix that with evergreen ideas that are fun to draw. Produce exactly ${total} new cards.

Fit the date:
- "Current Events" cards must be things people have been talking about in the last few weeks that most players will have heard of, and will still recognise in a month or two. A person or thing that is merely famous is not current. Keep it party-friendly and drawable: big releases, sports moments, viral trends, cultural moments, notable launches. No disasters, accidents, crimes, wars or partisan politics.
- Seasonal picks (holidays, events, weather, sports seasons) should fall within roughly the next two months, not other times of year.

Categories in the deck: ${categories.join(", ")}.
${shortList ? `These categories are running low — prioritise them:\n${shortList}\n` : ""}
You may introduce at most one new category if a trending theme clearly deserves it; otherwise use the existing names exactly.

Never reuse any of these objectives (or trivial variants of them):
${existingObjectives.join("; ")}

Each card:
- "objective": a person, title, place, thing or concept most players would recognise and that can be depicted in an image. Avoid obscure niche picks and news that will be stale within a week.
- "category": a category name.
- "taboos": 8 entries, the words a player would most want to use, ordered from most obvious (relevancyScore 10) down to 3.

Reply with ONLY a raw JSON array of ${total} objects shaped like
{"objective": "...", "category": "...", "taboos": [{"word": "...", "relevancyScore": 10}, ...]}
with no markdown, code fences or commentary.`;

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: prompt },
  ];
  const client = await gatewayClient();
  let response: Anthropic.Message | undefined;

  // Server-side web search can pause long turns; resend to let it continue.
  for (let i = 0; i <= MAX_CONTINUATIONS; i++) {
    const timeout = deadline - Date.now();
    if (timeout <= 0) throw new Error("Generation ran out of time");
    response = await client.messages.create(
      {
        model: "anthropic/claude-sonnet-4.6",
        max_tokens: 16000,
        thinking: { type: "adaptive" },
        // Picking well-known, drawable trends doesn't need deep reasoning;
        // medium is markedly faster than the default high.
        output_config: { effort: "medium" },
        tools: [
          {
            type: "web_search_20260209",
            name: "web_search",
            max_uses: MAX_SEARCHES,
          },
        ],
        messages,
      },
      { timeout, maxRetries: 0 },
    );
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }

  if (!response || response.stop_reason !== "end_turn") {
    throw new Error(`Generation stopped early: ${response?.stop_reason}`);
  }

  // With web search the reply is split across several text blocks around the
  // search results; the JSON array is in the text after the last search.
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end <= start) {
    throw new Error("No JSON array in generation response");
  }

  const parsed: unknown = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(parsed)) throw new Error("Generation was not an array");

  const cards = parsed.filter(
    (c): c is WordCard =>
      isWordCard(c) &&
      c.objective.trim() !== "" &&
      c.category.trim() !== "" &&
      c.taboos.length >= MIN_TABOOS,
  );
  if (cards.length < parsed.length) {
    log.warn("cron/refresh-cards", "Dropped malformed generated cards", {
      dropped: parsed.length - cards.length,
    });
  }
  return cards;
}
