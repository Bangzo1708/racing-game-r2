// particles.js — dust, smoke and sparks. Visual only, but still driven
// by the seeded PRNG so screenshot renders are deterministic.
import { makeRng } from './random.js';

export class Particles {
  constructor(seed) {
    this.rng = makeRng(seed * 7919 + 13);
    this.list = [];
  }

  spawn(x, y, opts) {
    const n = opts.count || 1;
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const sp = this.rng.range(opts.speedMin || 10, opts.speedMax || 90);
      this.list.push({
        x, y,
        vx: Math.cos(a) * sp + (opts.vx || 0),
        vy: Math.sin(a) * sp + (opts.vy || 0),
        life: 0,
        maxLife: this.rng.range(opts.lifeMin || 0.3, opts.lifeMax || 0.8),
        size: this.rng.range(opts.sizeMin || 2, opts.sizeMax || 6),
        color: opts.color,
        grow: opts.grow || 0,
        drag: opts.drag ?? 2.2,
      });
    }
    if (this.list.length > 900) this.list.splice(0, this.list.length - 900);
  }

  dust(x, y, vx, vy) {
    this.spawn(x, y, {
      count: 2, vx, vy, speedMin: 5, speedMax: 40,
      lifeMin: 0.4, lifeMax: 0.9, sizeMin: 3, sizeMax: 8,
      color: '200,180,140', grow: 14,
    });
  }

  smoke(x, y) {
    this.spawn(x, y, {
      count: 3, speedMin: 8, speedMax: 46,
      lifeMin: 0.5, lifeMax: 1.1, sizeMin: 5, sizeMax: 10,
      color: '120,120,125', grow: 22,
    });
  }

  sparks(x, y, vx, vy) {
    this.spawn(x, y, {
      count: 10, vx, vy, speedMin: 60, speedMax: 260,
      lifeMin: 0.15, lifeMax: 0.5, sizeMin: 1.5, sizeMax: 3.5,
      color: '255,200,60', grow: -2, drag: 1.2,
    });
  }

  confetti(x, y) {
    const colors = ['255,80,80', '255,200,60', '80,200,255', '140,255,120', '255,120,220'];
    for (let i = 0; i < 26; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const sp = this.rng.range(60, 320);
      this.list.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
        life: 0, maxLife: this.rng.range(0.9, 1.8),
        size: this.rng.range(3, 6),
        color: colors[i % colors.length], grow: 0, drag: 1.6,
      });
    }
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life += dt;
      if (p.life >= p.maxLife) { this.list.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d;
      p.vy *= d;
      p.size += p.grow * dt;
    }
  }

  draw(ctx, camX, camY) {
    for (const p of this.list) {
      const alpha = 1 - p.life / p.maxLife;
      ctx.fillStyle = `rgba(${p.color},${(alpha * 0.75).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x - camX, p.y - camY, Math.max(0.5, p.size), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
