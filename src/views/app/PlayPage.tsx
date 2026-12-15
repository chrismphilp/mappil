'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { loadMap } from '../../data/maps';
import { ContinentFilter, Difficulty, GameMode, ChallengeType } from '../../types/game.types';
import { LoadFailure } from '../../components/app/LoadFailure';
import GameContent from '../../components/game/GameContent';
import { getDailyChallengeConfig } from '../../lib/dailyChallenge';
import type { LandingGameProps } from '../../lib/landingContent';
import type { FriendChallenge } from '../../lib/friendChallenge';
import { SUPABASE_UNAVAILABLE_MESSAGE } from '../../lib/supabase';

function option<T extends string>(value: string | null, allowed: T[], fallback: T) {
  return allowed.find((item) => item === value) ?? fallback;
}

interface PlayPageProps extends LandingGameProps {
  setStatus: (status: string | null) => void;
}

function challengeError(message?: string) {
  if (message === SUPABASE_UNAVAILABLE_MESSAGE) {
    return 'Online challenges are unavailable. You can still play offline on the home page.';
  }
  return 'Could not reach the challenge service. Check your connection and retry.';
}

export default function PlayPage(props: PlayPageProps) {
  const query = useSearchParams();
  const challengeId = query?.get('challenge');
  const isDaily = !challengeId && (props.dailyChallenge || query?.get('daily') === 'true');
  const daily = useMemo(() => {
    if (isDaily) return getDailyChallengeConfig();
  }, [isDaily]);
  const [loadedFriend, setFriend] = useState<FriendChallenge | null>(null);
  let friend = null;
  if (loadedFriend?.id === challengeId) friend = loadedFriend;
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
        if (active) setFailure(challengeError(error?.message));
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

  const waitingForFriend = Boolean(challengeId && !friend);
  useEffect(() => {
    if (failure) return setStatus(null);
    if (waitingForFriend) return setStatus('Loading challenge');
    if (mapReady) setStatus('Preparing the globe');
  }, [failure, waitingForFriend, mapReady, setStatus]);

  if (failure) return <LoadFailure message={failure} />;
  if (!mapReady || waitingForFriend) return null;
  let challengeType: ChallengeType | undefined;
  if (daily) challengeType = ChallengeType.DAILY;
  if (friend) challengeType = ChallengeType.FRIEND;

  return (
    <GameContent
      key={challengeId ?? daily?.challengeId ?? 'free'}
      onGlobeReady={handleReady}
      initialContinent={
        friend?.continent ??
        daily?.continent ??
        option(
          query?.get('continent') ?? null,
          Object.values(ContinentFilter),
          props.continent ?? ContinentFilter.WORLD,
        )
      }
      initialDifficulty={
        friend?.difficulty ??
        daily?.difficulty ??
        option(
          query?.get('difficulty') ?? null,
          Object.values(Difficulty),
          props.difficulty ?? Difficulty.MEDIUM,
        )
      }
      initialGameMode={
        friend?.game_mode ??
        daily?.gameMode ??
        option(query?.get('mode') ?? null, Object.values(GameMode), props.gameMode ?? GameMode.QUICK)
      }
      challengeId={friend?.id ?? daily?.challengeId}
      challengeType={challengeType}
      seed={friend?.seed ?? daily?.seed}
      isDailyChallenge={!!daily}
    />
  );
}
