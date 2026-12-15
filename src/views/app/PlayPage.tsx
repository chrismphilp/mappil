'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { loadGeoJson, type GeoJsonLoadState } from '../../data/maps';
import { ContinentFilter, Difficulty, GameMode, ChallengeType } from '../../types/game.types';
import LoadingOverlay from '../../components/app/LoadingOverlay';
import { LoadFailure } from '../../components/app/LoadFailure';
import GameContent, { preloadGlobe } from '../../components/game/GameContent';
import { getDailyChallengeConfig } from '../../lib/dailyChallenge';
import type { LandingGameProps } from '../../lib/landingContent';
import type { FriendChallenge } from '../../lib/friendChallenge';
import { SUPABASE_UNAVAILABLE_MESSAGE } from '../../lib/supabase';

function option<T extends string>(value: string | null, allowed: T[], fallback: T) {
  return allowed.find((item) => item === value) ?? fallback;
}

function loadingState(data: GeoJsonLoadState, waitingForFriend: boolean, moduleLoaded: boolean) {
  if (waitingForFriend) return { label: 'Loading challenge' };
  if (data.stage === 'loading') return { label: 'Loading region data', progress: data.fraction };
  if (data.stage === 'parsing') return { label: 'Preparing regions' };
  if (moduleLoaded) return { label: 'Preparing the globe' };
  return { label: 'Loading globe' };
}

function challengeError(message?: string) {
  if (message === SUPABASE_UNAVAILABLE_MESSAGE) {
    return 'Online challenges are unavailable. You can still play offline on the home page.';
  }
  return 'Could not reach the challenge service. Check your connection and retry.';
}

export default function PlayPage(props: LandingGameProps) {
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
        if (active) setFailure(challengeError(error?.message));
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
  const waitingForFriend = Boolean(challengeId && !friend);
  let challengeType: ChallengeType | undefined;
  if (daily) challengeType = ChallengeType.DAILY;
  if (friend) challengeType = ChallengeType.FRIEND;

  return (
    <>
      {data.stage === 'ready' && moduleLoaded && !waitingForFriend && (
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
      )}
      {!ready && <LoadingOverlay {...loadingState(data, waitingForFriend, moduleLoaded)} />}
    </>
  );
}
