import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import * as aiLib from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import {
  InferenceClient,
  InferenceClientProviderApiError,
} from "@huggingface/inference";

// Mock the dependencies
vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn(),
  },
}));

// Use vi.hoisted to ensure the mock is available before vi.mock is called
const { mockFeatureExtraction } = vi.hoisted(() => ({
  mockFeatureExtraction: vi.fn(),
}));

// Mock the '@huggingface/inference' package
vi.mock("@huggingface/inference", () => {
  // Minimal stand-in for the real error class, which carries
  // `.httpResponse.status` (see @huggingface/inference/dist/esm/errors.d.ts),
  // so generateEmbedding's `instanceof` check has something real to match.
  class InferenceClientProviderApiError extends Error {
    httpResponse: { status: number };
    constructor(message: string, status: number) {
      super(message);
      this.httpResponse = { status };
    }
  }

  return {
    InferenceClient: vi.fn().mockImplementation(() => ({
      featureExtraction: mockFeatureExtraction,
    })),
    InferenceClientProviderApiError,
  };
});

describe("AI Library", () => {
  beforeEach(() => {
    // Use resetAllMocks (not clearAllMocks): several tests below queue
    // mockResolvedValueOnce/mockRejectedValueOnce handlers that the
    // current (pre-retry) code doesn't fully consume in one call, and
    // clearAllMocks doesn't clear that queue — only resetAllMocks does.
    vi.resetAllMocks();
  });

  afterEach(() => {
    // Guard against a failed test leaving fake timers active for later tests
    vi.useRealTimers();
  });

  describe("generateEmbedding", () => {
    test("should generate a valid embedding vector", async () => {
      const mockEmbedding = Array(1024).fill(0.1);
      mockFeatureExtraction.mockResolvedValue(mockEmbedding);

      const embedding = await aiLib.generateEmbedding("Hello, world!");

      expect(mockFeatureExtraction).toHaveBeenCalledWith({
        model: expect.any(String),
        inputs: "Hello, world!",
      });
      expect(embedding).toEqual(mockEmbedding);
    });

    test("should retry on a transient 5xx error and succeed", async () => {
      vi.useFakeTimers();
      const mockEmbedding = Array(1024).fill(0.2);
      mockFeatureExtraction
        .mockRejectedValueOnce(
          new InferenceClientProviderApiError("Gateway Timeout", 504),
        )
        .mockResolvedValueOnce(mockEmbedding);

      const promise = aiLib.generateEmbedding("Retry me");
      await vi.runAllTimersAsync();
      const embedding = await promise;

      expect(embedding).toEqual(mockEmbedding);
      expect(mockFeatureExtraction).toHaveBeenCalledTimes(2);
    });

    test("should throw after exhausting retries on a persistent 5xx error", async () => {
      vi.useFakeTimers();
      const persistentError = new InferenceClientProviderApiError(
        "Gateway Timeout",
        504,
      );
      mockFeatureExtraction.mockRejectedValue(persistentError);

      const promise = aiLib.generateEmbedding("Always fails");
      // Attach the rejection handler now (before advancing timers) so the
      // eventual rejection is never briefly unhandled.
      const assertion = expect(promise).rejects.toBe(persistentError);
      await vi.runAllTimersAsync();
      await assertion;

      expect(mockFeatureExtraction).toHaveBeenCalledTimes(3);
    });

    test("should not retry on a non-transient (4xx) error", async () => {
      const clientError = new InferenceClientProviderApiError(
        "Bad Request",
        400,
      );
      mockFeatureExtraction.mockRejectedValue(clientError);

      await expect(aiLib.generateEmbedding("Bad input")).rejects.toBe(
        clientError,
      );
      expect(mockFeatureExtraction).toHaveBeenCalledTimes(1);
    });

    test("should retry on a non-HTTP error (e.g. network failure)", async () => {
      vi.useFakeTimers();
      const mockEmbedding = Array(1024).fill(0.3);
      mockFeatureExtraction
        .mockRejectedValueOnce(new Error("network error"))
        .mockResolvedValueOnce(mockEmbedding);

      const promise = aiLib.generateEmbedding("Network blip");
      await vi.runAllTimersAsync();
      const embedding = await promise;

      expect(embedding).toEqual(mockEmbedding);
      expect(mockFeatureExtraction).toHaveBeenCalledTimes(2);
    });
  });

  describe("getRelevantContext", () => {
    test("should return formatted context from mocked data", async () => {
      const mockEmbedding = Array(1024).fill(0.1);
      const mockRpcData = [
        {
          content: "This is the first document.",
          url: "https://example.com/page1",
          publication_date: "2024-03-10",
        },
        {
          content: "This is the second document.",
          url: "https://example.com/page2",
          publication_date: "2023-11-02",
        },
      ];
      const expectedOutput = `Date: 2024-03-10
This is the first document.

---

Date: 2023-11-02
This is the second document.`;

      // Mock InferenceClient to return a predictable embedding
      mockFeatureExtraction.mockResolvedValue(mockEmbedding);

      // Mock Supabase response
      vi.mocked(supabase.rpc).mockResolvedValue({
        data: mockRpcData,
        error: null,
        status: 200,
        statusText: "OK",
        count: mockRpcData.length,
      });

      const context = await aiLib.getRelevantContext("What are the documents?");

      // Verify HF was called (proving generateEmbedding was called)
      expect(mockFeatureExtraction).toHaveBeenCalledWith({
        model: expect.any(String),
        inputs: "What are the documents?",
      });

      // Verify Supabase RPC was called with the mocked embedding
      expect(supabase.rpc).toHaveBeenCalledWith("match_documents", {
        query_embedding: mockEmbedding,
        match_threshold: 0.5,
        match_count: 10,
      });

      expect(context.trim()).toBe(expectedOutput.trim());
    });

    test("should render 'Date: Unknown' when publication_date is null", async () => {
      const mockEmbedding = Array(1024).fill(0.15);
      const mockRpcData = [
        {
          content: "Doc with no date.",
          url: "https://example.com/page3",
          publication_date: null,
        },
      ];

      mockFeatureExtraction.mockResolvedValue(mockEmbedding);
      vi.mocked(supabase.rpc).mockResolvedValue({
        data: mockRpcData,
        error: null,
        status: 200,
        statusText: "OK",
        count: mockRpcData.length,
      });

      const context = await aiLib.getRelevantContext("Query with no date");

      expect(context.trim()).toBe("Date: Unknown\nDoc with no date.");
    });

    test("should handle no documents found", async () => {
      const mockEmbedding = Array(1024).fill(0.2);
      mockFeatureExtraction.mockResolvedValue(mockEmbedding);
      vi.mocked(supabase.rpc).mockResolvedValue({
        data: [],
        error: null,
        status: 200,
        statusText: "OK",
        count: 0,
      });

      const context = await aiLib.getRelevantContext("No matching query");

      expect(context).toBe("No relevant context found.");
    });

    test("should throw an error if the RPC fails", async () => {
      const mockEmbedding = Array(1024).fill(0.3);
      const mockError = {
        message: "Database connection failed",
        details: "The database is not reachable.",
        hint: "Check the connection string.",
        code: "500",
        name: "PostgrestError",
      };

      mockFeatureExtraction.mockResolvedValue(mockEmbedding);
      vi.mocked(supabase.rpc).mockResolvedValue({
        data: null,
        error: mockError,
        status: 500,
        statusText: "Internal Server Error",
        count: null,
      });

      await expect(
        aiLib.getRelevantContext("Query that will fail"),
      ).rejects.toThrow(
        "Failed to match documents: Database connection failed",
      );
    });
  });
});
