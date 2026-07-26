import { describe, test, expect, vi } from "vitest";
import {
  loadFrontierState,
  recordFrontierUpdate,
  clearFrontier,
  CRAWL_FRONTIER_TABLE,
  SupabaseClientInterface,
} from "@/lib/frontier";

// --- Mocks ---

const createMockFrontierClient = () => {
  const rangeMock = vi.fn().mockResolvedValue({ data: [], error: null });
  const selectMock = vi.fn().mockReturnValue({ range: rangeMock });
  const upsertMock = vi.fn().mockResolvedValue({ error: null });
  const neqMock = vi.fn().mockResolvedValue({ error: null });
  const deleteMock = vi.fn().mockReturnValue({ neq: neqMock });

  const client: SupabaseClientInterface = {
    from: vi.fn().mockReturnValue({
      select: selectMock,
      upsert: upsertMock,
      delete: deleteMock,
    }),
  };

  return { client, rangeMock, selectMock, upsertMock, deleteMock, neqMock };
};

describe("loadFrontierState", () => {
  test("splits rows by status into queue and visited", async () => {
    const { client, rangeMock } = createMockFrontierClient();
    rangeMock.mockResolvedValue({
      data: [
        { url: "https://example.com/a", status: "discovered" },
        { url: "https://example.com/b", status: "visited" },
        { url: "https://example.com/c", status: "discovered" },
      ],
      error: null,
    });

    const result = await loadFrontierState(client);

    expect(result.queue).toEqual([
      "https://example.com/a",
      "https://example.com/c",
    ]);
    expect(result.visited).toEqual(["https://example.com/b"]);
    expect(client.from).toHaveBeenCalledWith(CRAWL_FRONTIER_TABLE);
  });

  test("returns an empty queue and visited list when the table is empty", async () => {
    const { client } = createMockFrontierClient();

    const result = await loadFrontierState(client);

    expect(result).toEqual({ queue: [], visited: [] });
  });

  test("paginates past a single page's row cap", async () => {
    const { client, rangeMock } = createMockFrontierClient();
    const pageSize = 2;
    rangeMock
      .mockResolvedValueOnce({
        data: [
          { url: "https://example.com/1", status: "discovered" },
          { url: "https://example.com/2", status: "discovered" },
        ],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ url: "https://example.com/3", status: "visited" }],
        error: null,
      });

    const result = await loadFrontierState(client, pageSize);

    expect(result.queue).toEqual([
      "https://example.com/1",
      "https://example.com/2",
    ]);
    expect(result.visited).toEqual(["https://example.com/3"]);
    expect(rangeMock).toHaveBeenCalledTimes(2);
    expect(rangeMock).toHaveBeenNthCalledWith(1, 0, 1);
    expect(rangeMock).toHaveBeenNthCalledWith(2, 2, 3);
  });

  test("stops paginating and returns what it has so far if a page errors", async () => {
    const { client, rangeMock } = createMockFrontierClient();
    rangeMock
      .mockResolvedValueOnce({
        data: [{ url: "https://example.com/1", status: "discovered" }],
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } });

    const result = await loadFrontierState(client, 1);

    expect(result.queue).toEqual(["https://example.com/1"]);
    expect(rangeMock).toHaveBeenCalledTimes(2);
  });
});

describe("recordFrontierUpdate", () => {
  test("upserts discovered URLs before visited URLs", async () => {
    const { client, upsertMock } = createMockFrontierClient();

    await recordFrontierUpdate(
      {
        discovered: ["https://example.com/child"],
        visitedUrls: ["https://example.com/parent"],
      },
      client,
    );

    expect(upsertMock).toHaveBeenCalledTimes(2);
    const [discoveredCall, visitedCall] = upsertMock.mock.calls;
    expect(discoveredCall[0]).toEqual([
      { url: "https://example.com/child", status: "discovered" },
    ]);
    expect(visitedCall[0][0]).toMatchObject({
      url: "https://example.com/parent",
      status: "visited",
    });
    expect(visitedCall[0][0].visited_at).toBeDefined();
  });

  test("upserts discovered URLs with ignoreDuplicates so an already-visited row is never downgraded", async () => {
    const { client, upsertMock } = createMockFrontierClient();

    await recordFrontierUpdate(
      { discovered: ["https://example.com/child"], visitedUrls: [] },
      client,
    );

    expect(upsertMock).toHaveBeenCalledWith(
      [{ url: "https://example.com/child", status: "discovered" }],
      expect.objectContaining({ onConflict: "url", ignoreDuplicates: true }),
    );
  });

  test("upserts visitedUrls so an existing discovered row is overwritten (no ignoreDuplicates)", async () => {
    const { client, upsertMock } = createMockFrontierClient();

    await recordFrontierUpdate(
      { discovered: [], visitedUrls: ["https://example.com/parent"] },
      client,
    );

    const [, options] = upsertMock.mock.calls[0];
    expect(options?.ignoreDuplicates).not.toBe(true);
  });

  test("skips the discovered upsert call when nothing was discovered", async () => {
    const { client, upsertMock } = createMockFrontierClient();

    await recordFrontierUpdate(
      { discovered: [], visitedUrls: ["https://example.com/parent"] },
      client,
    );

    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(upsertMock).toHaveBeenCalledWith(
      [expect.objectContaining({ url: "https://example.com/parent" })],
      expect.anything(),
    );
  });

  test("skips the visited upsert call when nothing was visited", async () => {
    const { client, upsertMock } = createMockFrontierClient();

    await recordFrontierUpdate(
      { discovered: ["https://example.com/child"], visitedUrls: [] },
      client,
    );

    expect(upsertMock).toHaveBeenCalledTimes(1);
  });

  test("does not throw when the Supabase client returns an error", async () => {
    const { client, upsertMock } = createMockFrontierClient();
    upsertMock.mockResolvedValue({ error: { message: "boom" } });

    await expect(
      recordFrontierUpdate(
        {
          discovered: ["https://example.com/child"],
          visitedUrls: ["https://example.com/parent"],
        },
        client,
      ),
    ).resolves.toBeUndefined();
  });

  test("does not throw when the Supabase client rejects", async () => {
    const { client, upsertMock } = createMockFrontierClient();
    upsertMock.mockRejectedValue(new Error("network failure"));

    await expect(
      recordFrontierUpdate(
        {
          discovered: ["https://example.com/child"],
          visitedUrls: ["https://example.com/parent"],
        },
        client,
      ),
    ).resolves.toBeUndefined();
  });
});

describe("clearFrontier", () => {
  test("issues a full-table delete via a match-everything filter", async () => {
    // PostgREST rejects an unfiltered DELETE ("DELETE requires a WHERE
    // clause") -- neq("url", "") matches every row since url (the primary
    // key) is never an empty string, giving an effective full-table delete.
    // Found via a real 12-hour smoke test: the original unfiltered
    // .delete() call threw this exact PostgREST error after a fully
    // successful crawl, leaving crawl_frontier stuck non-empty.
    const { client, deleteMock, neqMock } = createMockFrontierClient();

    await clearFrontier(client);

    expect(client.from).toHaveBeenCalledWith(CRAWL_FRONTIER_TABLE);
    expect(deleteMock).toHaveBeenCalled();
    expect(neqMock).toHaveBeenCalledWith("url", "");
  });

  test("throws when the delete fails", async () => {
    const { client, neqMock } = createMockFrontierClient();
    neqMock.mockResolvedValue({ error: { message: "boom" } });

    await expect(clearFrontier(client)).rejects.toThrow();
  });
});
