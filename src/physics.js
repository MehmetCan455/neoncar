import { ROAD_HALF_WIDTH, CURB_WIDTH, CAR_BARRIER_LIMIT } from './track.js';

const GEAR_RATIOS = [0, 3.65, 2.38, 1.72, 1.32, 1.06, 0.88]; // 1..6
const GEAR_MAX_SPEED = [16.0, 24.0, 38.0, 53.0, 69.0, 85.0, 101.0]; // m/s (top ~363 km/h)
const MAX_FORWARD_SPEED = 100.0; // ~360 km/h
const MAX_REVERSE_SPEED = -16.0; // ~58 km/h

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class CarController {
  constructor({ id, name, track, carMesh, isPlayer = false, gridSlot = 0, onImpact = null }) {
    this.id = id;
    this.name = name;
    this.track = track;
    this.carMesh = carMesh;
    this.isPlayer = isPlayer;
    this.gridSlot = gridSlot;
    this.onImpact = onImpact;

    // Physical state (forward = -Z in local frame, rotated by heading around +Y)
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.vx = 0;
    this.vz = 0;
    this.heading = 0;
    this.yawRate = 0;
    this.speed = 0;        // signed forward speed (m/s)
    this.lateralSlip = 0;  // lateral speed (m/s)
    this.gear = 1;
    this.rpm = 1350;
    this.wheelSpin = 0;
    this.steerVisual = 0;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.surface = 'asphalt'; // 'asphalt' | 'curb' | 'gravel'
    this.isBraking = false;
    this.isDrifting = false;
    this.isDrafting = false;
    this.backfireTimer = 0;
    this.prevThrottle = 0;
    this.shiftCooldown = 0;

    // Track projection & race progress
    this.segIdx = 0;
    this.s = 0;
    this.prevS = 0;
    this.lateral = 0;
    this.lap = -1; // starts behind finish line
    this.totalProgress = 0;
    this.finished = false;
    this.finishTime = 0;
    this.wrongWay = false;
    this.maxSpeedKmh = 0;
    this.currentLapStartTime = 0;
    this.bestLapTime = null;
    this.lastLapTime = null;

    this.placeOnGrid(gridSlot);
  }

  placeOnGrid(slot) {
    const startDistBack = 9.0 + slot * 6.8;
    const lateralOffset = slot % 2 === 0 ? -3.4 : 3.4;
    const s = this.track.totalLength - startDistBack;
    const sample = this.track.getSampleAtS(s);

    this.x = sample.pos.x + sample.right.x * lateralOffset;
    this.y = sample.pos.y;
    this.z = sample.pos.z + sample.right.z * lateralOffset;
    this.heading = Math.atan2(-sample.flatTan.x, -sample.flatTan.z);
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.speed = 0;
    this.lateralSlip = 0;
    this.gear = 1;
    this.rpm = 1350;
    this.segIdx = sample.i;
    this.s = sample.s;
    this.prevS = sample.s;
    this.lateral = lateralOffset;
    this.lap = -1;
    this.totalProgress = -startDistBack;
    this.finished = false;
    this.finishTime = 0;
    this.wrongWay = false;
    this.maxSpeedKmh = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.steerVisual = 0;
    this.isBraking = false;
    this.isDrifting = false;
    this.isDrafting = false;
    this.backfireTimer = 0;
    this.prevThrottle = 0;
    this.surface = 'asphalt';
    this.currentLapStartTime = 0;
    this.bestLapTime = null;
    this.lastLapTime = null;
    this.syncMesh();
  }

  resetToTrack() {
    const sample = this.track.getSampleAtS(this.s);
    this.x = sample.pos.x;
    this.y = sample.pos.y;
    this.z = sample.pos.z;
    this.heading = Math.atan2(-sample.flatTan.x, -sample.flatTan.z);
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.lateralSlip = 0;
    this.yawRate = 0;
    this.wrongWay = false;
    this.syncMesh();
  }

  step(dt, input, raceTime, targetLaps, powerScale = 1.0, draftBonus = 0) {
    // input: { throttle: 0..1, brake: 0..1, steer: -1..1 (-1 left, +1 right) }
    const throttle = clamp(input.throttle || 0, 0, 1);
    const brake = clamp(input.brake || 0, 0, 1);
    const steer = clamp(input.steer || 0, -1, 1);
    this.isDrafting = draftBonus > 0.01;
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);

    // Exhaust crackle/flame on sudden lift-off at high speed
    if (this.prevThrottle > 0.7 && throttle < 0.15 && Math.abs(this.speed) > 28) {
      this.backfireTimer = Math.max(this.backfireTimer, 0.16);
    }
    this.prevThrottle = throttle;

    // Local basis (forward = -Z rotated by heading)
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    let vForward = this.vx * fx + this.vz * fz;
    let vLateral = this.vx * rx + this.vz * rz;

    // Project to track to get surface grip & height
    const proj = this.track.projectToTrack(this.x, this.z, this.segIdx);
    this.segIdx = proj.segIdx;
    this.lateral = proj.lateral;
    this.y = proj.height;

    const absLat = Math.abs(this.lateral);
    let grip = 1.0;
    let extraDrag = 0;
    if (absLat <= ROAD_HALF_WIDTH) {
      this.surface = 'asphalt';
      grip = 1.0;
    } else if (absLat <= ROAD_HALF_WIDTH + CURB_WIDTH) {
      this.surface = 'curb';
      grip = 0.88;
      extraDrag = 0.6;
    } else {
      // Heavy gravel penalty so cutting/running wide hurts lap time
      this.surface = 'gravel';
      grip = 0.46;
      extraDrag = 8.5;
    }

    // Engine torque / acceleration / braking / reverse (with slipstream draft bonus)
    const reversing = this.gear === 0;
    let accel = 0;
    let brakeLight = false;
    const effMaxSpeed = MAX_FORWARD_SPEED + (this.isDrafting ? 6.0 : 0);

    if (throttle > 0.02 && (!reversing || vForward >= -0.4)) {
      if (reversing && vForward >= -0.4) this.gear = 1;
      const speedNorm = clamp(Math.max(0, vForward) / effMaxSpeed, 0, 1);
      const torque = (22.0 * (1 - 0.42 * speedNorm * speedNorm) + 6.5) * powerScale * (1 + draftBonus);
      accel += throttle * torque;
    }

    if (brake > 0.02) {
      if (vForward > 1.5) {
        // Strong progressive brakes
        accel -= brake * 42.0;
        brakeLight = true;
      } else if (vForward > -0.5 && throttle < 0.05) {
        // Engage reverse smoothly when stopped and holding brake
        this.gear = 0;
        accel -= brake * 9.5;
        brakeLight = true;
      } else if (vForward <= 1.5) {
        // Continue reversing
        this.gear = 0;
        accel -= brake * 9.5;
        brakeLight = true;
      }
    }

    // If reversing and player presses gas, brake hard first
    if (vForward < -0.5 && throttle > 0.05) {
      accel = throttle * 36.0;
      brakeLight = true;
    }

    // Aerodynamic drag + realistic rolling resistance + off-track drag
    const aeroDrag = (0.00135 * (1 - draftBonus * 2.2)) * vForward * Math.abs(vForward);
    const engineBrake = throttle < 0.05 && brake < 0.05 ? 0.10 * vForward : 0;
    const rolling = 0.04 * vForward + engineBrake + Math.sign(vForward) * (0.4 + extraDrag) * (Math.abs(vForward) > 0.3 ? 1 : 0);
    vForward += (accel - aeroDrag - rolling) * dt;
    vForward = clamp(vForward, MAX_REVERSE_SPEED, effMaxSpeed);

    // Steering response: speed-sensitive lock + subtle high-speed understeer if not braking
    const absSpeed = Math.abs(vForward);
    const lowSpeedFactor = clamp(absSpeed / 4.2, 0, 1);
    const highSpeedDamp = 1 / (1 + absSpeed * 0.021);
    const overSpeedUndersteer = (this.isPlayer && absSpeed > 68 && brake < 0.15) ? 0.86 : 1.0;
    const maxSteerAngle = 0.44 * highSpeedDamp + 0.08;
    const steerTargetAngle = -steer * maxSteerAngle; // left input -> positive angle
    this.steerVisual += (steerTargetAngle - this.steerVisual) * Math.min(1, dt * 11);

    const dirSign = vForward >= -0.2 ? 1 : -1;
    const targetYaw = -steer * (2.52 * highSpeedDamp + 0.48) * lowSpeedFactor * dirSign * (0.72 + 0.28 * grip) * overSpeedUndersteer;
    this.yawRate += (targetYaw - this.yawRate) * Math.min(1, dt * (this.isPlayer ? 8.2 : 10.8));
    this.heading = wrapAngle(this.heading + this.yawRate * dt);

    // Recompute basis after yaw update for crisp lateral grip
    const nfx = -Math.sin(this.heading);
    const nfz = -Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = -Math.sin(this.heading);

    // Transfer speed with slight inertia into lateral slip (skillful braking & trail-braking drifts!)
    const prevWorldVx = vForward * fx + vLateral * rx;
    const prevWorldVz = vForward * fz + vLateral * rz;
    vForward = prevWorldVx * nfx + prevWorldVz * nfz;
    vLateral = prevWorldVx * nrx + prevWorldVz * nrz;

    // Realistic lateral tire grip (harder than before — must brake into tight corners!)
    const lateralStiffness = (this.isPlayer ? 9.8 : 11.4) * grip;
    const maxLatForce = (this.isPlayer ? 21.0 : 25.0) * grip;
    const latCorrection = clamp(-vLateral * lateralStiffness, -maxLatForce, maxLatForce);
    vLateral += latCorrection * dt;
    // Subtle natural damping so car never oscillates
    vLateral *= Math.max(0, 1 - dt * 1.4);

    // Recompose world velocity
    this.vx = vForward * nfx + vLateral * nrx;
    this.vz = vForward * nfz + vLateral * nrz;
    this.speed = vForward;
    this.lateralSlip = vLateral;
    this.isBraking = brakeLight;
    this.isDrifting = Math.abs(vLateral) > 2.8 && absSpeed > 12;

    // Integrate position
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Re-project for barrier clamping & lap detection
    const nextProj = this.track.projectToTrack(this.x, this.z, this.segIdx);
    this.segIdx = nextProj.segIdx;
    this.y = nextProj.height;

    // Guardrail collision (smooth slide, no snagging)
    if (Math.abs(nextProj.lateral) > CAR_BARRIER_LIMIT) {
      const sign = Math.sign(nextProj.lateral);
      const excess = Math.abs(nextProj.lateral) - CAR_BARRIER_LIMIT;
      this.x -= nextProj.right.x * sign * excess;
      this.z -= nextProj.right.z * sign * excess;

      // Remove outward normal velocity & scrub speed hard (discourages wall-riding)
      const vn = this.vx * nextProj.right.x * sign + this.vz * nextProj.right.z * sign;
      if (vn > 0) {
        this.vx -= nextProj.right.x * sign * vn * 1.28;
        this.vz -= nextProj.right.z * sign * vn * 1.28;
        if (this.onImpact && vn > 1.8) {
          this.onImpact(clamp(vn / 18, 0.15, 1.0), 'wall', this);
        }
        const hitScrub = clamp(0.84 - (vn / 42) * 0.10, 0.74, 0.84);
        this.vx *= hitScrub;
        this.vz *= hitScrub;
      } else {
        this.vx *= 0.86;
        this.vz *= 0.86;
      }

      // Gently nudge heading back along track tangent
      const tanHeading = Math.atan2(-nextProj.flatTan.x, -nextProj.flatTan.z);
      const diff = wrapAngle(tanHeading - this.heading);
      if (Math.abs(diff) > 0.28) {
        this.heading = wrapAngle(this.heading + diff * Math.min(1, dt * 6.0));
      }
      nextProj.lateral = sign * CAR_BARRIER_LIMIT;
    }

    this.lateral = nextProj.lateral;
    this.prevS = this.s;
    this.s = nextProj.s;

    // Track lap crossings (immune to reversing back and forth over start line)
    const L = this.track.totalLength;
    if (this.prevS > L * 0.80 && this.s < L * 0.20) {
      // Clean forward crossing of finish line
      if (this.lap >= 0) {
        const lapDur = raceTime - this.currentLapStartTime;
        this.lastLapTime = lapDur;
        if (this.bestLapTime === null || lapDur < this.bestLapTime) {
          this.bestLapTime = lapDur;
        }
      }
      this.currentLapStartTime = raceTime;
      this.lap += 1;
      if (!this.finished && this.lap >= targetLaps) {
        this.finished = true;
        this.finishTime = raceTime;
      }
    } else if (this.prevS < L * 0.20 && this.s > L * 0.80) {
      // Reversed backward across finish line
      this.lap -= 1;
    }

    this.totalProgress = this.lap * L + this.s;

    // Wrong-way detection
    const align = nfx * nextProj.flatTan.x + nfz * nextProj.flatTan.z;
    this.wrongWay = align < -0.35 && this.speed > 4.0 && !this.finished;

    // Track top speed
    const kmh = Math.round(Math.abs(this.speed) * 3.6);
    if (kmh > this.maxSpeedKmh) this.maxSpeedKmh = kmh;

    // Automatic 6-speed gearbox & RPM curve
    if (this.gear > 0) {
      this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
      if (this.shiftCooldown <= 0) {
        if (this.gear < 6 && vForward > GEAR_MAX_SPEED[this.gear] * 0.96) {
          if (this.gear >= 2) this.backfireTimer = 0.14;
          this.gear += 1;
          this.shiftCooldown = 0.22;
        } else if (this.gear > 1 && vForward < GEAR_MAX_SPEED[this.gear - 1] * 0.72) {
          this.gear -= 1;
          this.shiftCooldown = 0.18;
        }
      }
      const gMax = GEAR_MAX_SPEED[this.gear];
      const gMin = this.gear === 1 ? 0 : GEAR_MAX_SPEED[this.gear - 1] * 0.56;
      const ratio = clamp((Math.max(0, vForward) - gMin) / (gMax - gMin), 0, 1);
      const targetRpm = 1400 + ratio * 6600 + throttle * 250;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 10);
    } else {
      const rRatio = clamp(Math.abs(vForward) / Math.abs(MAX_REVERSE_SPEED), 0, 1);
      this.rpm = 1350 + rRatio * 4800;
    }

    // Visual wheel spin (forward -Z -> negative X rotation) & body dynamics
    this.wheelSpin -= (this.speed * dt) / this.carMesh.wheelRadius;
    const targetPitch = clamp(accel * 0.0028, -0.055, 0.045);
    const targetRoll = clamp(-this.yawRate * (absSpeed / 38) * 0.058, -0.075, 0.075);
    this.bodyPitch += (targetPitch - this.bodyPitch) * Math.min(1, dt * 9);
    this.bodyRoll += (targetRoll - this.bodyRoll) * Math.min(1, dt * 9);

    this.syncMesh();
  }

  syncMesh() {
    this.carMesh.root.position.set(this.x, this.y, this.z);
    this.carMesh.root.rotation.y = this.heading;
    this.carMesh.updateVisuals({
      steerAngle: this.steerVisual,
      wheelSpin: this.wheelSpin,
      pitch: this.bodyPitch,
      roll: this.bodyRoll,
      braking: this.isBraking,
      backfire: clamp(this.backfireTimer / 0.14, 0, 1)
    });
  }

  getSpeedKmh() {
    return Math.round(Math.abs(this.speed) * 3.6);
  }
}

export function resolveCarCollisions(cars, onImpact = null) {
  const minDist = 2.45; // effective bounding radius pair for GT car width/length balance
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.52;
        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;
        if (velAlongNormal < 0) {
          const impulse = -0.68 * velAlongNormal;
          a.vx -= nx * impulse;
          a.vz -= nz * impulse;
          b.vx += nx * impulse;
          b.vz += nz * impulse;
          if (onImpact && Math.abs(velAlongNormal) > 1.6) {
            onImpact(clamp(Math.abs(velAlongNormal) / 16, 0.15, 0.9), 'car', a, b);
          }
        }
      }
    }
  }
}
