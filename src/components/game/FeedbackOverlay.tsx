import { FC, useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useIsMobileViewport } from '../../hooks/useIsMobileViewport';
import { loadConfetti } from '../../lib/confetti';
import { FeedbackState } from '../../types/game.types';
import { getStreakState } from '../../lib/scoring';

interface FeedbackOverlayProps {
  feedback: FeedbackState | null;
  currentGuessErrors: number;
}

const POSITIVE_COPY = {
  cold: ['Clean hit', 'Nice pick', 'Locked in'],
  warm: ['Warm streak', 'Stacking it', 'Sharp work'],
  hot: ['Hot streak', 'Still rolling', 'Keep the pressure'],
  on_fire: ['On fire', 'No slowdown', 'Pressure cooking'],
  legendary: ['Legendary', 'Map machine', 'Untouchable'],
};

const FeedbackOverlay: FC<FeedbackOverlayProps> = ({ feedback, currentGuessErrors }) => {
  const reducedMotion = useReducedMotion();
  const { isCoarsePointer } = useIsMobileViewport();

  useEffect(() => {
    if (reducedMotion || !feedback || feedback.outcome !== 'correct' || feedback.streak < 4) {
      return;
    }

    const intensity = Math.min(feedback.streak * 0.03, isCoarsePointer ? 0.22 : 0.4);
    const particleCountBase = isCoarsePointer ? 18 : 34;
    const particleCountMultiplier = isCoarsePointer ? 4 : 8;

    loadConfetti().then((confetti) => {
      confetti?.({
        particleCount: Math.min(
          isCoarsePointer ? 50 : 110,
          particleCountBase + feedback.streak * particleCountMultiplier,
        ),
        spread: Math.min(100, 58 + feedback.streak * 4),
        origin: { y: 0.28 },
        colors: ['#34d399', '#38bdf8', '#fbbf24', '#fb7185'],
        scalar: 0.84 + intensity,
      });
    });
  }, [feedback, isCoarsePointer, reducedMotion]);

  if (!feedback) {
    return null;
  }

  const streakState = getStreakState(feedback.streak);
  const positiveIndex = Math.max(0, feedback.streak - 1) % POSITIVE_COPY[streakState.key].length;
  const remainingTries = Math.max(0, 3 - currentGuessErrors);

  let title = 'Miss';
  let subtitle =
    remainingTries === 1 ? 'One more try on this one' : `${remainingTries} more tries on this one`;
  let titleClassName = 'text-red-400';

  if (feedback.outcome === 'correct') {
    titleClassName = 'text-emerald-400';

    if (feedback.wasThirdTrySave) {
      title = 'Clutch save';
      subtitle = 'You kept the run alive';
    } else if (feedback.wasFirstTry) {
      title = POSITIVE_COPY[streakState.key][positiveIndex];
      subtitle = streakState.key === 'cold' ? 'First try points secured' : `${streakState.label} streak`;
    } else {
      title = 'Recovered';
      subtitle = 'Still banked the answer';
    }
  }

  if (feedback.outcome === 'skip') {
    title = 'Skipping ahead';
    subtitle = feedback.skippedRegion ?? 'Moving on to the next country';
    titleClassName = 'text-amber-400';
  }

  return (
    <motion.div
      role="status"
      key={feedback.skippedRegion ?? `${feedback.outcome}-${feedback.streak}-${currentGuessErrors}`}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.8, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="game-feedback max-w-full"
    >
      <div className="rounded-3xl border border-white/10 bg-slate-950/70 px-4 py-3 text-center backdrop-blur-xl shadow-2xl">
        <span className={`block text-xl sm:text-3xl font-bold drop-shadow-2xl ${titleClassName}`}>
          {title}
        </span>
        <span className="block text-sm sm:text-base font-medium text-slate-200/90 mt-1">{subtitle}</span>
        {feedback.scoreDelta > 0 && (
          <span className="block text-xs sm:text-sm font-semibold tracking-[0.18em] uppercase text-cyan-300 mt-2">
            +{feedback.scoreDelta} points
          </span>
        )}
      </div>
    </motion.div>
  );
};

export default FeedbackOverlay;
