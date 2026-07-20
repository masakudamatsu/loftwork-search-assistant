-- Create a table to track crawled pages for smart ingestion
create table if not exists crawled_pages (
  id bigserial primary key,
  url text not null unique,
  last_crawled_at timestamptz not null default now(),
  last_modified text, -- Stores the Last-Modified HTTP header
  content_hash text not null -- Stores SHA-256 hash of the content
);

-- Create an index on URL for fast lookups
create index if not exists idx_crawled_pages_url on crawled_pages(url);

-- Enable RLS
alter table crawled_pages enable row level security;

-- Fresh projects don't always inherit default privileges for service_role;
-- grant explicitly so the API can read/write this table.
grant select, insert, update, delete on public.crawled_pages to service_role;
