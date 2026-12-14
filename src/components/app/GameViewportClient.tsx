'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { LoadBoundary } from './LoadFailure';
import LoadingOverlay from './LoadingOverlay';
import type { LandingGameProps } from '../../lib/landingContent';

const PlayPage = dynamic(() => import('../../views/app/PlayPage'), { ssr: false });

export default function GameViewportClient(props: LandingGameProps) {
  // Keep a single set of instructions visible from the static HTML until the
  // renderer has submitted its first frame, even while the game bundle loads.
  const [status, setStatus] = useState<string | null>('Loading the map');
  return (
    <div className="fixed inset-0 z-10 bg-transparent">
      <link rel="preload" as="fetch" href="/data/globe-v1.json" crossOrigin="anonymous" />
      <LoadBoundary message="The globe could not start. Check your connection and make sure WebGL is enabled, then retry.">
        <PlayPage {...props} setStatus={setStatus} />
        {status && <LoadingOverlay label={status} />}
      </LoadBoundary>
    </div>
  );
}
