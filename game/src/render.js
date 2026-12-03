// render.js — everything the player sees. The static world (grass, track,
// curbs, grandstand, trees) is painted once onto an offscreen canvas;
// each frame draws the camera's slice of it, then the live pieces
// (pads, slicks, cones, cars, particles) and the HUD on top.
import { TRACK, sampleAt, sampleCount, trackBounds, BOOST_PADS, OIL_SLICKS, CONES } from './track.js';
import { clamp, formatTime, makeRng } from './random.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

const FONT = '"Arial Black", Arial, sans-serif';

function text(ctx, str, x, y, size, color, align = 'center', stroke = 'rgba(0,0,0,0.65)') {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, size / 7);
  ctx.strokeStyle = stroke;
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function pill(ctx, x, y, w, h, fill, strokeColor) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fillStyle = fill;
  ctx.fill();
  if (strokeColor) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  }
}

// ---- Static world layer -------------------------------------------------

function edgePoint(s, side, dist) {
  const nx = -Math.sin(s.angle);
  const ny = Math.cos(s.angle);
  return [s.x + nx * dist * side, s.y + ny * dist * side];
}

export function buildStaticLayer() {
  const b = trackBounds();
  const margin = 320;
  const ox = b.minX - margin;
  const oy = b.minY - margin;
  const w = Math.ceil(b.maxX - b.minX + margin * 2);
  const h = Math.ceil(b.maxY - b.minY + margin * 2);
  const layer = document.createElement('canvas');
  layer.width = w;
  layer.height = h;
  const c = layer.getContext('2d');
  const rng = makeRng(20261202);

  // Grass with mow stripes and speckles.
  c.fillStyle = '#4c7a3d';
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(-ox, -oy);
  for (let x = -400; x < w + 800; x += 260) {
    c.fillStyle = 'rgba(255,255,255,0.045)';
    c.beginPath();
    c.moveTo(x, -400);
    c.lineTo(x + 130, -400);
    c.lineTo(x - 130, h + 400);
    c.lineTo(x - 260, h + 400);
    c.closePath();
    c.fill();
  }
  for (let i = 0; i < 5200; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    c.fillStyle = rng.next() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,180,0.08)';
    c.beginPath();
    c.arc(x, y, rng.range(1, 3.2), 0, Math.PI * 2);
    c.fill();
  }

  const path = () => {
    c.beginPath();
    const n = sampleCount();
    for (let i = 0; i <= n; i++) {
      const s = sampleAt(i % n);
      if (i === 0) c.moveTo(s.x, s.y);
      else c.lineTo(s.x, s.y);
    }
    c.closePath();
  };

  // Dirt runoff, then asphalt with a dark edge.
  c.lineJoin = 'round';
  c.lineCap = 'round';
  path();
  c.strokeStyle = '#8a6b45';
  c.lineWidth = TRACK.halfWidth * 2 + 76;
  c.stroke();
  path();
  c.strokeStyle = '#1b1e24';
  c.lineWidth = TRACK.halfWidth * 2 + 10;
  c.stroke();
  path();
  c.strokeStyle = '#33373f';
  c.lineWidth = TRACK.halfWidth * 2;
  c.stroke();
  // Subtle asphalt texture.
  for (let i = 0; i < 2600; i++) {
    const s = sampleAt(rng.int(0, sampleCount() - 1));
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, TRACK.halfWidth - 8);
    c.fillStyle = rng.next() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.05)';
    c.beginPath();
    c.arc(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, rng.range(1, 3), 0, Math.PI * 2);
    c.fill();
  }
  // Centre dashes.
  path();
  c.strokeStyle = 'rgba(232,232,232,0.55)';
  c.lineWidth = 4;
  c.setLineDash([26, 34]);
  c.stroke();
  c.setLineDash([]);

  // Red-white curbs on both edges.
  const n = sampleCount();
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < n; i += 5) {
      const a = edgePoint(sampleAt(i), side, TRACK.halfWidth + 3);
      const bPt = edgePoint(sampleAt((i + 5) % n), side, TRACK.halfWidth + 3);
      c.strokeStyle = (Math.floor(i / 5) % 2 === 0) ? '#e11d2e' : '#f5f5f5';
      c.lineWidth = 11;
      c.beginPath();
      c.moveTo(a[0], a[1]);
      c.lineTo(bPt[0], bPt[1]);
      c.stroke();
    }
  }

  // Start / finish checker line at sample 0.
  const s0 = sampleAt(0);
  const dirX = Math.cos(s0.angle);
  const dirY = Math.sin(s0.angle);
  const nX = -dirY;
  const nY = dirX;
  const cell = 11;
  const cols = Math.floor((TRACK.halfWidth * 2) / cell);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = s0.x + dirX * (row * cell - cell) + nX * (col * cell - TRACK.halfWidth);
      const cy = s0.y + dirY * (row * cell - cell) + nY * (col * cell - TRACK.halfWidth);
      c.fillStyle = (row + col) % 2 === 0 ? '#111' : '#fff';
      c.save();
      c.translate(cx, cy);
      c.rotate(s0.angle);
      c.fillRect(0, 0, cell, cell);
      c.restore();
    }
  }

  // Bridge banner over the start straight: two posts and a sign.
  const bx = s0.x + dirX * 150;
  const by = s0.y + dirY * 150;
  c.fillStyle = '#2a2e35';
  c.fillRect(bx + nX * (TRACK.halfWidth + 26) - 8, by + nY * (TRACK.halfWidth + 26) - 8, 16, 16);
  c.fillRect(bx - nX * (TRACK.halfWidth + 26) - 8, by - nY * (TRACK.halfWidth + 26) - 8, 16, 16);
  c.save();
  c.translate(bx, by);
  c.rotate(s0.angle);
  c.fillStyle = '#ff7a1a';
  c.fillRect(-TRACK.halfWidth - 26, -26, (TRACK.halfWidth + 26) * 2, 20);
  c.fillStyle = '#fff';
  c.font = `900 15px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('S E N J A   S P E E D W A Y', 0, -15);
  c.restore();

  // Grandstand along the start straight, outside the track.
  const gs = sampleAt(Math.floor(n * 0.985));
  const gx = gs.x - Math.sin(gs.angle) * (TRACK.halfWidth + 190);
  const gy = gs.y + Math.cos(gs.angle) * (TRACK.halfWidth + 190);
  c.save();
  c.translate(gx, gy);
  c.rotate(gs.angle);
  c.fillStyle = '#20242c';
  c.fillRect(-260, -46, 520, 92);
  c.fillStyle = '#ff7a1a';
  c.fillRect(-260, -46, 520, 12);
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < 46; k++) {
      c.fillStyle = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#f5f5f5'][rng.int(0, 4)];
      c.beginPath();
      c.arc(-248 + k * 11, -24 + r * 24, 4, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();

  // Tire stacks guarding the hairpin and chicane exits.
  for (const f of [0.16, 0.36, 0.55, 0.66, 0.82]) {
    const s = sampleAt(Math.floor(f * n));
    for (const side of [-1, 1]) {
      const [tx, ty] = edgePoint(s, side, TRACK.halfWidth + 42);
      for (let k = 0; k < 3; k++) {
        c.fillStyle = k % 2 === 0 ? '#181a1e' : '#e11d2e';
        c.beginPath();
        c.arc(tx + (rng.next() - 0.5) * 26, ty + (rng.next() - 0.5) * 26, 11, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#333';
        c.beginPath();
        c.arc(tx, ty, 4, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  // Trees and bushes, kept clear of the road.
  for (let i = 0; i < 260; i++) {
    const x = rng.range(ox + 60, ox + w - 60);
    const y = rng.range(oy + 60, oy + h - 60);
    let minD = Infinity;
    for (let k = 0; k < n; k += 4) {
      const s = sampleAt(k);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < minD) minD = d;
    }
    if (minD < TRACK.halfWidth + 130) continue;
    const r = rng.range(13, 26);
    c.fillStyle = '#2c5426';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3f7031';
    c.beginPath(); c.arc(x - r * 0.25, y - r * 0.25, r * 0.72, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#6b4a2f';
    c.beginPath(); c.arc(x + r * 0.3, y + r * 0.3, 3, 0, Math.PI * 2); c.fill();
  }
  c.restore();
  return { canvas: layer, ox, oy, w, h };
}

// ---- Live world -----------------------------------------------------------

function drawBoostPad(ctx, pad, camX, camY, time) {
  const pulse = 0.65 + 0.35 * Math.sin(time * 6);
  ctx.save();
  ctx.translate(pad.x - camX, pad.y - camY);
  ctx.rotate(pad.angle);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#22d3ee';
  for (let k = -1; k <= 1; k++) {
    ctx.beginPath();
    ctx.moveTo(-14 + k * 16, -30);
    ctx.lineTo(2 + k * 16, 0);
    ctx.lineTo(-14 + k * 16, 30);
    ctx.lineTo(-2 + k * 16, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(34,211,238,0.9)';
  ctx.lineWidth = 2;
  ctx.strokeRect(-34, -44, 68, 88);
  ctx.restore();
}

function drawOil(ctx, slick, camX, camY, time) {
  ctx.save();
  ctx.translate(slick.x - camX, slick.y - camY);
  ctx.rotate(slick.angle);
  ctx.fillStyle = 'rgba(12,10,18,0.88)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 34, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(150,90,220,${0.25 + 0.15 * Math.sin(time * 3)})`;
  ctx.beginPath();
  ctx.ellipse(-6, -4, 18, 10, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCone(ctx, cone, camX, camY) {
  const x = (cone.hit ? cone.x : cone.ox ?? cone.x) - camX;
  const y = (cone.hit ? cone.y : cone.oy ?? cone.y) - camY;
  const alpha = cone.hit ? clamp(cone.life / 1.4, 0, 1) : 1;
  ctx.save();
  ctx.translate(x, y);
  if (cone.hit) ctx.rotate(cone.spin * (1.4 - cone.life));
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ff6b1a';
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(9, 8);
  ctx.lineTo(-9, 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-6, -1, 12, 4);
  ctx.fillStyle = '#c2410c';
  ctx.fillRect(-10, 8, 20, 4);
  ctx.restore();
}

function drawCar(ctx, car, camX, camY, time) {
  const x = car.x - camX;
  const y = car.y - camY;
  ctx.save();
  ctx.translate(x, y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(3, 4, 24, 14, car.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(car.angle);
  // Boost glow.
  if (car.boostTimer > 0) {
    ctx.fillStyle = 'rgba(34,211,238,0.5)';
    ctx.beginPath();
    ctx.ellipse(-22, 0, 16, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Wheels (front pair steers).
  ctx.fillStyle = '#101114';
  const steer = (car.steerVisual || 0) * 0.38;
  const wheels = [
    [13, -12, steer], [13, 12, steer], [-13, -12, 0], [-13, 12, 0],
  ];
  for (const [wx, wy, wa] of wheels) {
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(wa);
    ctx.fillRect(-7, -4, 14, 8);
    ctx.restore();
  }
  // Body: tapered nose, rear wing, stripe.
  const grad = ctx.createLinearGradient(0, -11, 0, 11);
  grad.addColorStop(0, car.color);
  grad.addColorStop(0.5, car.color);
  grad.addColorStop(1, car.dark);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(17, -9);
  ctx.lineTo(-16, -11);
  ctx.lineTo(-20, -8);
  ctx.lineTo(-20, 8);
  ctx.lineTo(-16, 11);
  ctx.lineTo(17, 9);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Racing stripe.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-14, -2.5, 34, 5);
  // Roof and glass.
  ctx.fillStyle = car.dark;
  ctx.beginPath();
  ctx.roundRect(-6, -7.5, 13, 15, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,220,255,0.9)';
  ctx.fillRect(6, -6.5, 5, 13);
  ctx.fillRect(-12, -6.5, 4, 13);
  // Rear wing.
  ctx.fillStyle = '#14161a';
  ctx.fillRect(-23, -13, 5, 26);
  ctx.fillStyle = car.color;
  ctx.fillRect(-23, -13, 2, 26);
  // Headlights and brake lights.
  ctx.fillStyle = '#fff8c0';
  ctx.fillRect(20, -7, 2.5, 4);
  ctx.fillRect(20, 3, 2.5, 4);
  ctx.fillStyle = car.braking ? '#ff2d2d' : '#a11';
  ctx.fillRect(-21.5, -7, 2.5, 4);
  ctx.fillRect(-21.5, 3, 2.5, 4);
  // Number on the roof.
  ctx.fillStyle = '#fff';
  ctx.font = `900 9px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(car.isPlayer ? '1' : car.name[0], 0.5, 0.5);
  ctx.restore();

  // Name tag + player ring.
  ctx.font = `900 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText(car.name, x, y - 32);
  ctx.fillStyle = car.isPlayer ? '#fff' : car.color;
  ctx.fillText(car.name, x, y - 32);
  if (car.isPlayer) {
    ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.4 * Math.sin(time * 5)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 30, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export function drawWorld(ctx, game, layer) {
  const { cam } = game;
  ctx.drawImage(layer.canvas, cam.x - layer.ox, cam.y - layer.oy, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);
  for (const pad of BOOST_PADS) drawBoostPad(ctx, pad, cam.x, cam.y, game.time);
  for (const slick of OIL_SLICKS) drawOil(ctx, slick, cam.x, cam.y, game.time);
  for (const cone of CONES) drawCone(ctx, cone, cam.x, cam.y);
  const order = [...game.racers].sort((a, b) => a.y - b.y);
  for (const car of order) drawCar(ctx, car, cam.x, cam.y, game.time);
  game.particles.draw(ctx, cam.x, cam.y);
}

// ---- Minimap ---------------------------------------------------------------

let miniPts = null;
function minimapPoints() {
  if (miniPts) return miniPts;
  const n = sampleCount();
  const pts = [];
  for (let i = 0; i < n; i += 3) pts.push(sampleAt(i));
  miniPts = pts;
  return pts;
}

function drawMinimap(ctx, game, x, y, w, h) {
  const b = trackBounds();
  const pad = 12;
  const sx = (w - pad * 2) / (b.maxX - b.minX);
  const sy = (h - pad * 2) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = x + pad + ((w - pad * 2) - (b.maxX - b.minX) * s) / 2;
  const oy = y + pad + ((h - pad * 2) - (b.maxY - b.minY) * s) / 2;
  const px = (wx) => ox + (wx - b.minX) * s;
  const py = (wy) => oy + (wy - b.minY) * s;
  pill(ctx, x, y, w, h, 'rgba(10,12,18,0.72)', 'rgba(255,255,255,0.25)');
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = '#8b93a3';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  const pts = minimapPoints();
  ctx.moveTo(px(pts[0].x), py(pts[0].y));
  for (const p of pts) ctx.lineTo(px(p.x), py(p.y));
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Start line tick.
  const s0 = sampleAt(0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(px(s0.x) - 4, py(s0.y) - 4, 8, 8);
  for (const car of game.racers) {
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(px(car.x), py(car.y), car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
  text(ctx, 'SIRKUIT SENJA', x + w / 2, y + 11, 10, '#ffd166');
}

// ---- HUD -------------------------------------------------------------------

export function drawHUD(ctx, game) {
  const player = game.player;
  const order = game.order;
  const pos = order.indexOf(player) + 1;
  const lap = clamp(player.lap, 1, TRACK.laps);
  const speedKmh = Math.round(Math.abs(player.speed) * 0.88);

  // Top-left: lap + position.
  pill(ctx, 16, 14, 208, 76, 'rgba(10,12,18,0.72)', 'rgba(255,255,255,0.25)');
  text(ctx, `LAP ${lap}/${TRACK.laps}`, 122, 40, 26, '#fff');
  text(ctx, `POS ${pos}/4`, 122, 70, 20, pos === 1 ? '#ffd166' : '#7dd3fc');

  // Top-center: race clock + best lap.
  pill(ctx, VIEW_W / 2 - 130, 14, 260, 76, 'rgba(10,12,18,0.72)', 'rgba(255,255,255,0.25)');
  text(ctx, formatTime(game.raceTime), VIEW_W / 2, 40, 26, '#fff');
  const best = player.bestLap == null ? 'BEST --:--.--' : `BEST ${formatTime(player.bestLap)}`;
  text(ctx, best, VIEW_W / 2, 70, 15, '#ffd166');
  if (game.state === 'racing' && lap === TRACK.laps && !player.finished) {
    text(ctx, 'FINAL LAP!', VIEW_W / 2, 116, 22, '#ff7a1a');
  }
  if (game.wrongWay) {
    text(ctx, 'SALAH ARAH! PUTAR BALIK!', VIEW_W / 2, 148, 22, '#ff2d2d');
  }

  // Minimap top-right.
  drawMinimap(ctx, game, VIEW_W - 236, 14, 220, 158);

  // Bottom-left: speed.
  pill(ctx, 16, VIEW_H - 92, 218, 76, 'rgba(10,12,18,0.72)', 'rgba(255,255,255,0.25)');
  text(ctx, `${speedKmh}`, 92, VIEW_H - 58, 40, '#fff', 'right');
  text(ctx, 'km/h', 104, VIEW_H - 52, 16, '#9fb3c8', 'left');
  const ratio = clamp(Math.abs(player.speed) / 355, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(150, VIEW_H - 66, 70, 10);
  ctx.fillStyle = player.boostTimer > 0 ? '#22d3ee' : '#ff7a1a';
  ctx.fillRect(150, VIEW_H - 66, 70 * ratio, 10);
  text(ctx, player.boostTimer > 0 ? 'BOOST!' : 'NITRO', 185, VIEW_H - 38, 12, player.boostTimer > 0 ? '#22d3ee' : '#9fb3c8');

  // Bottom-right: hints.
  text(ctx, 'R — ulangi    M — suara    P — jeda', VIEW_W - 20, VIEW_H - 22, 13, 'rgba(255,255,255,0.75)', 'right');

  // Position toast.
  if (game.toast && game.time < game.toast.until) {
    const a = clamp((game.toast.until - game.time) / 0.4, 0, 1);
    ctx.globalAlpha = a;
    text(ctx, game.toast.text, VIEW_W / 2, 210, 44, '#ffd166');
    ctx.globalAlpha = 1;
  }

  // Countdown.
  if (game.state === 'countdown') {
    const n = Math.ceil(game.countdown);
    const label = n > 0 ? String(n) : 'GO!';
    const scale = 1 + (game.countdown % 1) * 0.25;
    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H / 2 - 40);
    ctx.scale(scale, scale);
    text(ctx, label, 0, 0, 110, n > 0 ? '#fff' : '#a3e635');
    ctx.restore();
    text(ctx, 'Siap-siap… gas saat GO!', VIEW_W / 2, VIEW_H / 2 + 60, 20, '#fff');
  }
}

// ---- Screens -----------------------------------------------------------------

export function drawTitle(ctx, game) {
  ctx.fillStyle = 'rgba(8,8,20,0.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const grad = ctx.createLinearGradient(0, 90, 0, 240);
  grad.addColorStop(0, '#ffd166');
  grad.addColorStop(0.55, '#ff7a1a');
  grad.addColorStop(1, '#ef476f');
  ctx.save();
  ctx.font = `900 84px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText('SENJA SPEEDWAY', VIEW_W / 2, 128);
  ctx.fillStyle = grad;
  ctx.fillText('SENJA SPEEDWAY', VIEW_W / 2, 128);
  ctx.restore();
  text(ctx, 'Balapan 3 lap di Sirkuit Senja — kalahkan Raka, Sinta & Bimo', VIEW_W / 2, 182, 22, '#fff');
  text(ctx, 'Boost biru • Oli hitam licin • Cone oranye • Jangan keluar trek!', VIEW_W / 2, 212, 17, '#ffd166');

  const blink = 0.55 + 0.45 * Math.sin(game.time * 4);
  ctx.globalAlpha = blink;
  pill(ctx, VIEW_W / 2 - 250, 250, 500, 64, '#ff7a1a', '#fff');
  text(ctx, 'TEKAN ENTER / KLIK UNTUK MULAI', VIEW_W / 2, 282, 24, '#fff');
  ctx.globalAlpha = 1;

  pill(ctx, VIEW_W / 2 - 330, 330, 660, 128, 'rgba(10,12,18,0.72)', 'rgba(255,255,255,0.25)');
  text(ctx, '↑ / W — gas        ↓ / S — rem        ← → / A D — belok', VIEW_W / 2, 358, 18, '#fff');
  text(ctx, 'Drift otomatis di tikungan tajam • Tabrak dinding = pelan • Rumput = pelan', VIEW_W / 2, 392, 16, '#cbd5e1');
  text(ctx, 'R — ulangi balapan        M — suara on/off', VIEW_W / 2, 424, 16, '#cbd5e1');
  text(ctx, '4 pembalap • 3 lap • Siapa tercepat di Senja?', VIEW_W / 2, 505, 18, '#ffd166');
}

export function drawResults(ctx, game) {
  ctx.fillStyle = 'rgba(8,8,20,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const order = game.order;
  const player = game.player;
  const pos = order.indexOf(player) + 1;
  const title = pos === 1 ? 'JUARA! KAMU MENANG!' : `FINIS — POSISI ${pos}/4`;
  text(ctx, title, VIEW_W / 2, 96, 46, pos === 1 ? '#ffd166' : '#fff');
  text(ctx, `Waktu total ${formatTime(player.finishTime ?? game.raceTime)}   •   Lap terbaik ${formatTime(player.bestLap)}`, VIEW_W / 2, 148, 20, '#fff');

  pill(ctx, VIEW_W / 2 - 300, 182, 600, 300, 'rgba(10,12,18,0.85)', 'rgba(255,255,255,0.3)');
  text(ctx, 'HASIL BALAPAN', VIEW_W / 2, 212, 18, '#ffd166');
  order.forEach((car, i) => {
    const y = 254 + i * 52;
    const total = car.finishTime ?? game.raceTime;
    let gap = '';
    if (i > 0) {
      gap = car.finished
        ? `+${formatTime(Math.max(0, total - (order[0].finishTime ?? game.raceTime)))}`
        : 'masih di trek';
    }
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(VIEW_W / 2 - 268, y, 11, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, `${i + 1}`, VIEW_W / 2 - 268, y, 13, '#111');
    text(ctx, car.name, VIEW_W / 2 - 240, y, 20, car.isPlayer ? '#fff' : '#e2e8f0', 'left');
    text(ctx, formatTime(total), VIEW_W / 2 + 120, y, 20, '#fff', 'right');
    text(ctx, gap, VIEW_W / 2 + 210, y, 15, '#9fb3c8', 'right');
    text(ctx, `best ${formatTime(car.bestLap)}`, VIEW_W / 2 - 60, y + 22, 12, '#9fb3c8', 'left');
  });
  const blink = 0.55 + 0.45 * Math.sin(game.time * 4);
  ctx.globalAlpha = blink;
  text(ctx, 'TEKAN R / KLIK — BALAPAN LAGI', VIEW_W / 2, 528, 24, '#fff');
  ctx.globalAlpha = 1;
}

export function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(8,8,20,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  text(ctx, 'JEDA — TEKAN P UNTUK LANJUT', VIEW_W / 2, VIEW_H / 2, 34, '#fff');
}
