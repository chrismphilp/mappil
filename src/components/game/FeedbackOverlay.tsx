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

const TITLE_COLORS = {
  correct: 'text-emerald-400',
  skip: 'text-amber-400',
  wrong: 'text-red-400',
};

function getFeedbackText(feedback: FeedbackState, errors: number) {
  if (feedback.outcome === 'skip') {
    return {
      title: 'Skipping ahead',
      subtitle: feedback.skippedRegion ?? 'Moving on to the next country',
    };
  }
  if (feedback.outcome === 'wrong') {
    return { title: 'Miss', subtitle: remainingTriesMessage(errors) };
  }
  if (feedback.wasThirdTrySave) return { title: 'Clutch save', subtitle: 'You kept the run alive' };
  if (!feedback.wasFirstTry) return { title: 'Recovered', subtitle: 'Still banked the answer' };

  const streak = getStreakState(feedback.streak);
  const titles = POSITIVE_COPY[streak.key];
  const title = titles[Math.max(0, feedback.streak - 1) % titles.length];
  if (streak.key === 'cold') return { title, subtitle: 'First try points secured' };
  return { title, subtitle: `${streak.label} streak` };
}

function remainingTriesMessage(errors: number) {
  const remaining = Math.max(0, 3 - errors);
  if (remaining === 1) return 'One more try on this one';
  return `${remaining} more tries on this one`;
}

function confettiOptions(streak: number, coarse: boolean) {
  if (coarse)
    return {
      particleCount: Math.min(50, 18 + streak * 4),
      scalar: 0.84 + Math.min(streak * 0.03, 0.22),
    };
  return {
    particleCount: Math.min(110, 34 + streak * 8),
    scalar: 0.84 + Math.min(streak * 0.03, 0.4),
  };
}

const FeedbackOverlay: FC<FeedbackOverlayProps> = ({ feedback, currentGuessErrors }) => {
  const reducedMotion = useReducedMotion();
  const { isCoarsePointer } = useIsMobileViewport();

  useEffect(() => {
    if (reducedMotion || !feedback || feedback.outcome !== 'correct' || feedback.streak < 4) {
      return;
    }

    loadConfetti().then((confetti) => {
      confetti?.({
        ...confettiOptions(feedback.streak, isCoarsePointer),
        spread: Math.min(100, 58 + feedback.streak * 4),
        origin: { y: 0.28 },
        colors: ['#34d399', '#38bdf8', '#fbbf24', '#fb7185'],
      });
    });
  }, [feedback, isCoarsePointer, reducedMotion]);

  if (!feedback) {
    return null;
  }

  const { title, subtitle } = getFeedbackText(feedback, currentGuessErrors);
  const titleClassName = TITLE_COLORS[feedback.outcome];

  return (
    <motion.div
      role="status"
      key={feedback.skippedRegion ?? `${feedback.outcome}-${feedback.streak}-${currentGuessErrors}`}
      initial={!reducedMotion && { opacity: 0, scale: 0.8, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="game-feedback max-w-full"
    >
      <div className="rounded-3xl border border-white/10 bg-slate-950/70 px-4 py-3 text-center backdrop-blur-xl shadow-2xl">
        <span className={`block text-xl sm:text-3xl font-bold drop-shadow-2xl ${titleClassName}`}>
          {title}
        </span>
        <span className="block text-sm sm:text-base font-medium text-slate-200/90 mt-1">
          {subtitle}
        </span>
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
