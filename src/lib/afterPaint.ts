// Let the screen draw before heavy work: resolves once the next frame has been
// painted, so a "Planning your week…" state shows before the planner runs.
// Plain timers, no native module, so it works the same on iOS, Android and web.

export function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    const raf = globalThis.requestAnimationFrame;
    // The frame callback runs before paint; the timeout after it runs once the frame is out.
    if (typeof raf === 'function') raf(() => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });
}
