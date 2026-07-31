import { NextRequest, NextResponse } from "next/server";
import { crawlWebsite } from "@/lib/crawler";
import { ingestData } from "@/lib/ingestion";
import { generateEmbedding } from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import {
  loadFrontierState,
  recordFrontierUpdate,
  clearFrontier,
} from "@/lib/frontier";

// Allow the crawler to run for up to 60 seconds (max for Vercel Hobby)
export const maxDuration = 60;

// `/` is excluded: it auto-redirects based on visitor language, so it isn't
// a stable crawl seed. All three seeds are crawled in a single crawlWebsite
// call so they share one browser instance and one CRAWL_LIMIT budget.
export const LOFTWORK_ENTRY_URLS = [
  "https://loftwork.com/jp/",
  "https://loftwork.com/en/",
  "https://loftwork.com/tc/",
];

// The Groups filter view is not reachable without its query string — unlike
// every other loftwork.com link — so it must be exempted from the
// tracking-param stripping that removeQueryParams otherwise applies site-wide.
// Scoped to this exact JP URL only; the EN/TC equivalents haven't been
// confirmed to have the same issue.
export const LOFTWORK_QUERY_PARAM_EXCEPTIONS = [
  "https://loftwork.com/jp/work?filter=group",
];

// Index/listing pages that only link to detail pages and add no retrieval
// value of their own. Content scraping is skipped for these (crawlWebsite
// still calls extractLinks() on every visited page regardless of content,
// so their linked detail pages are still discovered normally).
// Covers all three language sections (JP/EN/TC) — confirmed via manual
// smoke test (cron-authenticated GET /api/ingest) that content ingestion
// is correctly skipped for each of these URLs.
//
// Note: the Groups filter URL is hard-coded here rather than derived from
// LOFTWORK_QUERY_PARAM_EXCEPTIONS above — that list means "preserve this
// URL's query string," which is a separate concern from "don't ingest this
// URL's content." They currently overlap on this one page by coincidence,
// not by rule; LOFTWORK_QUERY_PARAM_EXCEPTIONS may later gain entries for
// pages that DO need ingesting, so the two lists must stay independent.
export const LOFTWORK_INDEX_PAGE_URLS = [
  "https://loftwork.com/jp/",
  "https://loftwork.com/jp/work",
  "https://loftwork.com/jp/finding",
  "https://loftwork.com/jp/event",
  "https://loftwork.com/jp/people",
  "https://loftwork.com/jp/work?filter=group",
  "https://loftwork.com/jp/method",
  "https://loftwork.com/jp/news",
  "https://loftwork.com/jp/category/organization",
  "https://loftwork.com/jp/category/knowledge",
  "https://loftwork.com/jp/category/place",
  "https://loftwork.com/jp/category/narrative",
  "https://loftwork.com/en/",
  "https://loftwork.com/en/what/",
  "https://loftwork.com/en/finding/",
  "https://loftwork.com/en/news/",
  "https://loftwork.com/en/people/",
  "https://loftwork.com/en/how/",
  "https://loftwork.com/en/event/",
  "https://loftwork.com/tc/",
  "https://loftwork.com/tc/work/",
  "https://loftwork.com/tc/finding/",
  "https://loftwork.com/tc/event/",
  "https://loftwork.com/tc/people/",
  "https://loftwork.com/tc/news/",
];

// Tag archive pages are unbounded in number, so matched by path prefix
// rather than an exact list.
export const LOFTWORK_INDEX_PAGE_PATH_PREFIXES = [
  "https://loftwork.com/jp/tags_main/",
  "https://loftwork.com/jp/tags_sub/",
  "https://loftwork.com/en/tags_main/",
  "https://loftwork.com/en/tags_sub/",
  "https://loftwork.com/tc/tags_main/",
  "https://loftwork.com/tc/tags_sub/",
];

// indexPageUrls/indexPagePathPrefixes are parameterized (defaulting to the
// real Loftwork lists above) so the matching logic itself can be unit
// tested against synthetic data, independent of today's exact URL list.
export function isLoftworkContentUrl(
  url: string,
  indexPageUrls: string[] = LOFTWORK_INDEX_PAGE_URLS,
  indexPagePathPrefixes: string[] = LOFTWORK_INDEX_PAGE_PATH_PREFIXES,
): boolean {
  if (indexPageUrls.includes(url)) return false;
  return !indexPagePathPrefixes.some((prefix) => url.startsWith(prefix));
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const limit = process.env.CRAWL_LIMIT
      ? parseInt(process.env.CRAWL_LIMIT)
      : 1000;

    // Resume a previously interrupted crawl (Vercel timeout, crash) instead
    // of re-walking the entire previously-discovered page graph. Empty when
    // no prior crawl is in flight, matching today's from-scratch behavior.
    const { queue, visited } = await loadFrontierState(supabase as any);

    // Start crawling with the ingestion callback
    const crawlVisited = await crawlWebsite(
      LOFTWORK_ENTRY_URLS,
      limit,
      async (page) => {
        // Skip ingestion if content is null (which indicates it was outside the target subdirectory)
        if (page.content === null) {
          return;
        }
        console.log(`Ingesting page: ${page.url}`);
        await ingestData(page, generateEmbedding, supabase as any);
      },
      isLoftworkContentUrl,
      true,
      {
        queryParamExceptions: LOFTWORK_QUERY_PARAM_EXCEPTIONS,
        contentSelector: ".mainContents",
      },
      { queue, visited },
      (event) => recordFrontierUpdate(event, supabase as any),
    );

    // Record the successful completion
    await supabase.from("crawl_status").insert({ completed_at: new Date() });
    // The frontier was fully walked, so clear it -- the next invocation
    // should start a fresh crawl, not "resume" one that already finished.
    await clearFrontier(supabase as any);

    return NextResponse.json({
      message: "Ingestion complete",
      visited: Array.from(crawlVisited),
    });
  } catch (error) {
    console.error("Ingestion failed:", error);
    // Deliberately not clearing the frontier here -- leaving it populated
    // is what lets the next invocation resume instead of restarting.
    return NextResponse.json(
      { error: "Failed to process ingestion request" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { baseUrl, limit = 45 } = await request.json();

    if (!baseUrl) {
      return NextResponse.json(
        { error: "baseUrl is required" },
        { status: 400 },
      );
    }

    const targetSubdirectory = process.env.NEXT_PUBLIC_TARGET_URL_SUBDIRECTORY;
    const removeQueryParams = process.env.REMOVE_QUERY_PARAMS === "true";

    // Start crawling with the ingestion callback
    const visited = await crawlWebsite(
      baseUrl,
      limit,
      async (page) => {
        // Skip ingestion if content is null (which indicates it was outside the target subdirectory)
        if (page.content === null) {
          return;
        }
        console.log(`Ingesting page`);
        await ingestData(page, generateEmbedding, supabase as any);
      },
      targetSubdirectory,
      removeQueryParams,
    );

    // Record the successful completion
    await supabase.from("crawl_status").insert({ completed_at: new Date() });

    return NextResponse.json({
      message: "Ingestion complete",
      visited: Array.from(visited),
    });
  } catch (error) {
    console.error("Ingestion failed:", error);
    return NextResponse.json(
      { error: "Failed to process ingestion request" },
      { status: 500 },
    );
  }
}
