# Progress

## What Works
- The project's memory bank is fully initialized with a detailed brief, context, and technical patterns.
- A comprehensive set of `.clinerules` has been established to guide development, including specific rules for planning, in-task workflows, and technology usage.
- A fully initialized Next.js application using the `src` directory structure and TypeScript path aliases.
- A complete Playwright configuration for end-to-end testing, integrated with the Next.js development server.
- A successful TDD cycle verifying the homepage title and a fully configured Tailwind CSS setup.
- A complete, client-side chat interface that matches the Claude AI aesthetic.
- A fully functional, end-to-end streaming chat feature:
    - A backend API route at `/api/chat` that handles requests.
    - Integration with the Vercel AI SDK (`useChat`, `streamText`) for state management and streaming.
    - Connection to an open-source LLM (`gpt-oss-20b`) hosted on Hugging Face (OpenAI-compatible endpoint).
    - Frontend components capable of rendering streamed Markdown responses, including tables, thanks to `react-markdown` and `@tailwindcss/typography`.
- A complete, multi-stage loading indicator (`Stop Generating` button, typing indicator, and blinking cursor) to provide user feedback during response generation.
- A robust web crawler implementation (`src/lib/crawler.ts`) that can:
    - Recursively crawl a website starting from a given URL.
    - Extract text content, prioritizing the `<main>` element.
    - Discover and follow internal links within the same origin while ignoring URL fragments.
    - Filter out links with non-HTML extensions (PDFs, images, etc.).
    - **Subdirectory Restriction**: Optionally restricts content scraping to a specific path (configurable via `NEXT_PUBLIC_TARGET_URL_SUBDIRECTORY`) while maintaining full-domain link discovery.
    - **URL Normalization**: Optionally strips query strings from discovered links (configurable via `REMOVE_QUERY_PARAMS`) to prevent duplicate ingestion of tracked URLs.
    - Extract page metadata (title, description, Last-Modified header).
    - Handle HTTP redirects and avoid duplicate processing.
    - Fail fast on slow pages (10s timeout reduced from 30s).
    - **Performance Optimization**: Skips off-origin redirected pages and already-visited redirects *before* content scraping to save time and resources.
    - **Queue Efficiency**: Uses a `Set` for the URL queue to prevent duplicate entries and ensure accurate progress tracking.
- A smart data ingestion pipeline (`src/lib/ingestion.ts`) that:
    - Splits page content into chunks (`processPage`).
    - Generates embeddings for each chunk (`generateEmbeddings`).
    - Stores the data in the database (`storeEmbeddings`).
    - Orchestrates the full process (`ingestData`).
    - Optimizes updates by skipping unchanged pages (Date check & SHA-256 Checksum).
    - Safely handles small token context models (512 tokens) by using 500-character chunks.
    - Tracks ingestion state in the `crawled_pages` database table.
- A secured, automated ingestion API (`/api/ingest`) that:
    - Connects the web crawler to the Supabase/AI pipeline.
    - Supports `GET` requests for Vercel Cron Jobs.
    - Requires `Authorization: Bearer <CRON_SECRET>`.
    - `GET` (cron-triggered) crawls NNGroup via the fixed `nngroupSiteConfig` (`src/lib/sites/nngroup.ts`); `POST` remains generic and env-var-driven (`NEXT_PUBLIC_TARGET_URL_SUBDIRECTORY`, `REMOVE_QUERY_PARAMS`), used by `tests/e2e/ingest.spec.ts`. Both configurable via `CRAWL_LIMIT`.
- Scheduled daily ingestion configured via `vercel.json`.
- Standardized test scripts in `package.json` (`test:vitest`, `test:playwright`, `test:regression`).
- Comprehensive documentation in `README.md` for local testing, Supabase initialization, and production deployment.
- **Answer Quality Enhancement (Text Splitting & Context Enrichment)**:
    -   Implemented a **Configurable Text Splitting** system using the `TEXT_SEPARATORS` environment variable.
    -   Upgraded default separators to `["\n\n", "\n", ". ", " ", ""]` to ensure chunks break at semantic boundaries (sentences) rather than mid-sentence words.
    -   Every text chunk now contains its source Page Title and URL, resolving context fragmentation and improving retrieval accuracy.
- **RAG Prompt Optimization**: Streamlined the context format by removing redundant headers and instructing the LLM to use internal metadata for accurate citations.
- **Production Deployment Readiness**: 
    - Exposed critical configurations (Target URL, Chat Model) via `NEXT_PUBLIC_` environment variables for visibility and reusability.
    - Implemented a reusable `MetadataDisplay` component to show the active search source and model in the UI.
    - Added `noindex, nofollow` metadata to prevent search engine indexing of the test site.
    - Updated documentation and tests to support dynamic production environments and privacy settings.
    - Fixed Chromium browser execution for Vercel by implementing a conditional loader using `@sparticuz/chromium`.
    - **Embedding model configuration**: `EMBEDDING_MODEL` is configurable via environment variable — implemented after an earlier embedding model was deprecated on HF Inference Endpoints, motivating a dynamic-config approach rather than a hardcoded model id. Current default (confirmed 2026-07-20 against `src/lib/ai.ts`, `.env.local.example`, `README.md`, `docs/standards/hugging-face.md`): `BAAI/bge-m3` (1024 dims) — well-suited to this project's multilingual (Japanese/English/Traditional Chinese) scope, since "M3" denotes Multi-Linguality (100+ languages) among its design goals.
    - Restructured database setup into organized SQL scripts (`supabase/documents.sql`, etc.) and updated them for the 1024-dimension requirement.
    - Improved crawler logging with real-time progress indicators.
    - Resolved ingestion authentication issues and implemented strict origin checking for crawler redirects.
    - Optimized chunking strategy (300 chars) for the 512-token limit of the multilingual-e5 model.
    - Implemented "Last crawled" date display on the frontend, backed by a new `crawl_status` database table.
    - Enhanced the date display to include localized hours and minutes with hydration safety.
- **`publication_date` DB schema (2026-07-05)**: Added a nullable `publication_date date` column to the `documents` table (`supabase/documents.sql`) and to the `match_documents` RPC's return signature/select list (`supabase/match_documents.sql`). Schema-only — no ingestion or query code populates/reads it yet (see "What's Left to Build" below).
- **NNGroup-specific crawling, done (2026-07-07)**: 
    - `isNNGroupArticleUrl` and `extractNNGroupPublicationDate` (`src/lib/sites/nngroup.ts`) implement NNGroup-specific URL matching and publication-date extraction; 
    - `crawlPage`/`crawlWebsite` (`src/lib/crawler.ts`) were generalized to accept a per-site `ArticleUrlMatcher` (string prefix or predicate function) instead of only a string prefix, a per-site `extractPublicationDate` hook, and a `linkScope` option that filters which discovered links get enqueued at all (see `systemPatterns.md` for why content-matching and link-scope needed different strictness); 
    - `publicationDate` now threads through `src/lib/ingestion.ts` into `storeEmbeddings`'s insert row; 
    - `/api/ingest`'s GET route uses the assembled `nngroupSiteConfig` (`src/lib/sites/types.ts`'s `SiteConfig` shape) directly. 
    - Verified end-to-end via a manual smoke test (small `CRAWL_LIMIT`, real cron-authenticated `GET /api/ingest` call, confirmed correctly formatted `publication_date` values in Supabase).
- **Recency-aware LLM prompting, lightweight pass, done (2026-07-08)**: `src/lib/ai.ts`'s `getRelevantContext` now prepends a `Date: ${doc.publication_date ?? "Unknown"}` line to each excerpt at query time (see `systemPatterns.md` for why this is query-time rather than baked into ingestion); the chat system prompt (`src/app/api/chat/route.ts`) instructs the LLM to prefer the more recently dated excerpt when sources conflict, and to cite using `[Title (YYYY-MM-DD)](URL)` (or `[Title (n.d.)](URL)` when undated). Verified via `tests/vitest/ai.spec.ts`, `tests/vitest/api-chat.spec.ts`, and a new e2e case in `tests/e2e/rag-chat.spec.ts` that ingests two conflicting, differently-dated documents and confirms the real hosted LLM cites the newer one (passed 3/3 runs). See `activeContext.md` for full detail, including a side finding about a pre-existing, unrelated test failure (now in Known Issues below).
- **Suggested-question cards on the welcome screen, done (2026-07-19)**: Added `src/data/suggestedQuestions.json` (an editable, bare array of question strings — one per ingested source) plus a new `SuggestedQuestionCard` component, rendered directly in `ChatInterface.tsx`'s welcome screen with no intermediate wrapper — one card per JSON entry, each a real `<button>` that submits its text as the user's message on click via the existing `handleSendMessage` path. Styled as the app's first elevated/shadow "card" element, a deliberate departure from the rest of the UI's flat convention (see `activeContext.md` for full rationale). Verified via TDD (`tests/e2e/suggested-questions.spec.ts`, written and confirmed failing first) and manual browser testing.
- **NotebookLM-style numbered footnote citations, done (2026-07-20)**: Superseded the earlier inline `[Title (YYYY-MM-DD)](URL)` citation links with NotebookLM-style numbered citations — a small in-text badge linking directly to the article (new tab), plus a numbered "Sources" reference list at the end of the answer. The LLM writes standard GFM footnote syntax (`[^n]` / `[^n]: [Title (date)](URL)`, parsed by the already-installed `remark-gfm`); `ChatMessage.tsx` post-processes the two spots where the library's default footnote rendering doesn't match the desired UX (badge links to the article instead of jumping to the list; no backlink arrows, since one article can have multiple badges). Full detail, including a discovered LLM prompt-compliance limitation (the model occasionally drops the `[` `]` brackets around the in-text marker) and the resulting e2e test restructuring, is in `activeContext.md`. Verified via `tests/vitest/api-chat.spec.ts`, a new dedicated `"Citation rendering"` e2e test, the full `npm run test:vitest` suite (50/50), the full chromium `npm test` suite (32/34 — 2 known/expected failures, not regressions), and manual browser verification.

## What's Left to Build

See `activeContext.md`'s "New Work Remaining — Loftwork Search Assistant (current)" for full detail on each item. (The prior `design-to-code-assistant` roadmap — crawling Smashing Magazine/CSS-Tricks/web.dev — was deleted 2026-07-20 rather than kept as inert history; it's fully superseded by the list below.)

1. **Full-domain, multi-language crawler**: generic recursive link-following (not the four-site `SiteConfig` pattern used for NNGroup) across `loftwork.com`'s `/`, `/jp/`, `/en/`, `/tc/` paths — no reliable sitemap exists to seed discovery from instead (confirmed 2026-07-20: `wp-sitemap.xml`'s sub-sitemaps are effectively empty or point to dead/off-domain URLs).
2. **Loftwork publication-date extraction**: a new per-site date-extraction hook for this WordPress site's markup, with graceful `null` handling for undated page types (Careers, Company Profile, Where, People).
3. **Cross-language RAG verification**: confirm retrieval/prompting behave correctly when relevant chunks span multiple languages for one query — not yet tested against multilingual content.
4. **Update `suggestedQuestions.json`** content for Loftwork once real content is ingested.
5. **Vercel crawler stability fix**: an inherited bug (see Known Issues below), now higher-priority given a full-domain crawl is substantially larger than the old four-site scope.
6. **Vercel deployment verification**: End-to-end verification in production — independent of crawler scope, still valid.

## Known Issues (in the order of importance)
- **Vercel Crawler Stability**: The browser-based crawler crashes on Vercel after processing the first page ("Target page, context or browser has been closed"). This likely stems from serverless resource limits (memory) or environment-specific Chromium instability during multi-page navigations. **Priority raised (2026-07-20)**: Loftwork Search Assistant's full-domain, multi-language crawl scope is substantially larger than the old four-site scope this issue was originally logged against, making a working production crawler more load-bearing than before.
- **RAG Answer Reliability (Steve Jobs fixture test)**: `tests/e2e/rag-chat.spec.ts`'s original citation test ("should provide an answer based on the ingested content and cite the source") fails 100% of the time as of 2026-07-08 (5/5 runs observed), with the LLM responding "I don't know" / "I don't have enough information" instead of citing the ingested Steve Jobs commencement speech content. Confirmed via `git stash` isolation (reverting `src/lib/ai.ts` and `src/app/api/chat/route.ts` to their pre-2026-07-08 state) that this is **not** caused by the Step 2a recency-prompting change — it fails identically against the old code. Leading hypothesis: this fixture is long (full speech transcript, chunked at 2000 chars) and the question requires paraphrase-matching ("first story" → "connecting the dots") rather than a literal string match, unlike the newer, much shorter "Recency-aware citation" test which passed reliably (3/3) — possibly compounded by Hugging Face's "auto" provider selection for `gpt-oss-20b` introducing backend quality variance (repeated "Auto selected provider: hf-inference" log line). Not yet root-caused; next step would be to manually inspect the actual retrieved `context` for this query (e.g. via a temporary `console.log` in `getRelevantContext` or `route.ts`) to determine whether retrieval or the LLM's reasoning is at fault. **Update (2026-07-20)**: reproduced consistently again during the citation-redesign work — same "I don't know" outcome every time this fixture's test ran this session — plus a new symptom observed once, a `beforeAll` ingestion timeout (90s exceeded) when the full test suite ran many crawler/ingestion tests back-to-back, suggesting HF API load/slowness under concurrent-test conditions may also be a contributing factor for this specific heavy fixture. Both symptoms confirmed unrelated to citation rendering (this test's assertions no longer reference citations at all — see the "Citation rendering" test restructuring in `activeContext.md`). Still not root-caused.
- **LLM footnote-marker bracket compliance**: as of 2026-07-20, the LLM (`gpt-oss-20b`) occasionally writes a bare `^n` (no `[` `]` brackets, and after the sentence's period) instead of the instructed `[^n]` marker — e.g. `48 pixels.^1` instead of `48 pixels[^1].` — even though the corresponding `[^n]: [Title (date)](URL)` definition is reliably correct. Since `remark-gfm` only recognizes bracketed markers as footnotes, a bare `^n` silently renders as literal text with no badge and no reference-list entry — there is no rendering-layer fix possible for output the model never wrote in parseable form. A dedicated prompt rule with a matching CORRECT/INCORRECT example (`route.ts`) measurably improved compliance (roughly 5/6 correct in diagnostic sampling, one additional isolated failure during a full-suite run) but did not eliminate the failure mode entirely. Treated as an accepted, non-blocking characteristic of this model, consistent with the flakiness tolerance already established for the two issues above.
- **Safari/Firefox UI Freezing**: React Markdown rendering can occupy the main thread, causing UI lag during streaming in Safari and occasional timeouts in Firefox E2E tests (`tests/e2e/chat.spec.ts`).
- **CI Flakiness**: E2E assertions for database state (`tests/e2e/ingest.spec.ts`) are occasionally flaky due to replication lag and have been temporarily commented out.
- **E2E Mocking Limits**: The success assertion in `tests/e2e/error-handling.spec.ts` is currently commented out because mocking the Vercel AI SDK stream protocol for retried requests is unreliable in the test environment, although request interception confirms the retry logic is functioning.
- **`crawlWebsite()` Vitest Mocking Limitation**: `crawlWebsite` calls the unexported `getBrowser()` internally, which isn't reliably mockable via `vi.mock("playwright", ...)` (see `techContext.md` for the confirmed failure mode — a mocked test silently launched a real browser against a fake URL). This restricts `crawlWebsite`'s testing strategy to real Playwright integration tests only; Vitest unit tests are not a viable option for this function, unlike `crawlPage`/`extractLinks`.
