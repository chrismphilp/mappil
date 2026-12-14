'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { loadMap } from '../../data/maps';
import { ContinentFilter, Difficulty, GameMode, ChallengeType } from '../../types/game.types';
import { LoadFailure } from '../../components/app/LoadFailure';
import GameContent from '../../components/game/GameContent';
import { getDailyChallengeConfig } from '../../lib/dailyChallenge';
import type { FriendChallenge } from '../../lib/friendChallenge';
import { SUPABASE_UNAVAILABLE_MESSAGE } from '../../lib/supabase';

interface PlayPageProps {
  continent?: ContinentFilter;
  difficulty?: Difficulty;
  gameMode?: GameMode;
  dailyChallenge?: boolean;
  paused?: boolean;
  setStatus: (status: string | null) => void;
}

function option<T extends string>(value: string | null, allowed: T[], fallback: T) {
  return allowed.find((item) => item === value) ?? fallback;
}

export default function PlayPage(props: PlayPageProps) {
  const query = useSearchParams();
  const challengeId = query?.get('challenge');
  const isDaily = !challengeId && (props.dailyChallenge || query?.get('daily') === 'true');
  const daily = useMemo(() => (isDaily ? getDailyChallengeConfig() : null), [isDaily]);
  const [loadedFriend, setFriend] = useState<FriendChallenge | null>(null);
  const friend = loadedFriend?.id === challengeId ? loadedFriend : null;
  const [failure, setFailure] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const { setStatus } = props;
  const handleReady = useCallback(() => setStatus(null), [setStatus]);

  useEffect(() => {
    if (!challengeId) return;
    let active = true;
    import('../../lib/friendChallenge')
      .then(({ getFriendChallenge }) => getFriendChallenge(challengeId))
      .then((result) => {
        if (!active) return;
        if (result) setFriend(result);
        else setFailure('This challenge link is invalid or has expired.');
      })
      .catch((error) => {
        if (active)
          setFailure(
            error?.message === SUPABASE_UNAVAILABLE_MESSAGE
              ? 'Online challenges are unavailable. You can still play offline on the home page.'
              : 'Could not reach the challenge service. Check your connection and retry.',
          );
      });
    return () => {
      active = false;
    };
  }, [challengeId]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadMap(signal)
      .then(() => {
        if (!signal.aborted) setMapReady(true);
      })
      .catch(() => {
        if (!signal.aborted)
          setFailure('The map could not be loaded. Check your connection and retry.');
      });
    return () => controller.abort();
  }, []);

  const waitingForFriend = challengeId && friend?.id !== challengeId;
  useEffect(() => {
    if (failure) setStatus(null);
    else if (waitingForFriend) setStatus('Loading challenge');
    else if (mapReady) setStatus('Preparing the globe');
  }, [failure, waitingForFriend, mapReady, setStatus]);

  if (failure) return <LoadFailure message={failure} />;
  if (!mapReady || waitingForFriend) return null;
  return (
    <GameContent
      key={challengeId ?? daily?.challengeId ?? 'free'}
      paused={props.paused ?? false}
      onGlobeReady={handleReady}
      initialContinent={
        friend?.continent ??
        daily?.continent ??
        props.continent ??
        option(
          query?.get('continent') ?? null,
          Object.values(ContinentFilter),
          ContinentFilter.WORLD,
        )
      }
      initialDifficulty={
        friend?.difficulty ??
        daily?.difficulty ??
        props.difficulty ??
        option(query?.get('difficulty') ?? null, Object.values(Difficulty), Difficulty.MEDIUM)
      }
      initialGameMode={
        friend?.game_mode ??
        daily?.gameMode ??
        props.gameMode ??
        option(query?.get('mode') ?? null, Object.values(GameMode), GameMode.QUICK)
      }
      challengeId={friend?.id ?? daily?.challengeId}
      challengeType={friend ? ChallengeType.FRIEND : daily ? ChallengeType.DAILY : undefined}
      seed={friend?.seed ?? daily?.seed}
      isDailyChallenge={!!daily}
    />
  );
}
