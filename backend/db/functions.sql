-- Vector similarity search for chunks
-- Joins source metadata so RAG can score confidence without extra queries
create or replace function match_chunks(
  query_embedding vector(1536),
  match_threshold float,
  match_count int,
  p_user_id uuid default null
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
    and 1 - (c.embedding <=> query_embedding) > match_threshold
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- Vector similarity search for answer cache
create or replace function match_cache(
  query_embedding vector(1536),
  match_threshold float,
  match_count int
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
    id,
    answer,
    confidence_score,
    source_ids,
    hit_count,
    1 - (question_embedding <=> query_embedding) as similarity
  from answer_cache
  where 1 - (question_embedding <=> query_embedding) > match_threshold
  order by question_embedding <=> query_embedding
  limit match_count;
$$;
