# Tech Context

## Frameworks & Libraries
- **Application Framework:** Next.js (for both frontend and backend)
- **Styling:** Tailwind CSS
- **Web Scraping:** `playwright-core` and `@sparticuz/chromium-min` (serverless Chromium with remote binary loading) for production, `playwright` for local development
- **AI/LLM Orchestration:** LangChain.js (for text splitting)
- **Frontend AI Integration:** Vercel AI SDK
- **Markdown Rendering:** `react-markdown` with `remark-gfm`
- **Syntax Highlighting:** A syntax highlighting library for code blocks in AI responses (e.g. `rehype-highlight` via `react-markdown`, or `react-syntax-highlighter`) — to be selected during implementation
- **Typography Styling:** `@tailwindcss/typography`

## Services & Platforms
- **LLM Hosting:** Hugging Face (OpenAI-compatible endpoint for `openai/gpt-oss-20b`)
- **Embedding Generation:** Hugging Face (`BAAI/bge-m3`, which is defined in `.env.local`)
- **Vector Database:** Supabase pgvector
- **Deployment:** Vercel
- **Scheduled Jobs:** Vercel Cron Jobs
- **No manual "run cron job" button exists**: confirmed against Vercel's own docs (2026-07-31) — the dashboard has no on-demand trigger for a configured cron job. A cron job is just a regular Vercel Function that Vercel's infrastructure calls via a scheduled HTTP GET; to trigger one manually, call the endpoint directly (`curl` with the `Authorization: Bearer <CRON_SECRET>` header), exactly as documented in `README.md`'s "Testing Ingestion Locally" section, just pointed at the production URL. Worth remembering since this is an easy, plausible-sounding thing to get wrong.
- **Rate limiting:** `/api/chat` has no in-app rate limiting; instead Vercel's native WAF Rate Limiting is configured (dashboard: Firewall → Configure → New Rule; `Request Path Starts with /api/chat`, Fixed Window, 20 requests/300s, IP-keyed, default 429 action) — chosen over a code-based approach (e.g. Upstash Redis + `@upstash/ratelimit`) specifically because it blocks excess requests at the edge before the function — and therefore the Hugging Face/Supabase calls it would make — runs, and needs zero application code. Configured per-project in the Vercel dashboard, not in source, so it won't be visible by reading the codebase, and any future change to the limit must be made there too. Decided and applied 2026-07-31, verified live via 23 rapid test requests (429 starting on the 21st).

## Database Schema
- **SQL Scripts:** Custom SQL, such as function definitions, is stored in the `supabase/` directory. These scripts should be applied manually via the Supabase SQL Editor to keep the live database schema in sync with the repository.
- **Table Structure:** The `documents` table uses a flat schema where metadata fields (url, title, description, publication_date, etc.) are stored as individual columns, rather than in a single JSONB column. `publication_date` stores each article's original publication date. As of 2026-07-07 it's populated end-to-end for NNGroup (`extractNNGroupPublicationDate` → `storeEmbeddings`); as of 2026-07-08 it's also consumed on the query side — `src/lib/ai.ts`'s `getRelevantContext` formats it into each excerpt, and the chat system prompt uses it for recency-based conflict resolution and citations (see `systemPatterns.md`). A Loftwork-specific date-extraction hook and cross-language retrieval verification are still pending — see `activeContext.md`'s "New Work Remaining — Loftwork Search Assistant" (items 1–2).
- **Postgres gotcha — changing a function's return type:** `create or replace function` fails with `42P13: cannot change return type of existing function` if the new version's `returns table (...)` adds/removes a column (the row type differs from the OUT parameters on record). Fix: `drop function if exists match_documents(vector(1024), float, int)` before the `create or replace function` block. This only drops the function definition, not table data, so it's safe to keep in `supabase/match_documents.sql` permanently for future schema changes.
- **Schema-change convention:** With no migration tool in this project, `supabase/documents.sql`'s `drop table if exists` + recreate is the accepted way to change the `documents` table schema *while the table holds no meaningful data* (confirmed acceptable as of 2026-07-05, pre-production). Once real ingested data exists, this should switch to non-destructive `alter table ... add column` scripts instead, to avoid forcing a full re-crawl/re-embed.
- **Postgres/PostgREST gotcha — unfiltered DELETE is rejected:** `supabaseClient.from(table).delete()` with no filter chained fails with `DELETE requires a WHERE clause` — PostgREST refuses an unconditional delete as a safety measure; it's a query-level rejection, not a grants/permissions issue. Found 2026-07-26 when `frontier.ts`'s `clearFrontier` (a genuine full-table-delete use case) threw this after a fully successful ~12-hour, ~5125-page real crawl, leaving `crawl_frontier` stuck non-empty. Fix: chain a filter that matches every row, e.g. `.delete().neq("url", "")` when the column is a non-nullable primary key that's never an empty string.
- **`crawl_status` is missing a `delete` grant:** `supabase/crawl_status.sql` only ever granted `select, insert` to `service_role` (never `delete`), so any code path that tries to delete from it (e.g. `tests/e2e/ingest.spec.ts`'s cleanup) fails with `permission denied for table crawl_status`. Found 2026-07-26 while investigating unrelated Playwright failures during a Hugging Face API slowdown — confirmed pre-existing and unrelated to any change made that session. Not yet fixed; needs `grant delete on public.crawl_status to service_role;` added to the SQL file and re-applied.

## Development & Testing
- **E2E & Visual Regression Testing:** Playwright
- **Test Execution:** The project has two primary test scripts:
  - `npm test`: Runs the Playwright suite on Chromium only. This is the recommended command for quick, iterative development.
  - `npm run test:all`: Runs the Playwright suite on all configured browsers (Chromium, Firefox, WebKit), which is suitable for CI or pre-commit checks.
- **Configuration:** Environment variables will be used to manage settings like the target website URL, LLM model, cron job frequency, text splitting separators (`TEXT_SEPARATORS`), and optional crawler features like subdirectory restriction (`NEXT_PUBLIC_TARGET_URL_SUBDIRECTORY`) and query parameter removal (`REMOVE_QUERY_PARAMS`).
- **Testing Streaming Responses:** Attempts to mock streaming API responses with Playwright's `route.fulfill()` have failed, as its `body` property does not accept a `ReadableStream`. The established pattern for this project is to test features that rely on streaming against the real API, using carefully timed assertions to validate UI states during the stream.
- **Running Playwright non-interactively:** `playwright.config.ts`'s `reporter: "html"` auto-opens a browser tab with the report on any failure (`open: 'on-failure'` when `process.env.CI` is unset) — the report's local static server then keeps running, which looks like a hang from a Bash-invoked/non-interactive run. Always pass `--reporter=line` when running Playwright via Bash to get inline pass/fail output and a clean process exit instead. Found 2026-07-25 while TDD-ing the resumable-crawl-frontier work.
 

## Development Methodology
- **Test-Driven Development (TDD):** The project strictly follows a TDD approach as defined in `.clinerules/06-tdd-workflow.md`. For each new feature, a failing test must be written first (Red), followed by the minimal implementation to pass the test (Green), and finally code cleanup (Refactor).

## Web Crawler Implementation
- **Core Logic (`src/lib/crawler.ts`):**
  - `crawlPage(browser, url, startOrigin?, visited?, targetSubdirectory?)`: Fetches a single page, verifies the origin and visited status after redirection, and extracts its primary text content *only if* it matches the target subdirectory.
  - `extractLinks(browser, url, removeQueryParams?)`: Parses a page to find all unique, internal, absolute URLs, excluding fragments and optionally stripping query strings for deduplication.
  - `crawlWebsite(startUrl: string | string[], limit, onPageCrawled?, targetSubdirectory?, removeQueryParams?, siteOptions?)`: Orchestrates the entire crawl, managing a queue of URLs to visit (one or multiple seed URLs) and aggregating content.
- **Testing (`tests/integration/crawler.spec.ts`):** An integration test suite verifies the functionality of the crawler functions against live websites.
- **Testing constraint — `crawlWebsite()` cannot be reliably tested with Vitest:** `crawlPage`/`extractLinks` accept an already-constructed `browser` as a parameter (dependency injection), so mocking `playwright`'s `chromium.launch()` via `vi.mock` works fine for them. `crawlWebsite` is different: it calls the unexported `getBrowser()` internally, which does a conditional `require("playwright")` based on `process.env.VERCEL`. This dynamic, conditional require is not reliably intercepted by `vi.mock("playwright", ...)` — confirmed empirically (2026-07-05) when a Vitest-mocked `crawlWebsite` test silently launched a real browser and made a real network request to a fake URL instead of using the mock (the test log showed a genuine 404 from the real site, and the mock functions had zero calls). Always test `crawlWebsite`'s behavior via real Playwright integration tests (e.g. `tests/integration/crawler.spec.ts`, `tests/integration/sites/*.spec.ts`) — do not write Vitest unit tests for it.

## Coding Standards & References
The following standards files act as strict reference documentation. **Before writing code for any of these technologies, you MUST read the corresponding standard file in `docs/standards/`.**

- **LangChain:** `docs/standards/langchain.md`
- **Next.js:** `docs/standards/nextjs.md`
- **Playwright:** `docs/standards/playwright.md`
- **React Markdown:** `docs/standards/react-markdown.md`
- **Supabase:** `docs/standards/supabase.md`
- **Tailwind CSS:** `docs/standards/tailwindcss.md`
- **Together AI:** `docs/standards/together-ai.md`
- **Vercel AI SDK:** `docs/standards/vercel-ai-sdk.md`
- **Vercel Cron Jobs:** `docs/standards/vercel-cron-jobs.md`
