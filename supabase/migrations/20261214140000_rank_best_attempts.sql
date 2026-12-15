-- Compute standings over the whole ladder before limiting the response.
-- Invoker rights preserve the scores table's existing read policies.
create or replace function public.leaderboard_standings(
  p_difficulty text, p_continent text, p_game_mode text,
  p_challenge_id text, p_player_id text
)
returns table (
  id uuid, created_at timestamptz, player_id text, username text,
  display_username text, username_redacted boolean,
  score integer, errors integer, best_streak integer,
  total_regions integer, duration_secs integer, rank bigint, total_players bigint
)
language sql stable security invoker set search_path = ''
as $$
  with attempts as (
    select s.*, row_number() over (
      partition by coalesce(nullif(s.player_id, ''), 'legacy:' || lower(trim(s.username)))
      order by s.score desc, s.errors, s.duration_secs, s.best_streak desc, s.created_at, s.id
    ) as attempt
    from public.scores s
    where case when p_challenge_id is not null then s.challenge_id = p_challenge_id
      else (s.challenge_source = 'free_play' or (s.challenge_source is null and s.challenge_id is null))
        and (p_difficulty is null or s.difficulty = p_difficulty)
        and (p_continent is null or s.continent = p_continent)
        and (p_game_mode is null or s.game_mode = p_game_mode)
    end
  ), standings as (
    select a.*, row_number() over ladder as place,
      lead(a.player_id) over ladder as next_player, count(*) over () as players
    from attempts a
    where a.attempt = 1
    window ladder as (order by a.score desc, a.errors, a.duration_secs, a.best_streak desc, a.created_at, a.id)
  )
  select r.id, r.created_at, r.player_id,
    case when r.username_redacted then 'Player' else coalesce(r.display_username, r.username) end,
    r.display_username, r.username_redacted, r.score, r.errors, r.best_streak,
    r.total_regions, r.duration_secs, r.place, r.players
  from standings r
  where r.place <= 20 or r.player_id = p_player_id or r.next_player = p_player_id
  order by r.place;
$$;
