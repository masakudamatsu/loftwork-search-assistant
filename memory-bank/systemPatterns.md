# System Patterns

## Core Architecture
The application will be a monolithic Next.js application, containing both the frontend chat interface and the backend services for crawling, embedding, and querying. This integrated approach is suitable for the proof-of-concept and allows for future modularization.

## Web Crawling and Data Ingestion
1.  **Initiation:** A Vercel Cron Job (configured via `vercel.json` and secured with `CRON_SECRET`) triggers the crawling process periodically, calling `/api/ingest`'s `GET` handler.
2.  **Crawling:** A Playwright-based crawler performs a generic, full-domain, same-origin link-following crawl of `loftwork.com` — no per-site `SiteConfig`/URL-pattern restriction, since "all sections" (Work, How/Findings, News, Who/People, Company Profile, Where, Events, Careers) is the explicit in-scope target, not a curated "articles only" subset.
    *   **Multi-language, multi-seed entry points**: the crawl is seeded with three URLs in a single `crawlWebsite` call — `https://loftwork.com/jp/`, `/en/`, `/tc/` (`LOFTWORK_ENTRY_URLS`, `src/app/api/ingest/route.ts`), one per language section. `/` itself is excluded as a seed since it auto-redirects based on visitor language and isn't stable. `crawlWebsite`'s `startUrl` parameter accepts `string | string[]`; all seeds share one browser instance, one `CRAWL_LIMIT` budget, and dequeue breadth-first before any of their discovered children (the existing `Set`-based FIFO queue naturally provides this fairness across languages).
    *   **No sitemap-based discovery**: `https://loftwork.com/wp-sitemap.xml`'s sub-sitemaps were investigated and found non-viable (list only the homepage, or redirect off-domain to `awrd.com` and 404 there) — confirmed 2026-07-20. Discovery is pure link-following, same as the pre-`design-to-code-assistant` version of this crawler.
    *   **`removeQueryParams: true`** for this crawl, to dedupe tracking-parameter URL variants on this WordPress site. **Exception**: `CrawlSiteOptions.queryParamExceptions` (exact-URL match, checked in `extractLinks`'s `page.evaluate` alongside the strip condition) exempts specific URLs from this stripping — currently just `https://loftwork.com/jp/work?filter=group` (the "Groups" filter view, not reachable without its query string), declared as `LOFTWORK_QUERY_PARAM_EXCEPTIONS` in `route.ts` and wired into the `GET` handler only. Scoped to this exact JP URL; not generalized to EN/TC.
    *   **Per-site URL matching mechanism (generic, currently unused by `GET`)**: `crawlPage`/`crawlWebsite` still accept either a plain prefix string (legacy behavior) or a predicate function (`ArticleUrlMatcher`) to restrict content-scraping to a subdirectory, plus a separate, deliberately-broader `linkScope` option controlling which discovered links get enqueued at all (needed when pagination/list-page links must be followed even though their own content shouldn't be scraped). Both are unused by the current full-domain `GET` crawl (`targetSubdirectory: undefined`) but remain load-bearing for the generic, env-var-driven `POST` route (`NEXT_PUBLIC_TARGET_URL_SUBDIRECTORY`).
    *   **Browser Management**: The system uses a conditional loader to handle environment differences. Locally, it uses standard Playwright for debugging and speed. In production (Vercel), it uses `@sparticuz/chromium` and `playwright-core` to stay within serverless size and binary constraints.
    *   **Progress Tracking**: The crawler provides real-time logging of ingestion progress (processed vs. total discovered URLs) to provide visibility during long-running tasks.
    *   **Client-side-rendered content**: `crawlPage`'s navigation (`page.goto`) uses `waitUntil: "networkidle"` (timeout `15000`ms) rather than `"domcontentloaded"`, so that content fetched/rendered by client-side JS after initial paint (e.g. a JS-populated listing/grid) is present by the time content is extracted. `extractLinks`'s separate `page.goto` call is unaffected — deliberately kept on `domcontentloaded`, since link discovery doesn't depend on rendered content. Fixed 2026-07-24; see `activeContext.md`/`progress.md` for the bug this replaced and how it was verified.
3.  **Smart Ingestion Strategy:**
    - **Tracking:** A `crawled_pages` table stores the `url`, `last_modified` header, and `content_hash` for every processed page.
    - **Date Check:** Before processing, the system checks if the `Last-Modified` header matches the stored value. If it matches, the page is skipped.
    - **Checksum Check:** If the date differs (or is missing), the system computes a SHA-256 hash of the page content. If this hash matches the stored `content_hash`, the page is skipped to save embedding costs.
    - **Re-embedding:** Only if both checks fail (implying new or changed content) does the system generate embeddings using the Hugging Face Inference API.
    - **Redundant Redirect Skip**: If a redirect lands on a URL that has already been visited, the system skips scraping that page.
    - **URL Normalization & Deduplication**: Discovered links are stripped of query parameters to prevent duplicate ingestion of the same content reachable via multiple tracking URLs (e.g., `?utm_source=...`).
    - **Set-based Queue**: The URL queue is implemented as a `Set` to automatically handle duplicate URL discovery and provide accurate progress metrics.
4.  **Storage:**
    - **Embeddings:** Stored in the `documents` table (pgvector).
    - **Publication Date:** Stored as a column on the `documents` table, passed to the LLM as context for recency-based source selection. Not yet populated for Loftwork content (extraction hook not yet built — see `activeContext.md`'s "New Work Remaining").
    - **State:** Page metadata is updated in the `crawled_pages` table.
    - **Deduplication:** Existing embeddings for the URL are deleted before inserting new ones.
- **Configurable Text Splitting:** The ingestion process uses `RecursiveCharacterTextSplitter` with a hierarchical list of separators. These can be overridden via the `TEXT_SEPARATORS` environment variable (JSON array format), allowing for language-specific optimization (e.g., using `。` instead of `. ` for Japanese).

## Query and Response Flow
1.  **User Input:** The user sends a question through the Next.js frontend.
2.  **Embedding:** The backend creates an embedding of the user's question using the Hugging Face Inference API.
3.  **Vector Search:** The backend queries the Supabase pgvector database (using 1024-dimension vectors) to find the most relevant text chunks.
    - **Parameters:** It uses a `match_threshold` of 0.5 and retrieves the top 10 matches to ensure diversity and inclusion of specific but lower-ranked documents (e.g. lists of names).
4.  **LLM Prompting:** The user's question, the chat history, and the retrieved text chunks are formatted into a prompt for the `gpt-oss-20b` model hosted on Hugging Face (OpenAI-compatible endpoint).
    - **System Prompt:** Instructs the LLM to (a) cite sources with Markdown links including publication dates — format `[Title (YYYY-MM-DD)](URL)`, or `[Title (n.d.)](URL)` when the date is unknown (standard academic convention for an undated source) — (b) prefer more recent articles when sources conflict or overlap, and (c) attribute information strictly to the provided chunk's source URL.
    - **`publication_date` is injected at query time, not ingestion time**: `src/lib/ai.ts`'s `getRelevantContext` prepends a `Date: ${doc.publication_date ?? "Unknown"}` line to each excerpt when formatting `match_documents` results, rather than baking it into `content` during ingestion (`ingestion.ts`'s Context Enrichment step still only adds `Title:`/`URL:`). This is deliberate: the smart-ingestion diff (see above) checksums *raw scraped page content*, not the enriched string, so an ingestion-time format change would silently not apply to already-ingested rows unless forced through a re-crawl. Query-time injection works immediately against existing data.
5.  **Streaming Response:** The response from the LLM is streamed back to the user interface using the Vercel AI SDK, providing a real-time, interactive experience.

## Testing Patterns
- **Parallel E2E Testing:** To avoid database collisions in parallel workers (where multiple tests might ingest data for the same URL simultaneously), we inject **unique identifiers** into both the ingested content and the test query. This ensures that the RAG retrieval finds the specific document ingested by that worker, even if other workers have ingested similar content.
- **Database Safety & Cleanup:**
    - **Principle**: Tests must leave the database in the same state they found it.
    - **Cleanup Rule**: When adding a new database table, all integration/E2E tests that write to the database must be updated to clean up that new table in their `afterAll` hooks.
    - **Targeted Deletion**: Always use targeted delete commands (e.g., `.eq("url", testUrl)` or `.like("url", "domain%")`) rather than wiping entire tables (e.g., `.neq("id", -1)`). This protects development data and allows tests to run safely in shared environments.
