const controls = '.game-hud-panel, .game-tools, .game-notices > *, .game-practice-exit';

// Measure once after the pointer settles. Never check layout during rotation.
export function positionRegionLabel(label: HTMLDivElement, x: number, y: number) {
  label.hidden = false;
  const { width, height } = label.getBoundingClientRect();
  const obstacles = Array.from(document.querySelectorAll(controls), (el) =>
    el.getBoundingClientRect(),
  );
  const gap = 12;
  const margin = 8;
  const maxLeft = window.innerWidth - width - margin;
  const maxTop = window.innerHeight - height - margin;
  const toRight = x + gap;
  const toLeft = x - gap - width;
  const below = y + gap;
  const above = y - gap - height;
  // A long name on a narrow screen may not fit on either side of the pointer.
  const centre = Math.max(margin, Math.min(maxLeft, x - width / 2));
  const positions = [
    [toRight, below],
    [toLeft, below],
    [toRight, above],
    [toLeft, above],
    [centre, below],
    [centre, above],
  ];

  for (const [left, top] of positions) {
    if (left < margin || left > maxLeft || top < margin || top > maxTop) continue;
    const overlaps = obstacles.some(
      (box) =>
        left < box.right && left + width > box.left && top < box.bottom && top + height > box.top,
    );
    if (overlaps) continue;
    label.style.transform = `translate(${left}px, ${top}px)`;
    return;
  }
  label.hidden = true;
}
