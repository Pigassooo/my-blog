import { drawGlobe, projectChapterLine, type GlobeOrientation } from '../components/celestialGlobe';

type Point = { x: number; y: number };
type Camera = Point & { scale: number; angle: number };
const front = { yaw: 0, pitch: 0 };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (t: number) => t * t * (3 - 2 * t);
const shortestAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// The same rotation, scale and translation position both the rendered stars and the HTML labels.
function onScreen(p: Point, camera: Camera): Point {
  const cos = camera.scale * Math.cos(camera.angle);
  const sin = camera.scale * Math.sin(camera.angle);
  return { x: camera.x + cos * p.x - sin * p.y, y: camera.y + sin * p.x + cos * p.y };
}

function frameLine(stars: Point[], [upper, lower]: Point[]): Camera {
  const first = stars[0], last = stars[stars.length - 1];
  const dx = last.x - first.x, dy = last.y - first.y;
  const tx = lower.x - upper.x, ty = lower.y - upper.y;
  const scale = Math.hypot(tx, ty) / Math.hypot(dx, dy);
  const angle = shortestAngle(Math.atan2(ty, tx) - Math.atan2(dy, dx));
  const offset = onScreen(first, { x: 0, y: 0, scale, angle });
  return { x: upper.x - offset.x, y: upper.y - offset.y, scale, angle };
}

export function enableHomeScene() {
  const main = document.querySelector('main')!;
  const slot = main.querySelector<HTMLElement>('.instrument-slot')!;
  const globe = slot.querySelector<HTMLElement & { orientation?: GlobeOrientation }>('orion-globe')!;
  const hero = main.querySelector<HTMLElement>('.hero')!;
  const backdrop = hero.querySelector<HTMLCanvasElement>('.globe-backdrop')!;
  const context = backdrop.getContext('2d');
  const chapters = Array.from(main.querySelectorAll<HTMLElement>('.experience-stage'), section => ({
    section, line: section.querySelector<SVGLineElement>('.chart-connection line')!,
    nodes: Array.from(section.querySelectorAll<HTMLElement>('.chart-node')),
    stars: projectChapterLine(section.id, front), anchors: [] as Point[],
  }));
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const root = document.documentElement;
  let stops: number[] = [], views: Camera[] = [];
  let width = 0, height = 0, heroTop = 0, frame = 0;
  let lastProgress = NaN, lastCameraY = NaN;

  function measure() {
    root.style.setProperty('--home-top', main.offsetTop + 'px');
    const box = slot.getBoundingClientRect();
    width = root.clientWidth;
    height = root.clientHeight;
    if (!box.width || !box.height || !height) return;
    const y = window.scrollY;
    heroTop = hero.getBoundingClientRect().top + y;
    const lastStop = root.scrollHeight - height;
    stops = [0, ...chapters.map(({ section }) => Math.min(lastStop, section.getBoundingClientRect().top + y))];
    views = [{
      x: box.left + box.width / 2, y: y + box.top + box.height / 2,
      scale: Math.min(box.width / 390, box.height / 350), angle: 0,
    }];
    chapters.forEach((chapter, i) => {
      // The fallback line is also the responsive layout guide. It never moves with the labels.
      const line = chapter.line, matrix = line.getScreenCTM();
      chapter.anchors = matrix ? [
        new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value),
        new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value),
      ].map(p => {
        const at = p.matrixTransform(matrix);
        return { x: at.x, y: at.y + y - stops[i + 1] };
      }) : [];
      views.push(chapter.anchors.length && chapter.stars.length
        ? frameLine(chapter.stars, chapter.anchors) : views[i]);
    });
    backdrop.style.width = width + 'px';
    backdrop.style.height = height + 'px';
    lastProgress = NaN;
    render();
  }

  function paintBackdrop(camera: Camera, y: number, position: number, pose: GlobeOrientation,
    hardware: number, highlights: Record<string, number>) {
    if (!context) return;
    backdrop.style.transform = `translateY(${y - heroTop}px)`;
    // Render only the visible portion of the sphere at screen resolution.
    const density = Math.min(window.devicePixelRatio || 1,
      Math.sqrt(16_000_000 / (width * height)), 8192 / Math.max(width, height));
    const pixelsWide = Math.max(1, Math.round(width * density));
    const pixelsHigh = Math.max(1, Math.round(height * density));
    if (position === lastProgress && camera.y === lastCameraY &&
        backdrop.width === pixelsWide && backdrop.height === pixelsHigh) return;
    if (backdrop.width !== pixelsWide) backdrop.width = pixelsWide;
    if (backdrop.height !== pixelsHigh) backdrop.height = pixelsHigh;
    drawGlobe(context, pose, {
      x: camera.x * density, y: camera.y * density, roll: camera.angle * 180 / Math.PI,
      zoom: camera.scale / views[0].scale,
      width: 390 * camera.scale * density, height: 350 * camera.scale * density,
      hardwareOpacity: hardware, highlights,
    });
    lastProgress = position;
    lastCameraY = camera.y;
    backdrop.hidden = false;
  }

  function render() {
    if (!views.length) return;
    const y = Math.max(0, window.scrollY);
    let i = 0;
    while (i < stops.length - 2 && y >= stops[i + 1]) i++;
    const end = stops[i + 1];
    const start = Math.max(stops[i], end - height);
    const t = ease(clamp((y - start) / Math.max(1, end - start)));
    const position = motion.matches ? i + t : Math.round(i + t);
    const origin = views[0], from = views[i], to = views[i + 1];
    const fromY = from.y - Math.min(y - stops[i], start - stops[i]);
    const camera = motion.matches ? {
      x: mix(from.x, to.x, t), y: mix(fromY, to.y, t) + Math.min(0, stops.at(-1)! - y),
      scale: Math.exp(mix(Math.log(from.scale), Math.log(to.scale), t)),
      angle: from.angle + shortestAngle(to.angle - from.angle) * t,
    } : { ...views[position], y: views[position].y + stops[position] - y };
    const zoom = camera.scale / origin.scale;
    const degrees = camera.angle * 180 / Math.PI;
    globe.style.transform = `translate3d(${camera.x - origin.x}px, ${y + camera.y - origin.y}px, 0) rotate(${degrees}deg) scale(${zoom})`;

    const decorative = position > .08;
    if (globe.inert !== decorative) globe.inert = decorative;
    const hardware = 1 - ease(clamp((position - .08) / .68));
    const saved = globe.orientation ?? front;
    // Turn the marked face toward the reader even if the visitor previously dragged it out of view.
    const pose = { yaw: shortestAngle(saved.yaw) * hardware, pitch: saved.pitch * hardware };
    const highlights: Record<string, number> = {};
    const enhanced = Boolean(context && globe.orientation && decorative);
    chapters.forEach((chapter, index) => {
      const distance = index + 1 - position;
      const weight = clamp(1 - Math.abs(distance));
      highlights[chapter.section.id] = ease(weight) * (1 - hardware);
      const anchored = enhanced && chapter.anchors.length === 2 && chapter.stars.length > 0
        && (motion.matches || index + 1 === position);
      chapter.section.toggleAttribute('data-sky-chart', anchored);
      // Let the old label leave the shared junction before the next label arrives there.
      const visible = motion.matches ? ease(clamp((weight - .48) / .52)) : 1;
      chapter.section.style.setProperty('--chart-visibility', String(visible));
      chapter.section.style.setProperty('--chart-shift', (motion.matches ? Math.max(-1, Math.min(1, distance)) * 28 : 0) + 'px');
      if (!anchored || visible === 0) return;
      const stars = projectChapterLine(chapter.section.id, pose);
      chapter.nodes.forEach((node, n) => {
        const point = onScreen(n === 0 ? stars[0] : stars[stars.length - 1], camera);
        const anchor = chapter.anchors[n];
        node.style.setProperty('--point-x', (point.x - anchor.x) + 'px');
        node.style.setProperty('--point-y', (point.y - anchor.y + y - stops[index + 1]) + 'px');
      });
    });

    if (enhanced) {
      paintBackdrop(camera, y, position, pose, hardware, highlights);
    } else if (!backdrop.hidden) {
      backdrop.hidden = true;
      backdrop.width = backdrop.height = 1;
      lastProgress = NaN;
    }
    hero.style.setProperty('--hero-surface', String(motion.matches ? 1 - clamp(position) : 1));
  }

  function onScroll() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); });
  }
  const resize = new ResizeObserver(measure);
  [document.querySelector('.masthead')!, document.querySelector('#translation-note')!, hero, slot,
    ...chapters.flatMap(({ section, line }) => [section, line.closest('.chart-plot')!])]
    .forEach(element => resize.observe(element));
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('site:language', measure);
  motion.addEventListener('change', render);
  void customElements.whenDefined('orion-globe').then(render);
  measure();
}
