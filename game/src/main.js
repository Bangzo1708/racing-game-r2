// main.js — bootstrap for Senja Speedway. Reads ?shot= and ?seed= from the
// URL, wires input to the game, and runs a fixed-timestep loop so the race
// plays the same at any refresh rate. Also exposes a small debug handle
// (window.__senja) the playtest driver reads — it changes nothing in-game.
import { Game, DT } from './game.js';
import { Input } from './input.js';
import { VIEW_W, VIEW_H } from './render.js';
import { sampleAt } from './track.js';

const params = new URLSearchParams(location.search);
const seedRaw = Number.parseInt(params.get('seed') || '1', 10);
const seed = Number.isFinite(seedRaw) && seedRaw > 0 ? seedRaw : 1;
const shot = params.get('shot');

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const game = new Game(canvas, { seed, shot });
const input = new Input(canvas, () => game.sound.unlock());
game.input = input;

window.__senja = {
  game,
  state: () => game.state,
  player: () => {
    const p = game.player;
    return {
      x: p.x, y: p.y, angle: p.angle, speed: p.speed,
      lap: p.lap, progress: p.progress, seg: p.seg,
      finished: p.finished, offTrack: p.offTrack,
    };
  },
  order: () => game.order.map((c) => ({ name: c.name, progress: c.progress, lap: c.lap, finished: c.finished })),
  raceTime: () => game.raceTime,
  // A point up the track from the player, for the playtest driver.
  trackPoint: (ahead) => {
    const s = sampleAt(game.player.seg + ahead);
    return { x: s.x, y: s.y, angle: s.angle };
  },
};

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

let last = performance.now();
let acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let elapsed = (now - last) / 1000;
  last = now;
  if (elapsed > 0.25) elapsed = 0.25; // tab was hidden; don't spiral
  acc += elapsed;
  let steps = 0;
  while (acc >= DT && steps < 5) {
    game.update(DT);
    input.endFrame();
    acc -= DT;
    steps++;
  }
  if (steps === 5) acc = 0;
  game.draw();
}
requestAnimationFrame(frame);
