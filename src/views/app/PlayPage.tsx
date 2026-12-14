'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { loadGeoJson, type GeoJsonLoadState } from '../../data/maps';
import { ContinentFilter, Difficulty, GameMode, ChallengeType } from '../../types/game.types';
import LoadingOverlay from '../../components/app/LoadingOverlay';
import { LoadFailure } from '../../components/app/LoadFailure';
import GameContent, { preloadGlobe } from '../../components/game/GameContent';
import { getDailyChallengeConfig } from '../../lib/dailyChallenge';
import type { FriendChallenge } from '../../lib/friendChallenge';
import { SUPABASE_UNAVAILABLE_MESSAGE } from '../../lib/supabase';

interface PlayPageProps {
  continent?: ContinentFilter;
  difficulty?: Difficulty;
  gameMode?: GameMode;
  dailyChallenge?: boolean;
  paused?: boolean;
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
  const [data, setData] = useState<GeoJsonLoadState>({ stage: 'loading' });
  const [moduleLoaded, setModuleLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const handleReady = useCallback(() => setReady(true), []);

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
    let frame = 0;
    preloadGlobe()
      .then(() => {
        if (!signal.aborted) setModuleLoaded(true);
      })
      .catch(() => {
        if (!signal.aborted)
          setFailure('The globe could not be downloaded. Check your connection and retry.');
      });
    loadGeoJson((state) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!signal.aborted) setData(state);
      });
    }, signal).catch(() => {
      if (!signal.aborted) {
        cancelAnimationFrame(frame);
        setFailure('The map could not be loaded. Check your connection and retry.');
      }
    });
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
    };
  }, []);

  if (failure) return <LoadFailure message={failure} />;
  const waitingForFriend = challengeId && friend?.id !== challengeId;
  const label = waitingForFriend
    ? 'Loading challenge'
    : data.stage === 'loading'
      ? 'Loading region data'
      : data.stage === 'parsing'
        ? 'Preparing regions'
        : moduleLoaded
          ? 'Preparing the globe'
          : 'Loading globe';

  return (
    <>
      {data.stage === 'ready' && moduleLoaded && !waitingForFriend && (
        <GameContent
          key={challengeId ?? daily?.challengeId ?? 'free'}
          paused={props.paused ?? false}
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
          challengeType={friend ? ChallengeType.FRIEND : daily ? ChallengeType.DAILY : undefined}
          seed={friend?.seed ?? daily?.seed}
          isDailyChallenge={!!daily}
        />
      )}
      {!ready && (
        <LoadingOverlay
          label={label}
          progress={data.stage === 'loading' && !waitingForFriend ? data.fraction : undefined}
        />
      )}
    </>
  );
}
