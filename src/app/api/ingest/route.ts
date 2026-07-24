import { NextRequest, NextResponse } from "next/server";
import { crawlWebsite } from "@/lib/crawler";
import { ingestData } from "@/lib/ingestion";
import { generateEmbedding } from "@/lib/ai";
import { supabase } from "@/lib/supabase";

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

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const limit = process.env.CRAWL_LIMIT
      ? parseInt(process.env.CRAWL_LIMIT)
      : 1000;

    // Start crawling with the ingestion callback
    const visited = await crawlWebsite(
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
      undefined,
      true,
      { queryParamExceptions: LOFTWORK_QUERY_PARAM_EXCEPTIONS },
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

export async function POST(request: Request) {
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
