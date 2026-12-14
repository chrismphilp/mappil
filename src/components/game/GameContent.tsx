'use client';

import { FC, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProfileContext, useProfileState } from '../../hooks/usePlayerProfile';
import { buildFreePlayHref } from '../../lib/ruleset';
import type { RecordRunResult } from '../../types/profile.types';
import Modal from '../app/Modal';
import LoadingOverlay from '../app/LoadingOverlay';
import { useGameState } from '../../hooks/game/useGameState';
import { ChallengeType, ContinentFilter, Difficulty, GameMode } from '../../types/game.types';
import HUD from './HUD';
import FeedbackOverlay from './FeedbackOverlay';
import SettingsButton from '../settings/SettingsButton';
import LeaderboardButton from '../leaderboard/LeaderboardButton';
import QuitChallengeButton from './QuitChallengeButton';
import ShootingStarsBackground from '../app/ShootingStarsBackground';
import StarfieldBackground from '../app/StarfieldBackground';
import ProfileButton from '../profile/ProfileButton';
import { useIsMobileViewport } from '../../hooks/useIsMobileViewport';

const SettingsPanel = lazy(() => import('../settings/SettingsPanel'));
const LeaderboardModal = lazy(() => import('../leaderboard/LeaderboardModal'));
const GameCompleteModal = lazy(() => import('./GameCompleteModal'));
const ProfilePanel = lazy(() => import('../profile/ProfilePanel'));

const loadGlobe = () => import('../globe/Globe');
export const preloadGlobe = () => loadGlobe();
const Globe = lazy(loadGlobe);

interface GameContentProps {
  onGlobeReady: () => void;
  paused: boolean;
  initialContinent?: ContinentFilter;
  initialDifficulty?: Difficulty;
  initialGameMode?: GameMode;
  challengeId?: string;
  challengeType?: ChallengeType;
  seed?: string;
  isDailyChallenge?: boolean;
}

const GameContent: FC<GameContentProps> = ({
  onGlobeReady,
  paused,
  initialContinent = ContinentFilter.WORLD,
  initialDifficulty = Difficulty.MEDIUM,
  initialGameMode = GameMode.QUICK,
  challengeId,
  challengeType,
  seed,
  isDailyChallenge,
}) => {
  const router = useRouter();
  const player = useProfileState();
  const { recordRun } = player;
  const {
    state,
    selectRegion,
    skipRegion,
    changeRuleset,
    resetGame,
    practiseMissed,
    progress,
    totalRegions,
    durationSecs,
  } = useGameState(
    initialContinent,
    initialDifficulty,
    initialGameMode,
    challengeId,
    challengeType,
    seed,
    isDailyChallenge,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [backgroundVisible, setBackgroundVisible] = useState(false);
  const { isMobile, isCoarsePointer } = useIsMobileViewport();
  const complete = state.completionPhase === 'complete';
  const blocked = paused || settingsOpen || leaderboardOpen || profileOpen || complete;
  const [contextLost, setContextLost] = useState(false);
  const handleError = useCallback(() => setContextLost(true), []);
  const [showHint, setShowHint] = useState(() => {
    try {
      return !localStorage.getItem('mappil_hint_seen') && !player.profile.summary.totalRuns;
    } catch {
      return true;
    }
  });
  const dismissHint = useCallback(() => {
    setShowHint(false);
    try {
      localStorage.setItem('mappil_hint_seen', '1');
    } catch {
      /* session only */
    }
  }, []);
  useEffect(() => {
    if (showHint && state.startTime !== null) dismissHint();
  }, [showHint, state.startTime, dismissHint]);

  // Record the result even when the optional results bundle is slow to load.
  const recorded = useRef<string>();
  const [runResult, setRunResult] = useState<RecordRunResult | null>(null);
  useEffect(() => {
    if (!state.gameOver || state.practiceRegions || recorded.current === state.runId) return;
    recorded.current = state.runId;
    setRunResult(recordRun({ ...state, totalRegions, durationSecs }));
  }, [state, totalRegions, durationSecs, recordRun]);

  const startFreePlay = useCallback(
    (difficulty: Difficulty, continent: ContinentFilter, mode: GameMode) => {
      setSettingsOpen(false);
      changeRuleset(difficulty, continent, mode);
      router.replace(buildFreePlayHref(difficulty, continent, mode), { scroll: false });
    },
    [changeRuleset, router],
  );

  const handleGlobeReady = useCallback(() => {
    setBackgroundVisible(true);
    onGlobeReady();
  }, [onGlobeReady]);

  if (contextLost) throw new Error('WebGL context lost');

  return (
    <ProfileContext.Provider value={player}>
      <div className="fixed inset-0 bg-transparent overflow-hidden">
        {backgroundVisible && <StarfieldBackground />}
        <ShootingStarsBackground enabled={backgroundVisible && !blocked} />
        <Suspense fallback={null}>
          <Globe
            regionsFound={state.regionsFound}
            skippedRegions={state.skippedRegions}
            paused={blocked}
            onError={handleError}
            flyToRegion={state.feedback?.outcome === 'skip' ? state.feedback.skippedRegion : null}
            onRegionClick={selectRegion}
            onReady={handleGlobeReady}
          />
        </Suspense>

        {backgroundVisible && (
          <>
            <HUD
              practice={!!state.practiceRegions}
              regionToFind={state.regionToFind}
              score={state.score}
              errors={state.errors}
              streak={state.streak}
              currentGuessErrors={state.currentGuessErrors}
              progress={progress}
              regionsFound={state.regionsFound.length}
              totalRegions={totalRegions}
              gameOver={state.gameOver}
              onSkip={skipRegion}
              isDailyChallenge={state.isDailyChallenge}
              challengeType={state.challengeType}
            />

            {!state.gameOver && !state.practiceRegions && (
              <div
                className={`fixed z-30 flex items-center ${
                  isMobile
                    ? 'gap-1 rounded-full border border-white/10 bg-slate-950/55 p-1 shadow-2xl backdrop-blur-xl'
                    : 'gap-3'
                }`}
                style={{
                  bottom: `max(var(--sab), ${isMobile ? '1rem' : '1.5rem'})`,
                  left: `max(var(--sal), ${isMobile ? '1rem' : '1.5rem'})`,
                }}
              >
                {!state.isDailyChallenge && state.challengeType !== ChallengeType.FRIEND ? (
                  <SettingsButton onClick={() => setSettingsOpen(true)} compact={isMobile} />
                ) : (
                  <QuitChallengeButton compact={isMobile} />
                )}
                <ProfileButton onClick={() => setProfileOpen(true)} compact={isMobile} />
                <LeaderboardButton onClick={() => setLeaderboardOpen(true)} compact={isMobile} />
              </div>
            )}

            <div className="game-notices pointer-events-none fixed z-30 flex flex-col items-center gap-2">
              <FeedbackOverlay feedback={state.feedback} currentGuessErrors={state.currentGuessErrors} />
              {showHint && !state.practiceRegions && !state.feedback && (
                <button
                  onClick={dismissHint}
                  className="game-hint pointer-events-auto flex min-h-11 items-center gap-4 rounded-2xl border border-slate-600 bg-slate-950/90 px-4 py-2 text-left text-sm text-slate-200"
                >
                  {isCoarsePointer
                    ? 'Drag to rotate, pinch to zoom, then tap the country.'
                    : 'Drag to rotate, scroll to zoom, then click the country.'}
                  <span className="shrink-0 font-semibold text-cyan-300">Got it</span>
                </button>
              )}
              {player.sessionOnly && (
                <p
                  role="status"
                  className="rounded-xl bg-slate-950/90 px-3 py-2 text-center text-xs text-amber-200"
                >
                  Storage unavailable. Progress won’t be saved.
                </p>
              )}
            </div>
            {state.practiceRegions && !state.gameOver && (
              <button
                className="fixed bottom-[max(var(--sab),1rem)] left-[max(var(--sal),1rem)] z-30 rounded-full bg-slate-800 px-4 py-3"
                onClick={() => startFreePlay(state.difficulty, state.continent, state.gameMode)}
              >
                Exit practice
              </button>
            )}
          </>
        )}

        {settingsOpen && (
          <Modal label="Settings" onClose={() => setSettingsOpen(false)}>
            <Suspense fallback={<LoadingOverlay label="Opening settings" />}>
              <SettingsPanel
                open
                onClose={() => setSettingsOpen(false)}
                difficulty={state.difficulty}
                continent={state.continent}
                gameMode={state.gameMode}
                onStart={startFreePlay}
              />
            </Suspense>
          </Modal>
        )}
        {complete && (
          <Modal label={state.practiceRegions ? 'Practice complete' : 'Game complete'}>
            {state.practiceRegions ? (
              <div className="fixed inset-0 grid place-items-center overflow-y-auto bg-black/60 p-4">
                <div className="space-y-4 rounded-3xl border border-white/10 bg-slate-900 p-5 text-center sm:p-8">
                  <h2 className="text-2xl font-bold">Practice complete</h2>
                  <p>
                    {state.correctAnswers} of {totalRegions} correct · Unranked
                  </p>
                  <button
                    className="block w-full rounded-xl bg-cyan-300 p-3 font-bold text-slate-950"
                    onClick={state.skippedCount ? practiseMissed : resetGame}
                  >
                    {state.skippedCount ? 'Practise missed countries' : 'Practise again'}
                  </button>
                  <button
                    onClick={() => startFreePlay(state.difficulty, state.continent, state.gameMode)}
                  >
                    Back to free play
                  </button>
                </div>
              </div>
            ) : (
              <Suspense fallback={<LoadingOverlay label="Opening results" />}>
                <GameCompleteModal
                  open
                  runResult={runResult?.run.id === state.runId ? runResult : null}
                  onPractiseMissed={practiseMissed}
                  score={state.score}
                  baseScore={state.baseScore}
                  bonusScore={state.bonusScore}
                  maxPossibleScore={state.maxPossibleScore}
                  scoreBreakdown={state.scoreBreakdown}
                  errors={state.errors}
                  bestStreak={state.bestStreak}
                  totalRegions={totalRegions}
                  correctAnswers={state.correctAnswers}
                  skippedCount={state.skippedCount}
                  firstTryCount={state.firstTryCount}
                  secondTryCount={state.secondTryCount}
                  thirdTrySaveCount={state.thirdTrySaveCount}
                  difficulty={state.difficulty}
                  continent={state.continent}
                  gameMode={state.gameMode}
                  durationSecs={durationSecs}
                  challengeId={state.challengeId}
                  challengeType={state.challengeType}
                  seed={state.seed}
                  isDailyChallenge={state.isDailyChallenge}
                  onOpenProfile={() => setProfileOpen(true)}
                  onPlayAgain={resetGame}
                  onViewLeaderboard={() => setLeaderboardOpen(true)}
                  onStartFreePlay={startFreePlay}
                />
              </Suspense>
            )}
          </Modal>
        )}
        {leaderboardOpen && (
          <Modal label="Leaderboard" onClose={() => setLeaderboardOpen(false)}>
            <Suspense fallback={<LoadingOverlay label="Opening leaderboard" />}>
              <LeaderboardModal
                open
                onClose={() => setLeaderboardOpen(false)}
                difficulty={state.difficulty}
                continent={state.continent}
                gameMode={state.gameMode}
                challengeId={state.challengeId}
                challengeType={state.challengeType}
                isDailyChallenge={state.isDailyChallenge}
              />
            </Suspense>
          </Modal>
        )}
        {profileOpen && (
          <Modal label="Player profile" onClose={() => setProfileOpen(false)}>
            <Suspense fallback={<LoadingOverlay label="Opening profile" />}>
              <ProfilePanel open onClose={() => setProfileOpen(false)} />
            </Suspense>
          </Modal>
        )}
      </div>
    </ProfileContext.Provider>
  );
};

export default GameContent;
