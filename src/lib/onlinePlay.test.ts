import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContinentFilter, Difficulty, GameMode } from '../types/game.types';

// Use the real client and intercept its requests in this isolated test process.
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';

test('server rankings retain the player and the neighbour below the top 20', async (t) => {
  const { fetchLeaderboard } = await import('./leaderboard');
  const requests: Request[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return Response.json(
      [...Array.from({ length: 20 }, (_, i) => i + 1), 39, 40].map((rank) => ({
        rank,
        total_players: 50,
        score: 100 - rank,
        player_id: 'user' + rank,
        best_streak: 1,
        duration_secs: 100,
        errors: 0,
      })),
    );
  });
  const standings = await fetchLeaderboard('Medium', 'World', 'Quick Play', undefined, 'user40');
  assert.equal(new URL(requests[0].url).pathname, '/rest/v1/rpc/leaderboard_standings');
  assert.equal((await requests[0].json()).p_continent, 'World');
  assert.equal(standings.entries.length, 20);
  assert.equal(standings.totalPlayers, 50);
  assert.equal(standings.playerEntry?.rank, 40);
  assert.equal(standings.playerGap?.aboveEntry.rank, 39);
  assert.equal(standings.playerGap?.scoreDelta, 1);
});

test('an older deployment can page past 500 scores from one player', async (t) => {
  const { fetchLeaderboard, getScoreEntryDisplayName } = await import('./leaderboard');
  const pages: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(new Request(input, init).url);
    if (url.pathname.includes('/rpc/'))
      return Response.json({ code: 'PGRST202', message: 'Missing function' }, { status: 404 });
    pages.push(url);
    const row = {
      player_id: 'one',
      username: 'Hidden',
      username_redacted: true,
      display_username: null,
    };
    if (pages.length === 1) return Response.json(Array(500).fill(row));
    return Response.json([{ ...row, player_id: 'two' }]);
  });
  const result = await fetchLeaderboard('Medium', 'World', 'Quick Play');
  assert.deepEqual(
    pages.map((page) => page.searchParams.get('offset')),
    ['0', '500'],
  );
  assert.ok(pages.every((page) => page.searchParams.get('continent') === 'eq.World'));
  assert.equal(result.totalPlayers, 2);
  assert.equal(getScoreEntryDisplayName(result.entries[0]), 'Player');
});

test('sharing rejects a server that silently assigns a different seed', async (t) => {
  const { createFriendChallenge } = await import('./friendChallenge');
  const seeds: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { seed } = await new Request(input, init).json();
    seeds.push(seed);
    if (seeds.length === 1) return Response.json({ id: 'friend:ABCDEF', seed: 'different' });
    return Response.json({ id: 'friend:ABCDEF', seed });
  });
  const share = () =>
    createFriendChallenge('Player1', Difficulty.MEDIUM, ContinentFilter.WORLD, GameMode.QUICK, 'v2-run');
  await assert.rejects(share(), /exact run/);
  assert.equal(await share(), 'friend:ABCDEF');
  assert.deepEqual(seeds, ['v2-run', 'v2-run']);
});
