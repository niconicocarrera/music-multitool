-- Puts a new database back to how the live one looks, runs the migration, then checks the searches.
\set ON_ERROR_STOP on
drop function match_chunks;
drop function match_cache;
drop function device_key;
alter table sources drop column device;
alter table answer_cache drop column device;
create function match_chunks(query_embedding vector(384), match_threshold float, match_count int, p_user_id uuid default null)
  returns int language sql as $$ select 1 $$;
create function match_cache(query_embedding vector(384), match_threshold float, match_count int)
  returns int language sql as $$ select 1 $$;

create function v(x float) returns vector(384) language sql
  as $$ select (array_prepend(x, array_fill(1::float, array[383])))::vector(384) $$;

insert into sources (title, source_type, tier) values
  ('SP-404SX Manual', 'pdf', 'high'), ('BeatStepPro Manual', 'pdf', 'high'), ('Forum notes', 'text', 'high'),
  ('Moog Mavis Owner’s Manual v2', 'pdf', 'high');
insert into chunks (source_id, content, embedding, chunk_index) select id, title, v(1), 0 from sources;
insert into answer_cache (question, question_embedding, answer, confidence_score, source_ids) values ('q', v(1), 'old', 80, '{}');

\i backend/db/migrations/001_device_filter.sql

insert into answer_cache (question, question_embedding, answer, confidence_score, source_ids, device)
  values ('q', v(1), 'sp', 80, '{}', 'SP-404SX');

do $$ begin
  assert (select count(*) from pg_proc where proname in ('match_chunks', 'match_cache')) = 2, 'old functions left behind';
  assert (select device from sources where title = 'SP-404SX Manual') = 'SP-404SX', 'sp backfill';
  assert (select device from sources where title = 'BeatStepPro Manual') = 'BeatStep Pro', 'bsp backfill';
  assert (select device from sources where title = 'Forum notes') is null, 'unknown title must stay empty';
  assert (select count(*) from match_chunks(v(1), 0.75, 6)) = 4, 'no device searches everything';
  assert (select array_agg(source_title) from match_chunks(v(1), 0.75, 6, p_device => 'sp 404 sx')) = '{SP-404SX Manual}', 'device filter';
  assert (select count(*) from match_chunks(v(1), 0.75, 6, p_device => 'Minilogue XD')) = 0, 'unknown device finds nothing';
  assert (select array_agg(source_title) from match_chunks(v(1), 0.75, 6, p_device => 'Moog Mavis')) = '{"Moog Mavis Owner’s Manual v2"}', 'a manual with no device goes by its title';
  assert (select count(*) from match_chunks(v(1), 0.75, 6, p_device => 'Moog Mavis Owner’s Manual v2')) = 1, 'the title itself works too';
  assert device_key('Manual') = 'manual', 'a name is never empty';
  assert (select array_agg(answer) from match_cache(v(1), 0.92, 5)) = '{old}', 'cache without a device';
  assert (select array_agg(answer) from match_cache(v(1), 0.92, 5, 'SP404SX')) = '{sp}', 'cache for its own device';
  assert (select count(*) from match_cache(v(1), 0.92, 5, 'BeatStep Pro')) = 0, 'cache never crosses devices';
end $$;

-- A small manual next to a big one still gives all of its closest passages.
insert into chunks (source_id, content, embedding, chunk_index)
  select s.id, 'x', (select array_agg(random() - 0.5) from generate_series(1, 384) where n = n)::vector(384), n
  from generate_series(1, 1000) n join sources s on s.title = case when n % 20 = 0 then 'Forum notes' else 'SP-404SX Manual' end;
analyze chunks;
do $$ begin
  for i in 1..20 loop
    assert (select count(*) from match_chunks((select embedding from chunks where chunk_index = i), -1, 6, p_device => 'Forum notes')) = 6, 'passages missing';
  end loop;
end $$;
