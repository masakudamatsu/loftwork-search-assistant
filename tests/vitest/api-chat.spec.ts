import { describe, test, expect, vi, beforeEach } from "vitest";
import { streamText, convertToModelMessages } from "ai";

// Use vi.hoisted to ensure the mock is available before the module is imported
const { mockCreateOpenAI } = vi.hoisted(() => ({
  mockCreateOpenAI: vi.fn().mockReturnValue(vi.fn()),
}));

// Mock dependencies
vi.mock("ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("ai")>();
  return {
    ...original,
    streamText: vi.fn().mockReturnValue({
      toUIMessageStreamResponse: vi.fn().mockReturnValue(new Response()),
    }),
    convertToModelMessages: vi.fn().mockReturnValue([]),
  };
});

vi.mock("@/lib/ai", () => ({
  getRelevantContext: vi.fn().mockResolvedValue("Mocked context"),
}));

// Mock the providers
vi.mock("@ai-sdk/openai", () => ({
  createOpenAI: mockCreateOpenAI,
}));

describe("Chat API Route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Use dummy keys for testing
    process.env.HF_TOKEN = "hf-test-token";
  });

  test("should use the Hugging Face (OpenAI-compatible) provider", async () => {
    // Import the handler INSIDE the test to ensure mocks are active
    const { POST } = await import("@/app/api/chat/route");

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    await POST(req);

    // After migration, we expect createOpenAI to have been called for Hugging Face
    expect(mockCreateOpenAI).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: "https://router.huggingface.co/v1/",
        apiKey: "hf-test-token",
      }),
    );

    // Verify streamText was called
    expect(streamText).toHaveBeenCalled();
  });

  test("should include recency and date-citation instructions in the system prompt", async () => {
    const { POST } = await import("@/app/api/chat/route");

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    await POST(req);

    const systemMessage = vi.mocked(streamText).mock.calls[0][0]
      .messages[0] as { role: string; content: string };

    expect(systemMessage.content).toContain("Date:");
    expect(systemMessage.content).toMatch(/prefer.*recent/i);
    expect(systemMessage.content).toContain("(YYYY-MM-DD)");
    expect(systemMessage.content).toContain("(n.d.)");
  });

  test("should instruct the LLM to cite sources using reusable footnote markers", async () => {
    const { POST } = await import("@/app/api/chat/route");

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    await POST(req);

    const systemMessage = vi.mocked(streamText).mock.calls[0][0]
      .messages[0] as { role: string; content: string };

    // Teaches the [^n] footnote marker syntax, not a direct inline link
    expect(systemMessage.content).toContain("[^1]");
    expect(systemMessage.content).toMatch(/footnote/i);
    // Teaches that a source cited again later must reuse its original number
    expect(systemMessage.content).toMatch(/reuse|same number|already cited/i);
  });

  test("should strip reasoning parts from prior turns before converting messages for the model", async () => {
    const { POST } = await import("@/app/api/chat/route");

    // A realistic second-turn payload: the prior assistant turn (from a
    // reasoning model like gpt-oss-20b) carries a "reasoning" part alongside
    // its "text" part, exactly as `useChat` stores it after streaming.
    const messages = [
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "京都オフィスについて教えてください" }],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "reasoning",
            text: "internal reasoning trace",
            providerMetadata: { openai: { itemId: "rs_123" } },
          },
          { type: "text", text: "京都オフィスは..." },
        ],
      },
      {
        id: "u2",
        role: "user",
        parts: [{ type: "text", text: "メンバーは誰ですか？" }],
      },
    ];

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages }),
    });

    await POST(req);

    const sentMessages = vi.mocked(convertToModelMessages).mock.calls[0][0] as any[];
    const assistantMessage = sentMessages.find((m) => m.id === "a1");

    expect(assistantMessage.parts).not.toContainEqual(
      expect.objectContaining({ type: "reasoning" }),
    );
    expect(assistantMessage.parts).toContainEqual(
      expect.objectContaining({ type: "text", text: "京都オフィスは..." }),
    );
  });

  test("should strip provider metadata (itemId) from a prior turn's text part before converting messages for the model", async () => {
    const { POST } = await import("@/app/api/chat/route");

    // A real assistant turn's "text" part also carries a providerMetadata.openai.itemId
    // (confirmed against the live Hugging Face stream). @ai-sdk/openai's converter
    // turns a text part with an itemId into the same kind of unresolvable
    // `item_reference` as a reasoning part, so this metadata must be stripped too —
    // not just the "reasoning" part type.
    const messages = [
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "京都オフィスについて教えてください" }],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "text",
            text: "京都オフィスは...",
            providerMetadata: { openai: { itemId: "msg_123" } },
          },
        ],
      },
      {
        id: "u2",
        role: "user",
        parts: [{ type: "text", text: "メンバーは誰ですか？" }],
      },
    ];

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages }),
    });

    await POST(req);

    const sentMessages = vi.mocked(convertToModelMessages).mock.calls[0][0] as any[];
    const assistantMessage = sentMessages.find((m) => m.id === "a1");

    expect(assistantMessage.parts).toContainEqual({
      type: "text",
      text: "京都オフィスは...",
    });
  });
});
