-- Create 'extensions' schema if it doesn't exist
create schema if not exists extensions;

-- Enable the pgvector extension to work with embedding vectors in the 'extensions' schema
create extension if not exists vector with schema extensions;

-- Set the search path to include public and extensions
-- This ensures that the vector type can be found by your application
alter database postgres set search_path to "$user", public, extensions;

-- Drop the table if it exists (useful for schema updates/resets)
drop table if exists documents;

-- Create a table to store your documents
-- NOTE: Embedding dimension is set to 1024 to match intfloat/multilingual-e5-large-instruct.
-- If you change the embedding model, you must update this dimension and recreate the table.
create table documents (
  id bigserial primary key,
  content text,
  url text,
  title text,
  description text,
  last_modified text,
  publication_date date,
  chunk_index integer,
  embedding vector(1024)
);

-- Enable RLS
alter table documents enable row level security;

-- Fresh projects don't always inherit default privileges for service_role;
-- grant explicitly so the API can read/write this table.
grant select, insert, update, delete on public.documents to service_role;

-- The bigserial id column needs its backing sequence usable directly,
-- since USAGE/SELECT on a table doesn't cover the sequence behind it.
grant usage, select on sequence public.documents_id_seq to service_role;
