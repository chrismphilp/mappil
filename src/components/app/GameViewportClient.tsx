'use client';

import { LoadBoundary } from './LoadFailure';
import LoadingOverlay from './LoadingOverlay';
import dynamic from 'next/dynamic';
import { ContinentFilter, Difficulty, GameMode } from '../../types/game.types';

const PlayPage = dynamic(() => import('../../views/app/PlayPage'), {
  ssr: false,
  loading: () => <LoadingOverlay label="Opening Mappil" />,
});

interface GameViewportClientProps {
  continent?: ContinentFilter;
  difficulty?: Difficulty;
  gameMode?: GameMode;
  dailyChallenge?: boolean;
  paused?: boolean;
}

const GameViewportClient = ({
  continent,
  difficulty,
  gameMode,
  dailyChallenge,
  paused,
}: GameViewportClientProps) => {
  return (
    <div className="fixed inset-0 z-10 bg-transparent">
      <LoadBoundary message="The globe could not start. Check your connection and make sure WebGL is enabled, then retry.">
        <PlayPage
          continent={continent}
          difficulty={difficulty}
          gameMode={gameMode}
          dailyChallenge={dailyChallenge}
          paused={paused}
        />
      </LoadBoundary>
    </div>
  );
};

export default GameViewportClient;
