import { Component, type ReactNode } from 'react';

export function LoadFailure({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-slate-950 p-6 text-center"
    >
      <h2 className="text-2xl font-bold text-white">Unable to start the game</h2>
      <p className="max-w-md text-slate-300">{message}</p>
      <button
        className="rounded-full bg-cyan-300 px-6 py-3 font-semibold text-slate-950"
        onClick={() => window.location.reload()}
      >
        Retry
      </button>
      <a className="text-cyan-300 underline" href="/">
        Return home
      </a>
    </div>
  );
}

export class LoadBoundary extends Component<{ children: ReactNode; message: string }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return <LoadFailure message={this.props.message} />;
    return this.props.children;
  }
}
