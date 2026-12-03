// track.js — the Senja Circuit: a closed loop built from control points
// smoothed with a Catmull-Rom spline, plus everything that lives on it:
// boost pads, oil slicks, cones, the start line and the racing geometry
// (nearest sample, progress along the loop, curvature ahead).
import { clamp } from './random.js';

// Control points of the loop, clockwise, in world units. The shape is a
// long start straight, a fast right-hander, a tight hairpin, a sweeping
// left, then a dipping S-chicane that cuts back to the final corner.
const CONTROL = [
  [500, 1350], [1000, 1350], [1500, 1330], [1950, 1220],
  [2200, 950], [2230, 650], [2050, 420], [1700, 330],
  [1300, 300], [950, 380], [800, 600], [950, 850],
  [700, 1050], [450, 1150],
];
const SCALE = 1.5;
const SUBDIVISIONS = 22;

export const TRACK = {
  halfWidth: 86,
  laps: 3,
};

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centerline. Samples are evenly spaced along the spline
// so "one sample" is a steady unit of progress around the lap.
function buildSamples() {
  const pts = CONTROL.map(([x, y]) => [x * SCALE, y * SCALE]);
  const raw = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < SUBDIVISIONS; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / SUBDIVISIONS));
    }
  }
  // Resample to even spacing by walking the polyline.
  const even = [];
  let acc = 0;
  let prev = raw[0];
  const spacing = 24;
  const totalLen = (() => {
    let len = 0;
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      const b = raw[(i + 1) % raw.length];
      len += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return len;
  })();
  const count = Math.max(64, Math.round(totalLen / spacing));
  const step = totalLen / count;
  let target = 0;
  let i = 0;
  while (even.length < count) {
    const a = raw[i % raw.length];
    const b = raw[(i + 1) % raw.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen === 0) { i++; continue; }
    while (target <= acc + segLen && even.length < count) {
      const t = (target - acc) / segLen;
      even.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      target += step;
    }
    acc += segLen;
    i++;
    prev = a;
  }
  void prev;
  // Tangent angle per sample.
  const samples = even.map((p, idx) => {
    const q = even[(idx + 1) % even.length];
    const r = even[(idx - 1 + even.length) % even.length];
    return { x: p[0], y: p[1], angle: Math.atan2(q[1] - r[1], q[0] - r[0]) };
  });
  // Curvature per sample: how much the road turns over the next samples.
  for (let idx = 0; idx < samples.length; idx++) {
    let turn = 0;
    for (let k = 1; k <= 6; k++) {
      const a = samples[idx].angle;
      const b = samples[(idx + k) % samples.length].angle;
      turn += Math.abs(((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    }
    samples[idx].curve = turn / 6;
  }
  return samples;
}

const samples = buildSamples();
export const SAMPLE_COUNT = samples.length;

// Rotate the samples so index 0 is the start/finish line, mid-way along
// the long bottom straight, and the cars run clockwise.
(function rotateToStartLine() {
  let best = 0;
  let bestDist = Infinity;
  const targetX = 1150 * SCALE;
  const targetY = 1350 * SCALE;
  for (let i = 0; i < samples.length; i++) {
    const d = Math.hypot(samples[i].x - targetX, samples[i].y - targetY);
    if (d < bestDist) { bestDist = d; best = i; }
  }
  const rotated = samples.slice(best).concat(samples.slice(0, best));
  for (let i = 0; i < samples.length; i++) samples[i] = rotated[i];
})();

export function sampleAt(i) {
  const n = samples.length;
  return samples[((i % n) + n) % n];
}

export function sampleCount() {
  return samples.length;
}

export function trackBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  return { minX, minY, maxX, maxY };
}

// Nearest centerline sample to a point. Brute force over ~300 samples is
// cheap and exact; cars only move a few pixels per tick.
export function nearestSample(x, y, hint = -1) {
  // Check a window around the hint first (cars move continuously).
  if (hint >= 0) {
    let best = hint;
    let bestD = Infinity;
    for (let k = -14; k <= 14; k++) {
      const idx = ((hint + k) % samples.length + samples.length) % samples.length;
      const s = samples[idx];
      const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
      if (d < bestD) { bestD = d; best = idx; }
    }
    // If the window's best is suspiciously far, fall through to full scan.
    if (bestD < (TRACK.halfWidth + 240) * (TRACK.halfWidth + 240)) {
      return { index: best, dist: Math.sqrt(bestD), sample: samples[best] };
    }
  }
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, dist: Math.sqrt(bestD), sample: samples[best] };
}

// Signed lateral offset from the centerline at a sample (positive = left).
export function lateralOffset(x, y, sample) {
  const dx = x - sample.x;
  const dy = y - sample.y;
  const nx = -Math.sin(sample.angle);
  const ny = Math.cos(sample.angle);
  return dx * nx + dy * ny;
}

// ---- Hazards and pickups, placed by lap fraction so they never move. ----

function placeOnTrack(fraction, lateral) {
  const idx = Math.floor(fraction * samples.length) % samples.length;
  const s = samples[idx];
  const nx = -Math.sin(s.angle);
  const ny = Math.cos(s.angle);
  return { x: s.x + nx * lateral, y: s.y + ny * lateral, angle: s.angle, index: idx };
}

export const BOOST_PADS = [
  placeOnTrack(0.10, 0),
  placeOnTrack(0.42, -20),
  placeOnTrack(0.74, 18),
];

export const OIL_SLICKS = [
  placeOnTrack(0.27, 30),
  placeOnTrack(0.58, -34),
  placeOnTrack(0.90, 0),
];

export const CONES = [
  placeOnTrack(0.615, -38), placeOnTrack(0.615, 38),
  placeOnTrack(0.645, -38), placeOnTrack(0.645, 38),
  placeOnTrack(0.965, 0),
];

export function trackLength() {
  return samples.length;
}

export function clampProgress(progress) {
  return clamp(progress, -80, TRACK.laps * samples.length);
}
