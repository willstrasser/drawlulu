/**
 * E2E: one human plays a full round against the AI player ("Lulu").
 *
 * With MOCK_AI=true the AI writes a canned prompt and, on each image it can
 * guess, submits one wrong guess and then the right answer — exercising the
 * whole path without Claude: lobby toggle, background prompt (aiSubmitted),
 * server-pushed guesses in the live feed, scoring, and the scoreboard.
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { signInAsHost } from "./helpers/auth";
import { cleanGameData } from "./helpers/db";

const AI_NAME = "Lulu 🤖";

let hostCtx: BrowserContext;
let host: Page;

test.beforeEach(async ({ browser }) => {
  hostCtx = await browser.newContext();
  host = await hostCtx.newPage();
  await signInAsHost(host);
});

test.afterEach(async () => {
  await hostCtx.close();
  await cleanGameData();
});

test("one player can play a round against the AI player", async () => {
  test.setTimeout(150_000);

  // ── Lobby: solo host adds the AI, which makes two players ─────────────────
  await host.getByRole("button", { name: "Create Game" }).click();
  await host.waitForURL(/\/game\//);
  await expect(host.getByText("Game Lobby")).toBeVisible();

  const start = host.getByRole("button", { name: /players|category|Start/ });
  await expect(start).toHaveAccessibleName("Need at least 2 players");
  await host
    .getByRole("button", { name: `Add ${AI_NAME} (AI player)` })
    .click();
  await expect(
    host.getByRole("listitem").filter({ hasText: AI_NAME }),
  ).toBeVisible();
  await expect(host.getByRole("heading", { name: /Players/ })).toContainText(
    "2",
  );

  const category = host.getByRole("button", { name: "Test Category" });
  await expect(category).toBeEnabled({ timeout: 15_000 });
  await category.click();
  await expect(start).toHaveAccessibleName("Start Game");
  await start.click();

  // ── Prompting: the AI submits in the background; the human submits ────────
  await expect(host.getByText("Your target word is:")).toBeVisible({
    timeout: 20_000,
  });
  await host
    .getByPlaceholder("Describe an image that hints at your target word...")
    .fill("A glowing circle high in the night sky");
  await host.getByRole("button", { name: "Submit Prompt" }).click();

  // Both in → timer skips → generating → guessing.
  await expect(host.getByText("Image 1 of 2")).toBeVisible({ timeout: 45_000 });

  // ── Guessing: two images, one each ────────────────────────────────────────
  const expire = host.getByRole("button", {
    name: "Expire Timer (skip phase)",
  });
  for (let imageNum = 1; imageNum <= 2; imageNum++) {
    await expect(host.getByText(`Image ${imageNum} of 2`)).toBeVisible({
      timeout: 30_000,
    });

    if (await host.getByText("This is your image!").isVisible()) {
      // The AI guesses the human's image: one miss, then the right answer.
      // As the only guesser, its correct guess ends the image early and the
      // reveal moves on by itself.
      await expect(host.getByText(`${AI_NAME}:`).first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        host.getByText(/Guessed correctly! \(\+\d+pts\)/),
      ).toBeVisible({ timeout: 30_000 });
    } else {
      // The AI's own image: it never guesses it; the human tries, then the
      // host skips the timer and the reveal.
      await host.getByPlaceholder("Type your guess...").fill("definitelywrong");
      await host.getByRole("button", { name: "Guess!" }).click();
      await expect(expire).toBeEnabled({ timeout: 10_000 });
      await expire.click(); // guessing → revealing
      await expect(expire).toBeEnabled({ timeout: 5_000 });
      await expire.click(); // revealing → next image / scoreboard
    }
  }

  // ── Scoreboard: the AI scored for its correct guess ───────────────────────
  await expect(host.getByText("Round 1 Results")).toBeVisible({
    timeout: 30_000,
  });
  const aiRow = host.getByText(AI_NAME).first();
  await expect(aiRow).toBeVisible();
  // One wrong guess then a correct first-place guess: 100 points.
  await expect(host.getByText("+100pts")).toBeVisible();
});
