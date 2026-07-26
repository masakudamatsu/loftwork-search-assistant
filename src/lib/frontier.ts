export const CRAWL_FRONTIER_TABLE = "crawl_frontier";

export interface FrontierState {
  queue: string[];
  visited: string[];
}

export interface SupabaseClientInterface {
  from: (table: string) => {
    select: (columns: string) => {
      range: (
        from: number,
        to: number,
      ) => PromiseLike<{ data: any[] | null; error: any }>;
    };
    upsert: (
      values: any[],
      options?: { onConflict?: string; ignoreDuplicates?: boolean },
    ) => PromiseLike<{ error: any }>;
    delete: () => {
      neq: (column: string, value: any) => PromiseLike<{ error: any }>;
    };
  };
}

export async function loadFrontierState(
  client: SupabaseClientInterface,
  pageSize: number = 1000,
): Promise<FrontierState> {
  const queue: string[] = [];
  const visited: string[] = [];
  let from = 0;

  // Supabase's default response row cap (1000) would otherwise silently
  // truncate this query once the frontier exceeds that size — exactly when
  // resumability starts to matter.
  while (true) {
    const { data, error } = await client
      .from(CRAWL_FRONTIER_TABLE)
      .select("url, status")
      .range(from, from + pageSize - 1);

    if (error || !data) break;

    for (const row of data) {
      if (row.status === "visited") {
        visited.push(row.url);
      } else {
        queue.push(row.url);
      }
    }

    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { queue, visited };
}

export async function recordFrontierUpdate(
  event: { discovered: string[]; visitedUrls: string[] },
  client: SupabaseClientInterface,
): Promise<void> {
  try {
    // Must complete before the visited upsert below: a crash between the
    // two only causes a harmless redundant re-visit, never a permanently
    // invisible child URL. ignoreDuplicates ensures this never downgrades
    // a URL that's already marked visited.
    if (event.discovered.length > 0) {
      const { error } = await client
        .from(CRAWL_FRONTIER_TABLE)
        .upsert(
          event.discovered.map((url) => ({ url, status: "discovered" })),
          { onConflict: "url", ignoreDuplicates: true },
        );
      if (error) {
        console.warn(`Failed to record discovered frontier URLs:`, error);
      }
    }

    if (event.visitedUrls.length > 0) {
      const { error } = await client.from(CRAWL_FRONTIER_TABLE).upsert(
        event.visitedUrls.map((url) => ({
          url,
          status: "visited",
          visited_at: new Date().toISOString(),
        })),
        { onConflict: "url" },
      );
      if (error) {
        console.warn(`Failed to record visited frontier URLs:`, error);
      }
    }
  } catch (error) {
    console.warn(`Failed to record frontier update:`, error);
  }
}

export async function clearFrontier(
  client: SupabaseClientInterface,
): Promise<void> {
  // PostgREST rejects an unfiltered DELETE ("DELETE requires a WHERE
  // clause") -- neq("url", "") matches every row since url (the primary
  // key) is never an empty string, giving an effective full-table delete.
  const { error } = await client
    .from(CRAWL_FRONTIER_TABLE)
    .delete()
    .neq("url", "");

  if (error) {
    throw new Error(`Failed to clear crawl_frontier: ${error.message}`);
  }
}
