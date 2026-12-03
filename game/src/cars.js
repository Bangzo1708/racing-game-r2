// cars.js — car physics and the AI field. One shared step function drives
// every car: velocity is a 2D vector, grip eats lateral slide (less of it
// while drifting or sliding on oil), walls and grass slow the car, boost
// pads launch it. The AI steers toward a point up the racing line and
// brakes for curvature ahead, with a little rubber-banding so the field
// stays close for a whole race.
import { TRACK, sampleAt, nearestSample, lateralOffset, BOOST_PADS, OIL_SLICKS, CONES } from './track.js';
import { clamp, angleDiff, makeRng } from './random.js';

export const CAR = {
  maxSpeed: 355,
  boostSpeed: 495,
  accel: 310,
  brake: 560,
  reverseMax: 150,
  radius: 21,
};

const AI_SKILLS = [
  { name: 'RAKA', color: '#22d3ee', dark: '#0e7490', top: 0.955, accel: 0.97, lateral: -26 },
  { name: 'SINTA', color: '#f472b6', dark: '#be185d', top: 1.0, accel: 1.0, lateral: 24 },
  { name: 'BIMO', color: '#a3e635', dark: '#4d7c0f', top: 1.045, accel: 1.03, lateral: 0 },
];

export function makeRacers(seed, sampleCount) {
  const rng = makeRng(seed * 31 + 7);
  const grid = [-3, -6, -9, -12]; // samples behind the line, front to back
  const racers = [];
  // AI cars take the front grid slots, the player starts last and fights up.
  AI_SKILLS.forEach((skill, i) => {
    racers.push(makeCar({
      name: skill.name, color: skill.color, dark: skill.dark,
      isPlayer: false, slot: grid[i], skill, rng,
    }, sampleCount));
  });
  racers.push(makeCar({
    name: 'KAMU', color: '#fb923c', dark: '#c2410c',
    isPlayer: true, slot: grid[3], skill: null, rng,
  }, sampleCount));
  return racers;
}

function makeCar(opts, sampleCount) {
  const idx = ((sampleCount + opts.slot) % sampleCount + sampleCount) % sampleCount;
  const s = sampleAt(idx);
  const lateral = opts.isPlayer ? 0 : opts.skill.lateral;
  const nx = -Math.sin(s.angle);
  const ny = Math.cos(s.angle);
  return {
    name: opts.name,
    color: opts.color,
    dark: opts.dark,
    isPlayer: opts.isPlayer,
    skill: opts.skill,
    rng: makeRng(opts.rng.int(1, 1e9)),
    x: s.x + nx * lateral,
    y: s.y + ny * lateral,
    angle: s.angle,
    vx: 0, vy: 0,
    speed: 0,
    seg: idx,
    progress: opts.slot,
    lap: 1,
    finished: false,
    finishTime: null,
    lapStart: 0,
    bestLap: null,
    lastLap: null,
    lapTimes: [],
    slipTimer: 0,
    boostTimer: 0,
    boostCooldown: 0,
    oilCooldown: 0,
    offTrack: false,
    drifting: false,
    wallCooldown: 0,
    steerVisual: 0,
    lateralPhase: opts.rng.next() * Math.PI * 2,
    slipSpin: 0,
    stuckTimer: 0,
    recoverTimer: 0,
    wrongWay: 0,
  };
}

// One physics step shared by player and AI.
function stepCar(car, input, dt, world) {
  const maxSpeed = car.boostTimer > 0 ? CAR.boostSpeed : CAR.maxSpeed * (car.skill ? car.skill.top : 1);
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  let vF = car.vx * fx + car.vy * fy;
  let vL = car.vx * -fy + car.vy * fx;

  // Longitudinal.
  const accel = CAR.accel * (car.skill ? car.skill.accel : 1) * (car.boostTimer > 0 ? 1.9 : 1);
  car.braking = input.brake > 0;
  if (input.throttle > 0 && vF < maxSpeed) vF += accel * input.throttle * dt;
  if (input.brake > 0) {
    if (vF > 30) vF -= CAR.brake * dt;
    else vF = Math.max(vF - CAR.accel * 0.7 * dt, -CAR.reverseMax);
  }
  if (input.throttle <= 0 && input.brake <= 0) {
    vF -= Math.sign(vF) * Math.min(Math.abs(vF), 26 * dt);
  }
  // Drag and grass.
  vF *= Math.max(0, 1 - 0.22 * dt);
  if (car.offTrack) {
    vF *= Math.max(0, 1 - 0.85 * dt);
    if (vF > CAR.maxSpeed * 0.55) vF = CAR.maxSpeed * 0.55;
  }

  // Steering: needs motion, bites less at top speed, slides when drifting.
  const speedRatio = clamp(Math.abs(vF) / CAR.maxSpeed, 0, 1);
  const steerAuthority = clamp(Math.abs(vF) / 110, 0, 1) * (1 - 0.42 * speedRatio);
  const drifting = Math.abs(input.steer) > 0.65 && Math.abs(vF) > 210 && car.slipTimer <= 0;
  car.drifting = drifting;
  const turnRate = input.steer * 3.1 * steerAuthority * (vF >= 0 ? 1 : -1);
  car.angle += turnRate * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, 10 * dt);
  if (car.slipTimer > 0) {
    car.angle += car.slipSpin * dt;
  }

  // Lateral grip: strong normally, weak while drifting or oiled.
  let grip = 7.5;
  if (drifting) grip = 2.1;
  if (car.slipTimer > 0) grip = 1.1;
  if (car.offTrack) grip = 5.0;
  vL *= Math.exp(-grip * dt);

  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  car.vx = nfx * vF + -nfy * vL;
  car.vy = nfy * vF + nfx * vL;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = vF;

  // Timers.
  car.slipTimer = Math.max(0, car.slipTimer - dt);
  car.boostTimer = Math.max(0, car.boostTimer - dt);
  car.boostCooldown = Math.max(0, car.boostCooldown - dt);
  car.oilCooldown = Math.max(0, car.oilCooldown - dt);
  car.wallCooldown = Math.max(0, car.wallCooldown - dt);

  // Track contact: nearest sample, off-track drag, wall clamp.
  const near = nearestSample(car.x, car.y, car.seg);
  const lat = lateralOffset(car.x, car.y, near.sample);
  car.offTrack = Math.abs(lat) > TRACK.halfWidth + 4;
  const limit = TRACK.halfWidth + 24;
  if (Math.abs(lat) > limit) {
    const s = near.sample;
    const nx = -Math.sin(s.angle);
    const ny = Math.cos(s.angle);
    const sign = lat > 0 ? 1 : -1;
    car.x = s.x + nx * limit * sign;
    car.y = s.y + ny * limit * sign;
    // Kill the outward velocity, keep the along-track part.
    const outward = car.vx * nx * sign + car.vy * ny * sign;
    if (outward > 0) {
      car.vx -= nx * sign * outward * 1.4;
      car.vy -= ny * sign * outward * 1.4;
    }
    car.vx *= 0.86;
    car.vy *= 0.86;
    if (car.wallCooldown <= 0 && Math.abs(car.speed) > 90) {
      car.wallCooldown = 0.45;
      world.onWallHit(car);
    }
  }

  // Progress along the loop, with wraparound handled.
  let d = near.index - car.seg;
  const total = world.sampleCount;
  if (d > total / 2) d -= total;
  if (d < -total / 2) d += total;
  car.seg = near.index;
  car.progress += d;
  car.lap = clamp(Math.floor(car.progress / total) + 1, 1, TRACK.laps);
  if (!car.finished && car.progress >= TRACK.laps * total) {
    car.finished = true;
    car.finishTime = world.raceTime;
  }

  // Hazards and pickups.
  for (const pad of BOOST_PADS) {
    if (car.boostCooldown <= 0 && Math.hypot(car.x - pad.x, car.y - pad.y) < 52) {
      car.boostTimer = 0.9;
      car.boostCooldown = 1.6;
      world.onBoost(car);
    }
  }
  for (const slick of OIL_SLICKS) {
    if (car.oilCooldown <= 0 && car.slipTimer <= 0 && Math.hypot(car.x - slick.x, car.y - slick.y) < 36) {
      car.slipTimer = 0.9;
      car.slipSpin = (car.rng.next() < 0.5 ? -1 : 1) * car.rng.range(1.4, 2.4);
      car.oilCooldown = 2.5;
      world.onOil(car);
    }
  }
  for (const cone of CONES) {
    if (!cone.hit && Math.hypot(car.x - cone.x, car.y - cone.y) < 26) {
      cone.hit = true;
      cone.vx = car.vx * 0.7 + (car.rng.next() - 0.5) * 120;
      cone.vy = car.vy * 0.7 + (car.rng.next() - 0.5) * 120;
      cone.spin = car.rng.range(-9, 9);
      cone.life = 1.4;
      car.vx *= 0.92;
      car.vy *= 0.92;
      world.onCone(car, cone);
    }
  }

  // Dust while drifting or on the grass.
  if ((car.drifting || car.offTrack) && Math.abs(car.speed) > 120 && world.particles) {
    const bx = car.x - Math.cos(car.angle) * 16;
    const by = car.y - Math.sin(car.angle) * 16;
    world.particles.dust(bx, by, -car.vx * 0.12, -car.vy * 0.12);
  }
  if (car.boostTimer > 0 && world.particles) {
    const bx = car.x - Math.cos(car.angle) * 20;
    const by = car.y - Math.sin(car.angle) * 20;
    world.particles.sparks(bx, by, -car.vx * 0.25, -car.vy * 0.25);
  }
}

// AI: chase a point up the racing line, brake for the corners ahead.
// Exported as autopilotInput so the deterministic screenshot simulation
// can drive the player car with the same brain.
export function aiInput(car, player, world, dt) {
  // Stuck watch: barely moving while trying to race means the car is
  // pinned against a wall (low speed also kills steering authority, so
  // it cannot drive out forwards). Back out toward the road behind it.
  if (Math.abs(car.speed) < 50) car.stuckTimer += dt;
  else car.stuckTimer = 0;
  if (car.stuckTimer > 0.7) {
    car.recoverTimer = 0.9;
    car.stuckTimer = 0;
  }
  if (car.recoverTimer > 0) {
    car.recoverTimer -= dt;
    const behind = sampleAt(car.seg - 8);
    // Nose heading that backs the car toward the point behind it; the
    // steer sign flips because the car is moving backwards.
    const desired = Math.atan2(behind.y - car.y, behind.x - car.x) + Math.PI;
    const steer = -clamp(angleDiff(car.angle, desired) * 2.0, -1, 1);
    return { steer, throttle: 0, brake: 1 };
  }

  const total = world.sampleCount;
  const look = 4 + Math.floor(Math.abs(car.speed) * 0.04);
  const targetIdx = car.seg + look;
  const s = sampleAt(targetIdx);
  // Lateral offset wanders slowly so the three AI cars take different lines.
  const wander = Math.sin(car.progress * 0.011 + car.lateralPhase) * 34;
  const lat = (car.skill ? car.skill.lateral : 0) + wander;
  const nx = -Math.sin(s.angle);
  const ny = Math.cos(s.angle);
  const tx = s.x + nx * lat;
  const ty = s.y + ny * lat;
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const steer = clamp(angleDiff(car.angle, desired) * 2.6, -1, 1);

  // Target speed from the sharpest bend in the next stretch.
  let maxCurve = 0;
  for (let k = 2; k <= 18; k++) {
    maxCurve = Math.max(maxCurve, sampleAt(car.seg + k).curve || 0);
  }
  let targetSpeed = CAR.maxSpeed * (car.skill ? car.skill.top : 1);
  targetSpeed *= 1 - clamp(maxCurve * 2.6, 0, 0.65);
  // Rubber band: keep the field close to the player.
  const gap = player.progress - car.progress;
  if (gap > 160) targetSpeed *= 1.07;
  else if (gap < -160) targetSpeed *= 0.94;
  if (car.finished) targetSpeed = Math.min(targetSpeed, 120);

  const throttle = car.speed < targetSpeed ? 1 : 0;
  const brake = car.speed > targetSpeed * 1.12 ? 1 : 0;
  void dt;
  return { steer, throttle, brake };
}

export function stepRacers(racers, playerInput, world, dt) {
  const player = racers.find((r) => r.isPlayer);
  for (const car of racers) {
    if (car.finished && !car.isPlayer) {
      // Finished AI cars cruise gently to the line's end.
      stepCar(car, { steer: 0, throttle: 0.25, brake: 0 }, dt, world);
      continue;
    }
    const input = car.isPlayer ? playerInput : aiInput(car, player, world, dt);
    stepCar(car, input, dt, world);
  }
  // Simple circle-vs-circle push-apart between cars.
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = CAR.radius * 2 - 4;
      if (dist > 0.01 && dist < min) {
        const push = (min - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
        if (rel < 0) {
          a.vx += ux * rel * 0.5; a.vy += uy * rel * 0.5;
          b.vx -= ux * rel * 0.5; b.vy -= uy * rel * 0.5;
        }
      }
    }
  }
}

// Race order right now, best progress first.
export function raceOrder(racers) {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

export function resetCones() {
  for (const c of CONES) {
    c.hit = false;
    c.vx = 0; c.vy = 0; c.spin = 0; c.life = 0;
    c.ox = c.x; c.oy = c.y;
  }
}
