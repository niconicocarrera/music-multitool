-- The parts of Supabase that schema.sql refers to, for a plain Postgres.
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
