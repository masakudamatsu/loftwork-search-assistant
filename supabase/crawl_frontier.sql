-- Persists crawlWebsite()'s in-memory queue/visited state so an interrupted
-- crawl (Vercel timeout, Ctrl+C, crash) can resume without re-walking the
-- entire previously-discovered page graph via Playwright.
create table if not exists crawl_frontier (
  url text primary key,
  status text not null default 'discovered' check (status in ('discovered', 'visited')),
  discovered_at timestamptz not null default now(),
  visited_at timestamptz
);

-- Enable RLS
alter table crawl_frontier enable row level security;

-- Fresh projects don't always inherit default privileges for service_role;
-- grant explicitly so the API can read/write this table.
grant select, insert, update, delete on public.crawl_frontier to service_role;
