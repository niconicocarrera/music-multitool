-- Lets a passage name its manual page. Run once in the Supabase SQL editor, before the code that reads it.
-- Adds one empty column. It changes no rows and no functions, so it can run before or after 001_device_filter.
alter table chunks add column if not exists pages jsonb;

-- The API caches the table list. This makes it see the new column at once.
notify pgrst, 'reload schema';
