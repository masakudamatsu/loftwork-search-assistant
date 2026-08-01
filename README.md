# Loftwork Search Assistant

A NotebookLM-style search assistant for [Loftwork](https://loftwork.com/)'s website. Ask natural-language questions in Japanese, English, or Traditional Chinese, and get synthesized, cited answers drawn from across the entire site.

## Sources

Full-domain coverage of [loftwork.com](https://loftwork.com/), across all three language sections:
- Japanese (`/jp/`)
- English (`/en/`)
- Traditional Chinese (`/tc/`)

## Features

- **Conversational Search**: Ask questions in full sentences and get natural language responses.
- **Cited Answers**: Every answer includes links back to the source articles (opening in new tabs) with the date of publication clearly mentioned.
- **Recency-Aware Responses**: When sources conflict, the assistant prefers more recent articles.
- **Smart Automated Ingestion**: Daily crawl keeps the index up-to-date. Skips unchanged pages using `Last-Modified` headers and SHA-256 content checksums to minimize costs.
    - **Note**: Currently unreliable on Vercel's serverless platform; see [Known Issues](#production-deployment-with-vercel).
- **JavaScript Support**: Uses Playwright to crawl dynamic, JavaScript-rendered article pages.
- **Open-Source LLMs**: Powered by Hugging Face's open-source model library.

## 🛠️ Tech Stack

- **Framework**: [Next.js](https://nextjs.org/) (App Router)
- **AI Orchestration**: [Vercel AI SDK](https://sdk.vercel.ai/) & [LangChain.js](https://js.langchain.com/)
- **Embeddings & LLM**: [Hugging Face](https://huggingface.co/)
- **Vector Database**: [Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector)
- **Crawler**: [Playwright](https://playwright.dev/)
- **Styling**: [Tailwind CSS](https://tailwindcss.com/)

## 🏁 Getting Started

### 1. Clone the repository
```bash
git clone https://github.com/masakudamatsu/loftwork-search-assistant.git
cd loftwork-search-assistant
```

### 2. Install dependencies
```bash
npm install
```

### 3. Database Setup (Supabase)
- Create a new project on [Supabase](https://supabase.com/).
- **Obtain API Keys**:
    - Click **Connect** at the top row of the dashboard. This will show a popup entitled "Connect to your project".
    - Click **API Keys** tab.
    - Copy the **Project URL** (for `NEXT_PUBLIC_SUPABASE_URL`; see below).
    - Then, click **API Settings** at the bottom right. This will close the popup and show a page entitled "API Keys".
    - Click **Legacy anon, service_role API keys** tab.
    - Copy the **service_role secret key** (for `SUPABASE_SERVICE_ROLE_KEY`; see below). *Note: Do not use the `anon` key.*
- **Initialize Database**:
    - Go to the **SQL Editor** in your Supabase project.
    - Open the files in the `supabase/` directory and execute them in this order:
        1.  `documents.sql`: Sets up the core `documents` table and `vector` extension.
        2.  `crawled_pages.sql`: Sets up the tracking table for smart updates.
        3.  `match_documents.sql`: Creates the vector search function.
        4.  `crawl_status.sql`: Sets up the tracking table for the "last crawled" timestamp.

### 4. AI & Embeddings Setup (Hugging Face)
- Sign up for a free account at [Hugging Face](https://huggingface.co/).
- Navigate to [Settings > Access Tokens](https://huggingface.co/settings/tokens).
- Create a new token with **Read** access.
- Copy your **Access Token** for use in the environment variables (see below).

### 5. Configure Environment Variables
Copy `.env.local.example` to `.env.local` and fill in the required values:
- `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (from Supabase settings)
- `HF_TOKEN` (your Hugging Face Access Token)
- `CRON_SECRET` (A secret token of your choice for securing the ingest API)
- `NEXT_PUBLIC_TARGET_URL_SUBDIRECTORY` (Optional: A specific subdirectory to restrict content scraping to, e.g., `https://example.com/articles/`. The crawler will still traverse links on pages outside this directory to find matching pages, but will only ingest content from pages within this path.)
- `REMOVE_QUERY_PARAMS` (Optional: Set to `true` to strip query strings like `?utm_source=...` from discovered links. This is useful for deduplicating pages that are essentially the same but have different tracking parameters.)
- `NEXT_PUBLIC_CHAT_MODEL` (The LLM model to use; default to `openai/gpt-oss-20b`. Note that this project uses the OpenAI-compatible endpoint of Hugging Face.)
- `EMBEDDING_MODEL` (The embedding model to use; default to `BAAI/bge-m3`)
- `CRAWL_LIMIT` (The maximum number of webpages to be crawled; default to `1000`)
- `TEXT_SEPARATORS` (Optional: Custom JSON array of strings to split text. Default: `["\n\n", "\n", ". ", " ", ""]`. For Japanese sites, use `["\n\n", "\n", "。", " ", ""]`); for detail, see [LangChain Docs](https://docs.langchain.com/oss/javascript/integrations/splitters/recursive_text_splitter#splitting-text-from-languages-without-word-boundaries).

### 6. Testing Ingestion Locally
You can manually trigger the ingestion process to verify your setup:
1. Start the local server: `npm run dev`
2. In a separate terminal, run:
```bash
$ set -a; source .env.local; set +a
$ curl -s -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/ingest
```
where `$CRON_SECRET` refers to the value specified in `.env.local`.

## 🏗️ Development Workflow

This project is optimized for AI-augmented development using [Claude Code](https://claude.ai/code).

### Memory Bank & AI Rules
- **`CLAUDE.md`**: Contains project-specific rules for Claude Code, covering coding standards, TDD workflow, and memory bank conventions.
- **`memory-bank/`**: Maintains the project's state, context, and architectural decisions. Claude uses these files to recover context across sessions.
- **`.claude/skills/`**: Reusable skill definitions (e.g. the `tdd` skill) invoked by Claude Code on demand.

### Running Tests
The project follows a strict Test-Driven Development (TDD) approach.
- **Vitest (Unit/Integration)**: `npm run test:vitest`
- **Playwright (E2E)**: `npm run test:playwright` (or `npm test` for Chromium only)
- **Full Regression**: `npm run test:regression`

### Forcing Re-ingestion
To force a complete re-ingestion (clearing the "Smart Ingestion" history), run the script in `supabase/clear_history.sql` in your Supabase dashboard:
```sql
TRUNCATE TABLE crawled_pages;
```

### Changing Embedding Models
If you need to switch to a different embedding model, you must ensure it meets the application's technical requirements:

#### ⚠️ Critical Requirements
- **Vector Dimensions**: The model must match the dimension defined in your Supabase schema (currently **1024**). If the model uses a different dimension, you must update the database schema and vector search functions (see below).
- **Context Window & Chunk Size**: The model's context window must be large enough to handle the configured `chunkSize` plus metadata overhead.
    - The current `chunkSize` is **2000 characters** (optimized for `BAAI/bge-m3`'s 8192 token limit).
    - If switching to a model with a smaller context window (like 512 tokens), you **must** reduce the `chunkSize` in `src/lib/ingestion.ts` to avoid errors.

#### Switching Steps:
1. **Update Environment Variables**:
   - Change `EMBEDDING_MODEL` in `.env.local` (and in your Vercel project settings).
2. **Update SQL Scripts** (Only if the dimension size changes):
   - **`supabase/documents.sql`**: Update the `vector(N)` dimension in the `CREATE TABLE` statement.
   - **`supabase/match_documents.sql`**: Update the `vector(N)` dimension in the function signature.
3. **Reset Database**:
   Execute the following scripts in your Supabase SQL Editor in this order:
   1. `supabase/documents.sql` (Drops and recreates the table).
   2. `supabase/match_documents.sql` (Updates the search function).
   3. `supabase/clear_history.sql` (Wipes crawl history to force re-ingestion).

## Production Deployment with Vercel

> **⚠️ Known Issue (Vercel Stability)**:
> The crawler may crash on Vercel (Error: "Target page, context or browser has been closed") — not yet root-caused; suspected `@sparticuz/chromium`/`playwright-core` version incompatibility rather than simple memory pressure, since it has been observed to fail on the very first page even with `CRAWL_LIMIT` set as low as `2`. Tracked in `plans/loftwork-search-assistant/fix-vercel-crawler-crash.md`.

1. **Deploy to Vercel**: Connect your GitHub repository to Vercel.
2. **Configure Environment Variables**: Add all variables from your `.env.local` to the Vercel project settings.
3. **First Deployment & Initial Ingestion**:
   Since the production database starts empty, you must trigger the first crawl manually. Vercel has no dashboard button to run a cron job on demand — a cron job is just a regular API route that Vercel's infrastructure calls on a schedule, so triggering it manually means making that same request yourself:
   ```bash
   $ set -a; source .env.local; set +a
   $ curl -s -H "Authorization: Bearer $CRON_SECRET" https://<your-project>.vercel.app/api/ingest
   ```
   assuming your local `.env.local`'s `CRON_SECRET` matches the value set in the Vercel project's environment variables (as it should, since step 2 has you copy `.env.local`'s variables into Vercel). Run this from your own terminal — avoid pasting the secret into a chat tool or committing it anywhere.

## 📄 License

This project is licensed under the [MIT License](LICENSE).
