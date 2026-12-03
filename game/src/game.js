// game.js — the race itself: states (title, countdown, racing, finished),
// lap timing, positions, camera, and the deterministic shot simulations
// (?shot=start|play|end) that render the screenshots from the game code.
import { TRACK, sampleAt, sampleCount, CONES } from './track.js';
import { makeRacers, stepRacers, raceOrder, resetCones, aiInput } from './cars.js';
import { Particles } from './particles.js';
import { SoundEngine } from './audio.js';
import { buildStaticLayer, drawWorld, drawHUD, drawTitle, drawResults, drawPaused, VIEW_W, VIEW_H } from './render.js';
import { clamp } from './random.js';

export const DT = 1 / 60;

export class Game {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.seed = opts.seed || 1;
    this.shot = opts.shot || null;
    this.state = 'title';
    this.paused = false;
    this.frozen = false; // shot mode: render one fixed moment, never advance
    this.time = 0;
    this.raceTime = 0;
    this.countdown = 0;
    this.lastCount = 4;
    this.layer = buildStaticLayer();
    this.particles = new Particles(this.seed);
    this.sound = new SoundEngine();
    this.input = null; // wired by main.js
    this.muted = false;
    this.toast = null;
    this.wrongWay = false;
    this.progressMark = 0;
    this.progressMarkTime = 0;
    this.lastPos = 4;
    this.cam = { x: 0, y: 0 };
    this.camInit = false;

    // The world object cars.js steps against.
    this.world = {
      sampleCount: sampleCount(),
      raceTime: 0,
      particles: this.particles,
      onWallHit: (car) => {
        this.particles.sparks(car.x, car.y, -car.vx * 0.2, -car.vy * 0.2);
        if (car.isPlayer) this.sound.bump();
      },
      onBoost: (car) => {
        if (car.isPlayer) this.sound.boost();
      },
      onOil: (car) => {
        this.particles.smoke(car.x, car.y);
        if (car.isPlayer) this.sound.bump();
      },
      onCone: (car, cone) => {
        this.particles.dust(cone.x, cone.y, cone.vx * 0.3, cone.vy * 0.3);
        if (car.isPlayer) this.sound.bump();
      },
    };

    this.setupRace();
    if (this.shot === 'start') this.setupShotStart();
    else if (this.shot === 'play') this.setupShotPlay();
    else if (this.shot === 'end') this.setupShotEnd();
  }

  get player() {
    return this.racers.find((r) => r.isPlayer);
  }

  get order() {
    return raceOrder(this.racers);
  }

  setupRace() {
    this.racers = makeRacers(this.seed, sampleCount());
    for (const car of this.racers) {
      car._prevLap = 1;
      car.lapStart = 0;
    }
    resetCones();
    this.particles = new Particles(this.seed);
    this.world.particles = this.particles;
    this.raceTime = 0;
    this.world.raceTime = 0;
    this.countdown = 0;
    this.lastCount = 4;
    this.toast = null;
    this.wrongWay = false;
    this.lastPos = 4;
    this.progressMark = this.player.progress;
    this.progressMarkTime = 0;
    this.camInit = false;
    this.updateCamera(1);
  }

  startRace() {
    this.setupRace();
    this.state = 'countdown';
    this.countdown = 3.0;
    this.lastCount = 4;
  }

  finishRace() {
    this.settleResults();
    this.state = 'finished';
    // The clock behind the results shows the player's own finish time.
    this.raceTime = this.player.finishTime ?? this.raceTime;
    this.world.raceTime = this.raceTime;
    this.sound.setEngine(0, false);
    this.sound.fanfare();
    const p = this.player;
    this.particles.confetti(p.x, p.y - 20);
    this.particles.confetti(p.x, p.y + 10);
  }

  // Let the AI field race to the line headlessly so the results table shows
  // every car's real time instead of a shared guess. Synchronous and fast:
  // at most a minute of simulated racing, no rendering.
  settleResults() {
    let guard = 0;
    while (this.racers.some((c) => !c.finished) && guard < 60 * 60) {
      guard++;
      this.raceTime += DT;
      this.world.raceTime = this.raceTime;
      stepRacers(this.racers, { steer: 0, throttle: 0, brake: 0 }, this.world, DT);
      for (const car of this.racers) {
        if (car.lap > car._prevLap) {
          this.noteLap(car);
          car._prevLap = car.lap;
        }
      }
      this.particles.update(DT);
    }
  }

  updateCamera(snap = 0) {
    const p = this.player;
    const tx = p.x + p.vx * 0.32 - VIEW_W / 2;
    const ty = p.y + p.vy * 0.32 - VIEW_H / 2;
    if (!this.camInit || snap === 1) {
      this.cam.x = tx;
      this.cam.y = ty;
      this.camInit = true;
    } else {
      this.cam.x += (tx - this.cam.x) * Math.min(1, 5 * DT);
      this.cam.y += (ty - this.cam.y) * Math.min(1, 5 * DT);
    }
    const L = this.layer;
    this.cam.x = clamp(this.cam.x, L.ox, L.ox + L.w - VIEW_W);
    this.cam.y = clamp(this.cam.y, L.oy, L.oy + L.h - VIEW_H);
  }

  showToast(text, seconds = 1.6) {
    this.toast = { text, until: this.time + seconds };
  }

  noteLap(car) {
    const lapTime = this.raceTime - car.lapStart;
    car.lastLap = lapTime;
    car.lapTimes.push(lapTime);
    if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
    car.lapStart = this.raceTime;
    if (car.isPlayer) {
      if (car.lap < TRACK.laps) this.showToast(`LAP ${car.lap}/${TRACK.laps}`);
      else this.showToast('FINAL LAP!');
    }
  }

  update(dt) {
    this.time += dt;
    if (this.frozen) return;
    if (this.paused) {
      // The only way out of pause is P (or a click); input is read here
      // because the early return below would otherwise swallow it.
      if (this.input.wasPressed('KeyP') || this.input.clicked) this.paused = false;
      return;
    }
    const input = this.input;

    if (this.state === 'title') {
      this.updateCamera();
      if (input.wasPressed('Enter') || input.wasPressed('Space') || input.clicked) {
        this.startRace();
      }
      return;
    }

    if (this.state === 'finished') {
      this.particles.update(dt);
      if (input.wasPressed('KeyR') || input.wasPressed('Enter') || input.clicked) {
        this.startRace();
      }
      return;
    }

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount && n >= 0) {
        this.lastCount = n;
        this.sound.countdownTick(n === 0);
      }
      if (this.countdown <= -0.55) {
        this.state = 'racing';
      }
      if (input.wasPressed('KeyR')) this.startRace();
      this.updateCamera();
      return;
    }

    // racing
    if (input.wasPressed('KeyP')) { this.paused = true; return; }
    if (input.wasPressed('KeyR')) { this.startRace(); return; }
    if (input.wasPressed('KeyM')) {
      this.muted = !this.muted;
      this.sound.setMuted(this.muted);
    }

    this.raceTime += dt;
    this.world.raceTime = this.raceTime;

    const playerInput = {
      steer: input.steer,
      throttle: input.throttle,
      brake: input.brake,
    };
    stepRacers(this.racers, playerInput, this.world, dt);

    // Lap timing for every car.
    for (const car of this.racers) {
      if (car.lap > car._prevLap) {
        this.noteLap(car);
        car._prevLap = car.lap;
      }
    }

    // Position toast.
    const pos = this.order.indexOf(this.player) + 1;
    if (pos < this.lastPos) this.showToast(`P${pos}!`);
    this.lastPos = pos;

    // Wrong-way watch: progress must grow.
    if (this.raceTime - this.progressMarkTime > 1) {
      this.wrongWay = this.player.progress < this.progressMark - 6;
      this.progressMark = this.player.progress;
      this.progressMarkTime = this.raceTime;
    } else {
      this.wrongWay = false;
    }

    // Cones that were knocked fly and fade.
    for (const cone of CONES) {
      if (cone.hit && cone.life > 0) {
        cone.life -= dt;
        cone.x += cone.vx * dt;
        cone.y += cone.vy * dt;
        cone.vx *= Math.max(0, 1 - 2 * dt);
        cone.vy *= Math.max(0, 1 - 2 * dt);
      }
    }

    this.particles.update(dt);
    this.sound.setEngine(clamp(Math.abs(this.player.speed) / 355, 0, 1), true);
    this.updateCamera();

    if (this.player.finished) this.finishRace();
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    drawWorld(ctx, this, this.layer);
    drawHUD(ctx, this);
    if (this.state === 'title') drawTitle(ctx, this);
    else if (this.state === 'finished') drawResults(ctx, this);
    else if (this.paused) drawPaused(ctx);
  }

  // ---- Deterministic shot simulations -------------------------------------

  setupShotStart() {
    // Title screen with the field on the grid, HUD visible, camera low so
    // the start straight, the four cars and the checkered line sit in the
    // clear band under the title block.
    this.state = 'title';
    const s0 = sampleAt(0);
    const L = this.layer;
    this.cam.x = clamp(s0.x - VIEW_W / 2, L.ox, L.ox + L.w - VIEW_W);
    this.cam.y = clamp(s0.y - 640, L.oy, L.oy + L.h - VIEW_H);
    this.camInit = true;
    this.frozen = true;
  }

  simulate(ticks, autopilotPlayer) {
    // Run the race headless at fixed dt, no rendering, no sound.
    this.state = 'racing';
    this.raceTime = 0;
    this.world.raceTime = 0;
    const player = this.player;
    for (let t = 0; t < ticks; t++) {
      this.raceTime += DT;
      this.world.raceTime = this.raceTime;
      const input = autopilotPlayer
        ? aiInput(player, player, this.world, DT)
        : { steer: 0, throttle: 0, brake: 0 };
      stepRacers(this.racers, input, this.world, DT);
      for (const car of this.racers) {
        if (car.lap > car._prevLap) {
          const lapTime = this.raceTime - car.lapStart;
          car.lastLap = lapTime;
          car.lapTimes.push(lapTime);
          if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
          car.lapStart = this.raceTime;
          car._prevLap = car.lap;
        }
      }
      if (player.finished) break;
      this.particles.update(DT);
    }
    this.updateCamera(1);
  }

  setupShotPlay() {
    // Mid-race: autopilot the player for a fixed stretch, then freeze.
    const ticks = this.seed === 2 ? 60 * 26 : 60 * 15;
    this.simulate(ticks, true);
    this.state = 'racing';
    this.frozen = true;
  }

  setupShotEnd() {
    // Full race on autopilot until the player finishes, then the real
    // results (finishRace settles the AI field's times too).
    this.simulate(60 * 300, true);
    if (this.player.finished) this.finishRace();
    else this.state = 'finished';
    this.frozen = true;
  }
}
