import GameViewportClient from '../app/GameViewportClient';
import type { LandingPageContent } from '../../lib/landingContent';

interface LandingPageShellProps {
  content: LandingPageContent;
}

export default function LandingPageShell({ content }: LandingPageShellProps) {
  return (
    <main id="top" className="relative min-h-screen overflow-x-hidden selection:bg-blue-500/30">
      <h1 className="sr-only">{content.heading}</h1>
      <GameViewportClient {...content.gameProps} />
    </main>
  );
}
