-- Create the scores table
CREATE TABLE scores (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    player_id TEXT,
    username TEXT NOT NULL,
    display_username TEXT,
    username_redacted BOOLEAN NOT NULL DEFAULT FALSE,
    score INTEGER NOT NULL,
    errors INTEGER NOT NULL,
    best_streak INTEGER NOT NULL,
    total_regions INTEGER NOT NULL,
    difficulty TEXT NOT NULL,
    continent TEXT NOT NULL,
    game_mode TEXT NOT NULL,
    duration_secs INTEGER NOT NULL,
    
    -- Challenge mode fields
    challenge_id TEXT,
    challenge_source TEXT NOT NULL DEFAULT 'free_play',
    ruleset_key TEXT NOT NULL,
    seed TEXT,
    is_daily_challenge BOOLEAN DEFAULT FALSE
);

-- Set up Row Level Security (RLS)
ALTER TABLE scores ENABLE ROW LEVEL SECURITY;

-- Allow anonymous reads (so anyone can view the leaderboard)
CREATE POLICY "Allow anonymous reads" ON scores
    FOR SELECT
    TO public
    USING (true);

-- Create indices for efficient leaderboard querying
CREATE INDEX idx_scores_difficulty ON scores(difficulty);
CREATE INDEX idx_scores_continent ON scores(continent);
CREATE INDEX idx_scores_game_mode ON scores(game_mode);
CREATE INDEX idx_scores_challenge ON scores(challenge_id) WHERE challenge_id IS NOT NULL;
CREATE INDEX idx_scores_daily ON scores(is_daily_challenge);
CREATE INDEX idx_scores_player ON scores(player_id) WHERE player_id IS NOT NULL;
CREATE INDEX idx_scores_challenge_source ON scores(challenge_source);
CREATE INDEX idx_scores_ruleset_key ON scores(ruleset_key);

-- Create the friend_challenges table
CREATE TABLE friend_challenges (
    id TEXT PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    created_by_username TEXT NOT NULL,
    created_by_display_username TEXT,
    username_redacted BOOLEAN NOT NULL DEFAULT FALSE,
    seed TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    continent TEXT NOT NULL,
    game_mode TEXT NOT NULL
);

-- Set up Row Level Security (RLS)
ALTER TABLE friend_challenges ENABLE ROW LEVEL SECURITY;

-- Allow anonymous reads
CREATE POLICY "Allow anonymous reads" ON friend_challenges
    FOR SELECT
    TO public
    USING (true);

-- Create blocked username moderation rules
CREATE TABLE blocked_usernames (
    term TEXT PRIMARY KEY,
    match_type TEXT NOT NULL CHECK (match_type IN ('exact', 'substring')),
    severity TEXT NOT NULL DEFAULT 'block',
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE blocked_usernames ENABLE ROW LEVEL SECURITY;

INSERT INTO blocked_usernames (term, match_type, severity, notes) VALUES
    ('fuck', 'substring', 'block', 'Core profanity'),
    ('shit', 'substring', 'block', 'Core profanity'),
    ('bitch', 'substring', 'block', 'Core profanity'),
    ('nigger', 'substring', 'block', 'Severe racial slur'),
    ('nigga', 'substring', 'block', 'Severe racial slur'),
    ('faggot', 'substring', 'block', 'Severe homophobic slur'),
    ('whore', 'substring', 'block', 'Sexual insult'),
    ('slut', 'substring', 'block', 'Sexual insult'),
    ('retard', 'substring', 'block', 'Ableist insult');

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
