-- Run in a disposable database after schema.sql. Roll back all fixtures.
begin;
insert into public.scores (player_id, username, score, errors, best_streak,
    total_regions, difficulty, continent, game_mode, duration_secs, ruleset_key)
select case when i <= 500 then 'first' else 'user' || i end, 'Player',
    1000 - i, 0, 1, 10, 'Test', 'World', 'Quick Play', 30, 'test'
from generate_series(1, 525) i;

insert into public.scores (player_id, username, score, errors, best_streak,
    total_regions, difficulty, continent, game_mode, duration_secs, ruleset_key)
values (null, 'Legacy', 999, 1, 1, 10, 'Test', 'World', 'Quick Play', 30, 'test'),
       (null, ' legacy ', 999, 1, 1, 10, 'Test', 'World', 'Quick Play', 25, 'test'),
       ('regional', 'Regional', 1500, 0, 1, 10, 'Test', 'Asia', 'Quick Play', 25, 'test');

do $$
declare
  results record;
begin
  select count(*) n, min(total_players) players,
    max(player_id) filter (where rank = 1) winner,
    max(duration_secs) filter (where rank = 2) legacy_time,
    max(player_id) filter (where rank = 26) above,
    max(player_id) filter (where rank = 27) current_player
  into results
  from public.leaderboard_standings('Test', 'World', 'Quick Play', null, 'user525');
  if results.n <> 22 or results.players <> 27 or results.winner is distinct from 'first'
     or results.legacy_time is distinct from 25 or results.above is distinct from 'user524'
     or results.current_player is distinct from 'user525' then
    raise exception 'Incorrect standings %', results;
  end if;
end $$;
rollback;
