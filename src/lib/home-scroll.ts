export function enableStageScrolling() {
  const stages = Array.from(document.querySelectorAll<HTMLElement>('.experience-stage'));
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const root = document.documentElement;

  function canSnap() {
    return motion.matches && (window.visualViewport?.scale ?? 1) === 1;
  }

  function adjacentStop(from: number, direction: number) {
    const limit = root.scrollHeight - root.clientHeight;
    const starts = [0, ...stages.map(stage => Math.min(limit, stage.getBoundingClientRect().top + window.scrollY))];
    for (let i = 1; i < starts.length; i++) {
      // A tall panel scrolls normally between its top and bottom edges.
      const overflow = starts[i] - starts[i - 1] - root.clientHeight;
      const previousBottom = starts[i - 1] + (overflow > 3 ? overflow : 0);
      const departure = direction > 0 ? previousBottom : starts[i];
      if (Math.abs(from - departure) <= 3) return direction > 0 ? starts[i] : previousBottom;
    }
  }

  let lastWheel = -Infinity;
  let wheelDistance = 0;
  let wheelHandled = false;
  window.addEventListener('wheel', event => {
    if (!canSnap() || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey
      || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;

    // Trackpads send a tail of wheel events after the fingers leave the surface.
    if (event.timeStamp - lastWheel > 180 || Math.sign(event.deltaY) !== Math.sign(wheelDistance)) {
      wheelDistance = 0;
      wheelHandled = false;
    }
    lastWheel = event.timeStamp;
    if (wheelHandled) { event.preventDefault(); return; }
    const target = adjacentStop(window.scrollY, event.deltaY);
    if (target === undefined) return;
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? root.clientHeight : 1;
    wheelDistance += event.deltaY * unit;
    if (Math.abs(wheelDistance) < 16) return;
    wheelHandled = true;
    window.scrollTo({ top: target, behavior: 'smooth' });
  }, { passive: false });

  let start: { x: number; y: number; scroll: number } | undefined;
  window.addEventListener('touchstart', event => {
    const finger = event.touches[0];
    start = event.touches.length === 1 && canSnap()
      ? { x: finger.clientX, y: finger.clientY, scroll: window.scrollY } : undefined;
  }, { passive: true });
  window.addEventListener('touchcancel', () => { start = undefined; }, { passive: true });
  window.addEventListener('touchend', event => {
    const origin = start;
    start = undefined;
    if (!origin || event.touches.length || !canSnap()) return;
    const finger = event.changedTouches[0];
    const dy = origin.y - finger.clientY;
    if (Math.abs(dy) < 30 || Math.abs(dy) < Math.abs(origin.x - finger.clientX) * 1.3) return;
    const target = adjacentStop(origin.scroll, dy);
    if (target === undefined) return;
    if (event.cancelable) event.preventDefault();
    window.scrollTo({ top: target, behavior: 'smooth' });
  }, { passive: false });
}
