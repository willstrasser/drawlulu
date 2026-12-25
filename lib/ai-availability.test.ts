import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai-gateway", () => ({
  AI_GATEWAY_URL: "https://gateway.test",
  aiGatewayCredential: async () => "test-token",
}));
vi.mock("@/lib/logger", () => ({ log: { error: () => {} } }));

// The module caches its answer, so load a fresh copy per test.
async function check() {
  const { isAiPlayerAvailable } = await import("./ai-availability");
  return isAiPlayerAvailable();
}

function stubBalance(response: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(response));
}

describe("isAiPlayerAvailable", () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env.MOCK_AI;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is available with enough credit", async () => {
    stubBalance(async () => Response.json({ balance: "16.47" }));
    expect(await check()).toBe(true);
  });

  it("sits out below the reserve", async () => {
    stubBalance(async () => Response.json({ balance: "0.42" }));
    expect(await check()).toBe(false);
  });

  it("sits out when the balance can't be checked", async () => {
    stubBalance(async () => new Response("nope", { status: 500 }));
    expect(await check()).toBe(false);
    stubBalance(async () => {
      throw new Error("network down");
    });
    vi.resetModules();
    expect(await check()).toBe(false);
  });

  it("caches the answer briefly", async () => {
    const fetchMock = vi.fn(async () => Response.json({ balance: "5" }));
    vi.stubGlobal("fetch", fetchMock);
    await check();
    await check();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is always available in tests with MOCK_AI", async () => {
    process.env.MOCK_AI = "true";
    stubBalance(async () => Response.json({ balance: "0" }));
    expect(await check()).toBe(true);
  });
});
