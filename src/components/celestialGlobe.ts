// The instrument, its engravings and the stars share a world coordinate system.
type Point = { x: number; y: number; z: number };
type SamePlane = { u: Point; v: Point; normal: Point };
const TAU = Math.PI * 2;
const globeRadius = 103;
const radians = (angle: number) => (angle * Math.PI) / 180;
const point = (x: number, y: number, z: number): Point => ({ x, y, z });
const unit = (value: number) => Math.max(0, Math.min(1, value));

function plane(roll: number, tilt: number): SamePlane {
  const a = radians(roll),
    b = radians(tilt);
  const u = point(Math.cos(a), Math.sin(a), 0);
  const v = point(-u.y * Math.cos(b), u.x * Math.cos(b), Math.sin(b));
  return { u, v, normal: point(u.y * v.z, -u.x * v.z, Math.cos(b)) };
}

function position(frame: SamePlane, angle: number, radius: number, height = 0) {
  const x = Math.cos(angle) * radius,
    y = Math.sin(angle) * radius;
  const { u, v, normal: n } = frame;
  return point(
    u.x * x + v.x * y + n.x * height,
    u.y * x + v.y * y + n.y * height,
    u.z * x + v.z * y + n.z * height,
  );
}

type Ring = { sections: Point[][]; ruled: boolean; bronze: boolean; normal: Point };
function ring(
  radius: number,
  width: number,
  depth: number,
  frame: SamePlane,
  divisions: number,
  ruled = false,
  bronze = false,
): Ring {
  const sections = Array.from({ length: divisions }, (_, i) => {
    const angle = (i * TAU) / divisions;
    return [
      position(frame, angle, radius, depth),
      position(frame, angle, radius - width, depth),
      position(frame, angle, radius, -depth),
      position(frame, angle, radius - width, -depth),
    ];
  });
  return { sections, ruled, bronze, normal: frame.normal };
}

function buildRings(subdivisions: number) {
  return [
    ring(150, 6.2, 1.7, plane(64, 33), 144 * subdivisions, true),
    ring(139, 4.8, 1.6, plane(68, -66), 120 * subdivisions, true, true),
    ring(130, 2.4, 1, plane(29, 64), 112 * subdivisions),
    ring(145, 10.8, 1.7, plane(-22, 67), 144 * subdivisions, true),
  ];
}
const rings = buildRings(1);
const closeupRings = buildRings(2);

const globeFrame = plane(-22, 67);
const graticule = [
  ...[-60, -40, -20, 0, 20, 40, 60].map((lat) =>
    Array.from({ length: 97 }, (_, i) => {
      const angle = radians(lat);
      return position(
        globeFrame,
        (i / 96) * TAU,
        globeRadius * Math.cos(angle),
        globeRadius * Math.sin(angle),
      );
    }),
  ),
  ...Array.from({ length: 16 }, (_, longitude) =>
    Array.from({ length: 49 }, (_, i) => {
      const lat = Math.PI * (i / 48 - 0.5);
      return position(
        globeFrame,
        (longitude / 16) * TAU,
        globeRadius * Math.cos(lat),
        globeRadius * Math.sin(lat),
      );
    }),
  ),
];

// Camera-facing at rest, with limbs mapped onto the near hemisphere.
const orion = [
  [-0.44, 0.39],
  [-0.16, 0.68],
  [0.26, 0.45],
  [0.21, -0.04],
  [0.07, -0.09],
  [-0.07, -0.14],
  [-0.38, -0.6],
  [0.37, -0.58],
  [-0.65, 0.18],
  [-0.73, 0.52],
].map(([x, y]) => point(x * globeRadius, y * globeRadius, Math.sqrt(1 - x * x - y * y) * globeRadius));
const connections = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 0],
  [5, 6],
  [3, 7],
  [0, 8],
  [8, 9],
];
// Paths follow the engraved Orion edges from the first label to the second.
const chapterLines = new Map<string, readonly number[]>([
  ['education', [5, 6]],
  ['internships', [0, 5]],
  ['project-experience', [3, 4, 5]],
]);
const fieldStars = Array.from({ length: 150 }, (_, i) => {
  const y = 1 - ((i + 0.5) * 2) / 150,
    angle = i * 2.399963229728653;
  const radius = globeRadius * Math.sqrt(1 - y * y);
  return point(Math.cos(angle) * radius, y * globeRadius, Math.sin(angle) * radius);
});

type ScreenPoint = { x: number; y: number; z: number };
type XY = Pick<ScreenPoint, 'x' | 'y'>;
type Surface = {
  corners: ScreenPoint[];
  next: ScreenPoint[];
  z: number;
  index: number;
  ruled: boolean;
  bronze: boolean;
  facing: boolean;
};

function brass(amount: number, bronze = false) {
  const f = unit(amount);
  return bronze
    ? `rgb(${66 + Math.round(176 * f)},${40 + Math.round(146 * f)},${27 + Math.round(89 * f)})`
    : `rgb(${78 + Math.round(174 * f)},${53 + Math.round(169 * f)},${27 + Math.round(143 * f)})`;
}

export type GlobeOrientation = { yaw: number; pitch: number };
type Framing = {
  x: number; y: number; width: number; height: number; roll: number; zoom: number;
  hardwareOpacity?: number;
  highlights?: Readonly<Record<string, number>>;
};

function projector({ yaw, pitch }: GlobeOrientation) {
  const cY = Math.cos(yaw),
    sY = Math.sin(yaw),
    cP = Math.cos(pitch),
    sP = Math.sin(pitch);
  return (p: Point): ScreenPoint => {
    const x = p.x * cY + p.z * sY,
      z = p.z * cY - p.x * sY;
    const depth = p.y * sP + z * cP;
    const perspective = 810 / (810 - depth);
    return { x: x * perspective, y: -(p.y * cP - z * sP) * perspective, z: depth };
  };
}

export function projectChapterLine(id: string, pose: GlobeOrientation): ScreenPoint[] {
  const project = projector(pose);
  return (chapterLines.get(id) ?? []).map(index => project(orion[index]));
}

// Framing is in backing-store pixels. The viewport clips the enlarged geometry when used as a backdrop.
export function drawGlobe(ctx: CanvasRenderingContext2D, pose: GlobeOrientation, framing?: Framing) {
  const { width, height } = ctx.canvas;
  const camera = framing ?? { x: width / 2, y: height / 2, width, height, roll: 0, zoom: 1 };
  const hardware = unit(framing?.hardwareOpacity ?? 1);
  const chart = 1 - hardware;
  const detail = unit((camera.zoom - 1) / 2);
  const fine = 1 / Math.max(1, camera.zoom);
  const project = projector(pose);
  const scale = Math.min(camera.width / 390, camera.height / 350);
  const cos = Math.cos(radians(camera.roll)) * scale;
  const sin = Math.sin(radians(camera.roll)) * scale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(cos, sin, -sin, cos, camera.x, camera.y);
  ctx.lineJoin = 'round';
  function stroke(a: XY, b: XY, color: string, weight: number) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
  function circle(x: number, y: number, radius: number, color: string | CanvasGradient) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fill();
  }
  function face(a: XY, b: XY, c: XY, d: XY, color: string) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function glint(p: XY, size: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - size);
    ctx.lineTo(p.x + size * 0.17, p.y - size * 0.17);
    ctx.lineTo(p.x + size * 0.78, p.y);
    ctx.lineTo(p.x + size * 0.17, p.y + size * 0.17);
    ctx.lineTo(p.x, p.y + size);
    ctx.lineTo(p.x - size * 0.17, p.y + size * 0.17);
    ctx.lineTo(p.x - size * 0.78, p.y);
    ctx.lineTo(p.x - size * 0.17, p.y - size * 0.17);
    ctx.closePath();
    ctx.fill();
  }

  const glow = ctx.createRadialGradient(0, 0, 72, 0, 0, 171);
  glow.addColorStop(0, 'rgba(95,157,186,.12)');
  glow.addColorStop(1, 'rgba(70,134,166,0)');
  circle(0, 0, 171, glow);

  const surfaces: Surface[] = [];
  for (const band of hardware === 0 ? [] : framing ? closeupRings : rings) {
    const sections = band.sections.map((section) => section.map(project));
    const facing = project(band.normal).z >= 0;
    sections.forEach((corners, index) => {
      if (framing) {
        // Skip offscreen pieces of the rings in a close-up. Each piece fits within 24 model units.
        const p = corners[0];
        const x = camera.x + cos * p.x - sin * p.y;
        const y = camera.y + sin * p.x + cos * p.y;
        const margin = 24 * scale;
        if (x < -margin || y < -margin || x > width + margin || y > height + margin) return;
      }
      const next = sections[(index + 1) % sections.length];
      surfaces.push({
        corners,
        next,
        z: (corners[0].z + next[0].z) / 2,
        index: framing ? index / 2 : index,
        ruled: band.ruled,
        bronze: band.bronze,
        facing,
      });
    });
  }
  surfaces.sort((a, b) => a.z - b.z);

  function drawBand(s: Surface) {
    const a = s.corners,
      b = s.next,
      outer = s.facing ? 0 : 2,
      inner = s.facing ? 1 : 3;
    const near = unit((s.z + 145) / 290);
    const light = unit(0.49 - a[0].x / 630 - a[0].y / 460 + near * 0.15);
    const highlight = Math.pow(unit(1 - Math.abs((a[0].x + a[0].y * 0.78 + 53) / 50)), 2);
    const shade = light * 0.76 + highlight * 0.28;
    face(a[0], b[0], b[2], a[2], brass(shade - 0.22, s.bronze));
    face(a[1], b[1], b[3], a[3], brass(shade - 0.37, s.bronze));
    face(a[outer], b[outer], b[inner], a[inner], brass(shade, s.bronze));
    stroke(a[outer], b[outer], brass(shade + 0.23, s.bronze), 0.72);
    stroke(a[inner], b[inner], brass(shade - 0.32, s.bronze), 0.53);
    const fineTick = s.index % 2 === 1 && detail > 0;
    if (s.ruled && (s.index % 2 === 0 || fineTick)) {
      const extent = fineTick ? 0.17 : s.index % 12 === 0 ? 0.82 : s.index % 6 === 0 ? 0.62 : 0.32;
      const p = a[outer],
        q = a[inner];
      stroke(
        { x: p.x + (q.x - p.x) * 0.13, y: p.y + (q.y - p.y) * 0.13 },
        { x: p.x + (q.x - p.x) * extent, y: p.y + (q.y - p.y) * extent },
        brass(shade - 0.47, s.bronze),
        fineTick ? 0.24 * detail : 0.7 - 0.22 * detail,
      );
    }
  }

  function spindle(sign: number) {
    const axis = point(0.42 * sign, 0.865 * sign, 0.272 * sign);
    const at = (r: number) => project(point(axis.x * r, axis.y * r, axis.z * r));
    const start = at(103),
      end = at(172);
    stroke(start, end, '#5d4230', 3.4);
    stroke(start, end, '#e1b575', 1.35);
    for (const [distance, radius] of [
      [146, 3.3],
      [153, 4.4],
      [160, 2.7],
      [170, 2.3],
    ]) {
      const p = at(distance);
      const shine = ctx.createRadialGradient(
        p.x - radius * 0.35,
        p.y - radius * 0.4,
        0,
        p.x,
        p.y,
        radius,
      );
      shine.addColorStop(0, '#fff0be');
      shine.addColorStop(0.4, '#ddba7d');
      shine.addColorStop(1, '#67482f');
      circle(p.x, p.y, radius, shine);
    }
    return end.z;
  }
  const northIsNear = project(point(0.42, 0.865, 0.272)).z >= 0;
  let split = 0;
  if (hardware > 0) {
    ctx.save();
    ctx.globalAlpha *= hardware;
    spindle(northIsNear ? -1 : 1);
    while (split < surfaces.length && surfaces[split].z < 0) drawBand(surfaces[split++]);
    ctx.restore();
  }

  // The opaque sphere hides the far halves of the hoops and celestial lines.
  const edge = globeRadius / Math.sqrt(1 - (globeRadius / 810) ** 2);
  const enamel = ctx.createRadialGradient(-31, -39, 4, 7, 5, edge * 1.08);
  enamel.addColorStop(0, '#33566a');
  enamel.addColorStop(0.35, '#213f52');
  enamel.addColorStop(0.76, '#112d40');
  enamel.addColorStop(0.94, '#0e2333');
  enamel.addColorStop(1, '#53747c');
  circle(0, 0, edge, enamel);
  if (chart > 0) circle(0, 0, edge, `rgba(3,16,29,${.54 * chart})`);
  ctx.save();
  ctx.globalAlpha *= 1 - .35 * chart;
  ctx.beginPath();
  ctx.arc(0, 0, edge, 0, TAU);
  ctx.strokeStyle = '#839e9a';
  ctx.lineWidth = 0.75 * fine;
  ctx.stroke();
  for (const trail of graticule) {
    ctx.beginPath();
    let started = false;
    for (const location of trail) {
      const p = project(location);
      if (p.z < (globeRadius * globeRadius) / 810) {
        started = false;
        continue;
      }
      if (started) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      started = true;
    }
    ctx.strokeStyle = 'rgba(159,197,202,.32)';
    ctx.lineWidth = (0.57 - 0.12 * detail) * fine;
    ctx.stroke();
  }
  fieldStars.forEach((star, index) => {
    const p = project(star);
    if (p.z > 13)
      circle(p.x, p.y, fine * (index % 13 === 0 ? 1.15 : index % 4 === 0 ? 0.8 : 0.52), 'rgba(205,228,223,.68)');
  });
  ctx.restore();
  const stars = orion.map(project);
  for (const [a, b] of connections) {
    if (stars[a].z > 14 && stars[b].z > 14)
      stroke(stars[a], stars[b], `rgba(235,218,164,${.72 - .42 * chart})`, 0.85 * fine);
  }

  // A junction can belong to both the incoming and outgoing chapter. Draw its glint once.
  const accents = new Array<number>(stars.length).fill(0);
  for (const [chapter, path] of chapterLines) {
    // All three routes are faintly marked on the home globe before one comes into focus.
    const weight = unit(.20 * hardware + (framing?.highlights?.[chapter] ?? 0));
    if (weight === 0) continue;
    path.forEach((index, i) => {
      const endpoint = i === 0 || i === path.length - 1;
      accents[index] = unit(accents[index] + weight * (endpoint ? 1 : .4));
      if (i === 0) return;
      const a = stars[path[i - 1]], b = stars[index];
      if (a.z > 14 && b.z > 14) stroke(a, b, `rgba(255,219,148,${weight})`, 1.35 * fine);
    });
  }
  stars.forEach((p, i) => {
    if (p.z <= 14) return;
    const accent = accents[i];
    const magnitude = i === 0 || i === 7 ? 5.2 : i === 2 || i === 6 ? 3.9 : 2.75;
    const base = magnitude * (1 - .36 * chart);
    const size = fine * (base + (7.5 - base) * accent);
    ctx.save();
    ctx.globalAlpha *= 1 - .49 * chart * (1 - accent);
    const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, size * 2.8);
    halo.addColorStop(0, 'rgba(255,224,162,.43)');
    halo.addColorStop(1, 'rgba(255,224,162,0)');
    circle(p.x, p.y, size * 2.8, halo);
    glint(p, size, '#ffedbe');
    circle(p.x, p.y, size * 0.24, '#fff9db');
    ctx.restore();
  });
  if (hardware > 0) {
    ctx.save();
    ctx.globalAlpha *= hardware;
    for (let i = split; i < surfaces.length; i++) drawBand(surfaces[i]);
    spindle(northIsNear ? 1 : -1);
    ctx.restore();
  }
}
