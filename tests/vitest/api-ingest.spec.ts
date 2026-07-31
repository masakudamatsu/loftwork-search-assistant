import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import {
  GET,
  POST,
  LOFTWORK_ENTRY_URLS,
  LOFTWORK_QUERY_PARAM_EXCEPTIONS,
  isLoftworkContentUrl,
} from "@/app/api/ingest/route";
import { NextRequest } from "next/server";
import { crawlWebsite } from "@/lib/crawler";
import { loadFrontierState, clearFrontier } from "@/lib/frontier";

// Mock dependencies
vi.mock("@/lib/crawler", () => ({
  crawlWebsite: vi.fn(),
}));

vi.mock("@/lib/ingestion", () => ({
  ingestData: vi.fn(),
}));

vi.mock("@/lib/ai", () => ({
  generateEmbedding: vi.fn(),
}));

vi.mock("@/lib/frontier", () => ({
  loadFrontierState: vi.fn(),
  recordFrontierUpdate: vi.fn(),
  clearFrontier: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      insert: vi.fn().mockResolvedValue({ error: null }),
    }),
  },
}));

describe("Ingest API (GET)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    vi.clearAllMocks();
    (loadFrontierState as any).mockResolvedValue({ queue: [], visited: [] });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test("should return 401 if Authorization header is missing", async () => {
    process.env.CRON_SECRET = "secret123";
    const req = new NextRequest("http://localhost/api/ingest");

    // @ts-ignore - GET might not exist yet
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  test("should return 401 if Authorization header is invalid", async () => {
    process.env.CRON_SECRET = "secret123";
    const req = new NextRequest("http://localhost/api/ingest", {
      headers: { Authorization: "Bearer wrong-secret" },
    });

    // @ts-ignore
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  test("should trigger a full-domain, multi-language Loftwork crawl when authorized", async () => {
    process.env.CRON_SECRET = "secret123";
    process.env.CRAWL_LIMIT = "100";

    // A non-empty frontier proves the loaded state actually flows into
    // crawlWebsite, not just an empty default that would pass accidentally.
    const frontierState = {
      queue: ["https://loftwork.com/jp/case/resumed"],
      visited: ["https://loftwork.com/jp/"],
    };
    (loadFrontierState as any).mockResolvedValue(frontierState);
    (crawlWebsite as any).mockResolvedValue(new Set(["http://example.com"]));

    const req = new NextRequest("http://localhost/api/ingest", {
      headers: { Authorization: "Bearer secret123" },
    });

    // @ts-ignore
    const res = await GET(req);
    expect(res.status).toBe(200);

    // Seeded with all three language entry points, index/listing pages
    // excluded from content scraping via isLoftworkContentUrl (their links
    // are still followed by crawlWebsite regardless), query params
    // stripped, and siteOptions carrying the one Loftwork-specific
    // query-param exception (the Groups filter view, which isn't reachable
    // without its query string) plus the site's content-wrapper selector
    // (loftwork.com pages have no <main>; .mainContents is the template's
    // stable content wrapper across all page types). The 7th/8th args
    // resume a previous crawl: the frontier state loaded from Supabase, and
    // a callback that persists frontier changes as the crawl progresses.
    expect(crawlWebsite).toHaveBeenCalledWith(
      LOFTWORK_ENTRY_URLS,
      100,
      expect.any(Function),
      isLoftworkContentUrl,
      true,
      {
        queryParamExceptions: LOFTWORK_QUERY_PARAM_EXCEPTIONS,
        contentSelector: ".mainContents",
      },
      frontierState,
      expect.any(Function),
    );

    // A completed crawl clears the frontier table, so a future invocation
    // starts fresh instead of resuming a crawl that already finished.
    expect(clearFrontier).toHaveBeenCalled();
  });

  test("should not clear the frontier if the crawl fails", async () => {
    process.env.CRON_SECRET = "secret123";
    (crawlWebsite as any).mockRejectedValue(new Error("crawl exploded"));

    const req = new NextRequest("http://localhost/api/ingest", {
      headers: { Authorization: "Bearer secret123" },
    });

    // @ts-ignore
    const res = await GET(req);

    expect(res.status).toBe(500);
    // Leaving the frontier table populated on failure is what lets the next
    // invocation resume instead of restarting the whole crawl from scratch.
    expect(clearFrontier).not.toHaveBeenCalled();
  });
});

describe("Ingest API (POST)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test("should return 401 if Authorization header is missing", async () => {
    process.env.CRON_SECRET = "secret123";
    const req = new NextRequest("http://localhost/api/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: "https://example.com" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(crawlWebsite).not.toHaveBeenCalled();
  });

  test("should return 401 if Authorization header is invalid", async () => {
    process.env.CRON_SECRET = "secret123";
    const req = new NextRequest("http://localhost/api/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-secret",
      },
      body: JSON.stringify({ baseUrl: "https://example.com" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(crawlWebsite).not.toHaveBeenCalled();
  });

  test("should crawl the given baseUrl when authorized", async () => {
    process.env.CRON_SECRET = "secret123";
    (crawlWebsite as any).mockResolvedValue(new Set(["https://example.com"]));

    const req = new NextRequest("http://localhost/api/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer secret123",
      },
      body: JSON.stringify({ baseUrl: "https://example.com" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(crawlWebsite).toHaveBeenCalled();
  });
});

describe("isLoftworkContentUrl", () => {
  const mockIndexUrls = [
    "https://example.com/index-a",
    "https://example.com/index-b",
  ];
  const mockPathPrefixes = ["https://example.com/archive/"];

  test("returns false for a URL in the exact index-page list", () => {
    expect(
      isLoftworkContentUrl(
        "https://example.com/index-a",
        mockIndexUrls,
        mockPathPrefixes,
      ),
    ).toBe(false);
  });

  test("returns false for a URL under an index-page path prefix", () => {
    expect(
      isLoftworkContentUrl(
        "https://example.com/archive/some-tag",
        mockIndexUrls,
        mockPathPrefixes,
      ),
    ).toBe(false);
  });

  test("returns true for a URL matching neither the exact list nor a prefix", () => {
    expect(
      isLoftworkContentUrl(
        "https://example.com/real-article",
        mockIndexUrls,
        mockPathPrefixes,
      ),
    ).toBe(true);
  });

  test("returns true for a URL that resembles a prefix without actually starting with it", () => {
    expect(
      isLoftworkContentUrl(
        "https://example.com/archived-page",
        mockIndexUrls,
        mockPathPrefixes,
      ),
    ).toBe(true);
  });

  test("defaults to the real Loftwork index-page lists when none are passed", () => {
    expect(isLoftworkContentUrl("https://loftwork.com/jp/work")).toBe(false);
    expect(
      isLoftworkContentUrl("https://loftwork.com/jp/case/some-project"),
    ).toBe(true);
  });
});
