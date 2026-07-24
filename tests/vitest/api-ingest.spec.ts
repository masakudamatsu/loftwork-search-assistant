import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import {
  GET,
  LOFTWORK_ENTRY_URLS,
  LOFTWORK_QUERY_PARAM_EXCEPTIONS,
} from "@/app/api/ingest/route";
import { NextRequest } from "next/server";
import { crawlWebsite } from "@/lib/crawler";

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

    // Mock crawlWebsite to return a Set
    (crawlWebsite as any).mockResolvedValue(new Set(["http://example.com"]));

    const req = new NextRequest("http://localhost/api/ingest", {
      headers: { Authorization: "Bearer secret123" },
    });

    // @ts-ignore
    const res = await GET(req);
    expect(res.status).toBe(200);

    // Seeded with all three language entry points, no per-site content-type
    // filtering (undefined targetSubdirectory), query params stripped, and
    // siteOptions carrying the one Loftwork-specific query-param exception
    // (the Groups filter view, which isn't reachable without its query string).
    expect(crawlWebsite).toHaveBeenCalledWith(
      LOFTWORK_ENTRY_URLS,
      100,
      expect.any(Function),
      undefined,
      true,
      { queryParamExceptions: LOFTWORK_QUERY_PARAM_EXCEPTIONS },
    );
  });
});
