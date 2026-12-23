-- Enable pgvector
create extension if not exists vector;

-- Source tiers: 'high' = admin-approved, 'user' = pending review
create table sources (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source_type text not null check (source_type in ('pdf', 'url', 'text')),
  tier text not null default 'user' check (tier in ('high', 'user')),
  url text,
  filename text,
  uploaded_by uuid references auth.users(id),
  confidence_score integer not null default 50 check (confidence_score between 0 and 100),
  flagged boolean not null default false,
  gear_tags text[] default '{}',
  device text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

-- Chunked document embeddings
create table chunks (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references sources(id) on delete cascade,
  content text not null,
  embedding vector(384),
  chunk_index integer not null,
  token_count integer,
  pages jsonb, -- where each PDF page starts in content: [{start, pdf_page, printed}]
  created_at timestamptz not null default now()
);

-- Vector similarity search index
create index on chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- Answer cache: stores high-confidence responses for semantic reuse
create table answer_cache (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  question_embedding vector(384),
  answer text not null,
  confidence_score integer not null,
  source_ids uuid[] not null,
  hit_count integer not null default 0,
  device text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on answer_cache using ivfflat (question_embedding vector_cosine_ops) with (lists = 50);

-- User question history
create table questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id),
  question text not null,
  answer text not null,
  confidence_score integer not null,
  source_ids uuid[] not null,
  from_cache boolean not null default false,
  created_at timestamptz not null default now()
);

-- Chat sessions and their messages
create table sessions (
  id uuid primary key default gen_random_uuid(),
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  role text not null,
  content text not null,
  confidence_score integer,
  low_confidence boolean,
  source_ids uuid[],
  from_cache boolean,
  created_at timestamptz not null default now()
);

-- RLS policies
alter table sources enable row level security;
alter table chunks enable row level security;
alter table questions enable row level security;
alter table answer_cache enable row level security;
alter table sessions enable row level security;
alter table messages enable row level security;

-- High-level sources visible to all authenticated users
create policy "high sources visible to all" on sources
  for select using (tier = 'high' and not flagged);

-- Users see their own user-level sources
create policy "users see own sources" on sources
  for select using (tier = 'user' and uploaded_by = auth.uid());

-- Users can insert user-tier sources
create policy "users can upload sources" on sources
  for insert with check (tier = 'user' and uploaded_by = auth.uid());

-- Users see their own questions
create policy "users see own questions" on questions
  for select using (user_id = auth.uid());

create policy "users insert own questions" on questions
  for insert with check (user_id = auth.uid());

-- Chunks follow source visibility
create policy "chunks follow source" on chunks
  for select using (
    source_id in (
      select id from sources where (tier = 'high' and not flagged)
        or (tier = 'user' and uploaded_by = auth.uid())
    )
  );
