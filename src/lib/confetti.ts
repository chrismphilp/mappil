// A missing animation chunk must never interrupt the final answer or scorecard.
export async function loadConfetti() {
  if (!navigator.onLine) return null;
  try {
    return (await import('canvas-confetti')).default;
  } catch (error) {
    console.warn('Could not load the confetti animation.', error);
    return null;
  }
}
