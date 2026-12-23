-- Lets a search be limited to one device. Run once in the Supabase SQL editor.
-- Adds two columns and replaces the two search functions. It deletes no rows.
begin;

alter table sources add column if not exists device text;
alter table answer_cache add column if not exists device text;

update sources set device = 'SP-404SX' where device is null and title ilike '%SP-404SX%';
update sources set device = 'BeatStep Pro' where device is null and title ilike '%BeatStep%Pro%';

-- "SP-404SX", "sp404sx" and "SP 404 SX Owner's Manual v2" are the same device.
create or replace function device_key(name text) returns text
language sql immutable
as $$
  select lower(regexp_replace(
    regexp_replace(name, '(.)\s*((owner|user)[''’]?s?\s*)?manual.*$', '\1', 'i'), '[^a-zA-Z0-9]', '', 'g'))
$$;

-- Dropped first: adding a parameter would otherwise leave two versions side by side.
drop function if exists match_chunks(vector, double precision, integer, uuid);
drop function if exists match_cache(vector, double precision, integer);

create or replace function match_chunks(
  query_embedding vector(384),
  match_threshold float,
  match_count int,
  p_user_id uuid default null,
  p_device text default null
)
returns table (
  id uuid,
  source_id uuid,
  source_title text,
  tier text,
  confidence_score int,
  content text,
  similarity float
)
language sql stable
as $$
  select
    c.id,
    c.source_id,
    s.title as source_title,
    s.tier,
    s.confidence_score,
    c.content,
    1 - (c.embedding <=> query_embedding) as similarity
  from chunks c
  join sources s on s.id = c.source_id
  where
    not s.flagged
    and (
      s.tier = 'high'
      or (s.tier = 'user' and s.uploaded_by = p_user_id)
    )
    and (p_device is null or device_key(coalesce(s.device, s.title)) = device_key(p_device))
    and 1 - (c.embedding <=> query_embedding) > match_threshold
  -- "+ 0" compares every row and leaves the index alone. The index looks at one part in a hundred and
  -- filters afterwards, so a search kept to one device often found nothing. Exact is fast at this size.
  order by (c.embedding <=> query_embedding) + 0
  limit match_count;
$$;

-- An answer found for one device is never served for another, or for a question with no device.
create or replace function match_cache(
  query_embedding vector(384),
  match_threshold float,
  match_count int,
  p_device text default null
)
returns table (
  id uuid,
  answer text,
  confidence_score int,
  source_ids uuid[],
  hit_count int,
  similarity float
)
language sql stable
as $$
  select
    a.id,
    a.answer,
    a.confidence_score,
    a.source_ids,
    a.hit_count,
    1 - (a.question_embedding <=> query_embedding) as similarity
  from answer_cache a
  where
    device_key(a.device) is not distinct from device_key(p_device)
    and 1 - (a.question_embedding <=> query_embedding) > match_threshold
  order by (a.question_embedding <=> query_embedding) + 0
  limit match_count;
$$;

commit;

-- Check: every row should have a device, and each function should be listed once.
select title, device from sources;
select proname, pg_get_function_identity_arguments(oid) from pg_proc where proname in ('match_chunks', 'match_cache');
