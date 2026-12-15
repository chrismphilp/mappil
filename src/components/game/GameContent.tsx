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
import GameCompleteModal from './GameCompleteModal';
import FeedbackOverlay from './FeedbackOverlay';
import SettingsButton from '../settings/SettingsButton';
import SettingsPanel from '../settings/SettingsPanel';
import LeaderboardButton from '../leaderboard/LeaderboardButton';
import QuitChallengeButton from './QuitChallengeButton';
import ShootingStarsBackground from '../app/ShootingStarsBackground';
import StarfieldBackground from '../app/StarfieldBackground';
import ProfileButton from '../profile/ProfileButton';
import { useIsMobileViewport } from '../../hooks/useIsMobileViewport';

const LeaderboardModal = lazy(() => import('../leaderboard/LeaderboardModal'));
const ProfilePanel = lazy(() => import('../profile/ProfilePanel'));

const loadGlobe = () => import('../globe/Globe');
export const preloadGlobe = () => loadGlobe();
const Globe = lazy(loadGlobe);

interface GameContentProps {
  onGlobeReady: () => void;
  initialContinent?: ContinentFilter;
  initialDifficulty?: Difficulty;
  initialGameMode?: GameMode;
  challengeId?: string;
  challengeType?: ChallengeType;
  seed?: string;
  isDailyChallenge?: boolean;
}

interface PracticeCompleteProps {
  correct: number;
  total: number;
  skipped: number;
  onPractiseMissed: () => void;
  onRestart: () => void;
  onFreePlay: () => void;
}

function PracticeComplete({
  correct,
  total,
  skipped,
  onPractiseMissed,
  onRestart,
  onFreePlay,
}: PracticeCompleteProps) {
  let retryLabel = 'Practise again';
  let onRetry = onRestart;
  if (skipped) {
    retryLabel = 'Practise missed countries';
    onRetry = onPractiseMissed;
  }

  return (
    <Modal label="Practice complete">
      <div className="fixed inset-0 grid place-items-center overflow-y-auto bg-black/60 p-4">
        <div className="space-y-4 rounded-3xl border border-white/10 bg-slate-900 p-5 text-center sm:p-8">
          <h2 className="text-2xl font-bold">Practice complete</h2>
          <p>{correct} of {total} correct · Unranked</p>
          <button
            className="block w-full rounded-xl bg-cyan-300 p-3 font-bold text-slate-950"
            onClick={onRetry}
          >
            {retryLabel}
          </button>
          <button onClick={onFreePlay}>Back to free play</button>
        </div>
      </div>
    </Modal>
  );
}

const GameContent: FC<GameContentProps> = ({
  onGlobeReady,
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
  const { isCoarsePointer } = useIsMobileViewport();
  const complete = state.completionPhase === 'complete';
  const blocked = settingsOpen || leaderboardOpen || profileOpen || complete;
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

  // Save the run once during final feedback, before the scorecard opens.
  const recorded = useRef<string | undefined>(undefined);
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

  const inChallenge = state.isDailyChallenge || state.challengeType === ChallengeType.FRIEND;
  const practice = Boolean(state.practiceRegions);
  let hint = 'Drag to rotate, scroll to zoom, then click the country.';
  if (isCoarsePointer) hint = 'Drag to rotate, pinch to zoom, then tap the country.';
  const returnToFreePlay = () => startFreePlay(state.difficulty, state.continent, state.gameMode);
  let currentResult = null;
  if (runResult?.run.id === state.runId) currentResult = runResult;

  return (
    <ProfileContext.Provider value={player}>
      <div className="fixed inset-0 bg-transparent overflow-hidden">
        {backgroundVisible && <StarfieldBackground paused={blocked} />}
        <ShootingStarsBackground enabled={backgroundVisible && !blocked} />
        <Suspense fallback={null}>
          <Globe
            regionsFound={state.regionsFound}
            skippedRegions={state.skippedRegions}
            paused={blocked}
            onError={handleError}
            feedback={state.feedback}
            onRegionClick={selectRegion}
            onReady={handleGlobeReady}
          />
        </Suspense>

        {backgroundVisible && (
          <>
            <HUD
              practice={practice}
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

            {!state.gameOver && !practice && (
              <div className="game-tools">
                {inChallenge && <QuitChallengeButton />}
                {!inChallenge && <SettingsButton onClick={() => setSettingsOpen(true)} />}
                <ProfileButton onClick={() => setProfileOpen(true)} />
                <LeaderboardButton onClick={() => setLeaderboardOpen(true)} />
              </div>
            )}

            <div className="game-notices pointer-events-none fixed z-30 flex flex-col items-center gap-2">
              <FeedbackOverlay feedback={state.feedback} currentGuessErrors={state.currentGuessErrors} />
              {showHint && !practice && !state.feedback && (
                <button
                  onClick={dismissHint}
                  className="game-hint pointer-events-auto flex min-h-11 items-center gap-4 rounded-2xl border border-slate-600 bg-slate-950/90 px-4 py-2 text-left text-sm text-slate-200"
                >
                  {hint}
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
            {practice && !state.gameOver && (
              <button
                className="fixed bottom-[max(var(--sab),1rem)] left-[max(var(--sal),1rem)] z-30 rounded-full bg-slate-800 px-4 py-3"
                onClick={returnToFreePlay}
              >
                Exit practice
              </button>
            )}
          </>
        )}

        {settingsOpen && (
          <Modal label="Settings" onClose={() => setSettingsOpen(false)}>
            <SettingsPanel
              onClose={() => setSettingsOpen(false)}
              difficulty={state.difficulty}
              continent={state.continent}
              gameMode={state.gameMode}
              onStart={startFreePlay}
            />
          </Modal>
        )}
        {complete && practice && (
          <PracticeComplete
            correct={state.correctAnswers}
            total={totalRegions}
            skipped={state.skippedCount}
            onPractiseMissed={practiseMissed}
            onRestart={resetGame}
            onFreePlay={returnToFreePlay}
          />
        )}
        {complete && !practice && (
          <Modal label="Game complete">
            <GameCompleteModal
              runResult={currentResult}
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
