function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export const AI_ROSTER = [
  { name: 'V. Rossi', color: 0x0ea5e9, accent: 0x0f172a, number: '12', skill: 0.98 },
  { name: 'K. Tanaka', color: 0xf59e0b, accent: 0x111827, number: '27', skill: 0.95 },
  { name: 'L. Moreau', color: 0x10b981, accent: 0x064e3b, number: '04', skill: 0.92 },
  { name: 'M. Weber', color: 0xa855f7, accent: 0x1e1b4b, number: '88', skill: 0.90 },
  { name: 'A. Silva', color: 0xf4f4f5, accent: 0xdc2626, number: '19', skill: 0.87 }
];

export class AIController {
  constructor(car, track, { skill = 0.94, preferredLane = 0 } = {}) {
    this.car = car;
    this.track = track;
    this.baseSkill = skill;
    this.preferredLane = preferredLane;
    this.targetLateral = preferredLane;
  }

  getInput(allCars, playerCar, difficultyScale = 1.0) {
    const car = this.car;
    const L = this.track.totalLength;

    // If finished, coast smoothly
    if (car.finished) {
      return { throttle: 0.15, brake: car.speed > 18 ? 0.5 : 0, steer: 0 };
    }

    // Dynamic overtaking: check closest car directly ahead
    let laneOffset = this.preferredLane;
    let closestAhead = 999;
    let blockerLat = 0;
    for (const other of allCars) {
      if (other === car) continue;
      let ds = other.s - car.s;
      if (ds < -L * 0.5) ds += L;
      if (ds > L * 0.5) ds -= L;
      if (ds > 2.5 && ds < 22 && Math.abs(other.lateral - car.lateral) < 2.9) {
        if (ds < closestAhead) {
          closestAhead = ds;
          blockerLat = other.lateral;
        }
      }
    }
    if (closestAhead < 22) {
      // Shift to the wider open side
      laneOffset = blockerLat >= 0 ? clamp(blockerLat - 3.6, -5.8, 5.8) : clamp(blockerLat + 3.6, -5.8, 5.8);
    }

    // Smooth target lateral shift
    this.targetLateral += (laneOffset - this.targetLateral) * 0.08;

    // Lookahead target point on track
    const lookDist = clamp(14 + Math.abs(car.speed) * 0.52, 14, 42);
    const targetSample = this.track.getSampleAtS(car.s + lookDist);
    const tx = targetSample.pos.x + targetSample.right.x * this.targetLateral;
    const tz = targetSample.pos.z + targetSample.right.z * this.targetLateral;

    const desiredHeading = Math.atan2(-(tx - car.x), -(tz - car.z));
    const angleErr = wrapAngle(desiredHeading - car.heading);
    // Positive angleErr means target is to LEFT -> steer must be negative
    const steer = clamp(-angleErr * 2.15, -1, 1);

    // Lookahead curvature speed planner (25m, 55m, 95m, 140m)
    let maxCurv = 0.0005;
    for (const d of [22, 50, 88, 130]) {
      const s = this.track.getSampleAtS(car.s + d);
      const c = Math.abs(s.curvature);
      if (c > maxCurv) maxCurv = c;
    }

    // Very mild fair rubber-banding (±5%) so races stay tense and winnable
    let paceAdjust = 1.0;
    if (playerCar && !playerCar.finished) {
      const gap = car.totalProgress - playerCar.totalProgress;
      if (gap > 160) paceAdjust = 0.95;
      else if (gap < -160) paceAdjust = 1.04;
    }

    const effSkill = clamp(this.baseSkill * difficultyScale * paceAdjust, 0.78, 1.02);
    const cornerGrip = 11.4 * effSkill;
    let targetSpeed = Math.sqrt(cornerGrip / maxCurv);
    targetSpeed = clamp(targetSpeed, 22, 71.5 * effSkill);

    // Slow slightly if way off-line
    if (Math.abs(car.lateral) > 7.5) targetSpeed *= 0.85;

    let throttle = 0;
    let brake = 0;
    if (car.speed < targetSpeed - 1.5) {
      throttle = clamp((targetSpeed - car.speed) * 0.14, 0.45, 1.0);
    } else if (car.speed > targetSpeed + 4.5) {
      brake = clamp((car.speed - targetSpeed) * 0.10, 0.2, 0.92);
    } else {
      throttle = 0.52;
    }

    // Hard recovery if facing backwards
    if (car.wrongWay) {
      throttle = 0.6;
      brake = 0;
    }

    return { throttle, brake, steer };
  }
}
