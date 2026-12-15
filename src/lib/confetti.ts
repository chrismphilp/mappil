// A missing animation chunk must never interrupt the final answer or scorecard.
export async function loadConfetti() {
  if (!navigator.onLine) return null;
  try {
    return (await import('canvas-confetti')).default;
  } catch {
    return null;
  }
}
