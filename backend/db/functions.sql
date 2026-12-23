-- "SP-404SX", "sp404sx" and "SP 404 SX" are the same device.
create or replace function device_key(name text) returns text
language sql immutable
as $$ select lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) $$;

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
    and (p_device is null or device_key(s.device) = device_key(p_device))
    and 1 - (c.embedding <=> query_embedding) > match_threshold
  order by c.embedding <=> query_embedding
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
  order by a.question_embedding <=> query_embedding
  limit match_count;
$$;
