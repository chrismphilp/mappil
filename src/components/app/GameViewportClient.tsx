'use client';

import { LoadBoundary } from './LoadFailure';
import LoadingOverlay from './LoadingOverlay';
import dynamic from 'next/dynamic';
import type { LandingGameProps } from '../../lib/landingContent';

const PlayPage = dynamic(() => import('../../views/app/PlayPage'), {
  ssr: false,
  loading: () => <LoadingOverlay label="Opening Mappil" />,
});

export default function GameViewportClient(props: LandingGameProps) {
  return (
    <div className="fixed inset-0 z-10 bg-transparent">
      <LoadBoundary message="The globe could not start. Check your connection and make sure WebGL is enabled, then retry.">
        <PlayPage {...props} />
      </LoadBoundary>
    </div>
  );
}
