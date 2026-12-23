function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function wrapDeltaS(ds, totalLength) {
  if (ds < -totalLength * 0.5) ds += totalLength;
  if (ds > totalLength * 0.5) ds -= totalLength;
  return ds;
}

// Keep tires cleanly inside the narrower 12.8m asphalt width (ROAD_HALF_WIDTH = 6.4)
const MAX_APEX_LANE = 4.75;
const MAX_PASS_LANE = 5.2;
const OFF_LINE_LIMIT = 7.0;

export const AI_ROSTER = [
  { name: 'V. Rossi', color: 0x0ea5e9, accent: 0x0f172a, number: '12', skill: 1.05 },
  { name: 'K. Tanaka', color: 0xf59e0b, accent: 0x111827, number: '27', skill: 1.03 },
  { name: 'L. Moreau', color: 0x10b981, accent: 0x064e3b, number: '04', skill: 1.01 },
  { name: 'M. Weber', color: 0xa855f7, accent: 0x1e1b4b, number: '88', skill: 0.99 },
  { name: 'A. Silva', color: 0xf4f4f5, accent: 0xdc2626, number: '19', skill: 0.97 }
];

export class AIController {
  constructor(car, track, { skill = 1.0, preferredLane = 0 } = {}) {
    this.car = car;
    this.track = track;
    this.baseSkill = skill;
    this.preferredLane = preferredLane;
    this.targetLateral = preferredLane;
    this._overtakeSide = 0;
  }

  _isLaneClear(allCars, targetLat, minDs, maxDs) {
    const car = this.car;
    const L = this.track.totalLength;
    for (const other of allCars) {
      if (other === car) continue;
      const ds = wrapDeltaS(other.s - car.s, L);
      if (ds >= minDs && ds <= maxDs && Math.abs(other.lateral - targetLat) < 2.55) {
        return false;
      }
    }
    return true;
  }

  _computeRacingLine(aimS) {
    // Evaluate curvature at aim point, upcoming corner entry, and previous corner exit
    const aimCurv = this.track.getSampleAtS(aimS).curvature;
    const nearCurv = this.track.getSampleAtS(aimS + 14).curvature;
    const entryCurv1 = this.track.getSampleAtS(aimS + 42).curvature;
    const entryCurv2 = this.track.getSampleAtS(aimS + 68).curvature;
    const exitCurv1 = this.track.getSampleAtS(aimS - 24).curvature;
    const exitCurv2 = this.track.getSampleAtS(aimS - 40).curvature;
    const exitCurv = Math.abs(exitCurv1) >= Math.abs(exitCurv2) ? exitCurv1 : exitCurv2;

    const absAim = Math.abs(aimCurv);
    const absNear = Math.abs(nearCurv);
    const aheadCurv = Math.abs(entryCurv1) >= Math.abs(entryCurv2) ? entryCurv1 : entryCurv2;
    const absAhead = Math.abs(aheadCurv);

    // 1. Inside apex hugging when turning through or turning into a corner
    if (absAim > 0.0024 || absNear > 0.0038) {
      const domCurv = absAim >= absNear * 0.85 ? aimCurv : nearCurv;
      const apexStrength = clamp((Math.max(absAim, absNear) - 0.0022) / 0.009, 0.35, 1.0);
      // In tight S-bends, blend cleanly toward the next apex instead of over-committing
      if (absAhead > 0.006 && Math.sign(aheadCurv) !== Math.sign(domCurv) && absAim < 0.008) {
        return clamp(Math.sign(domCurv) * MAX_APEX_LANE * 0.65 * apexStrength, -MAX_APEX_LANE, MAX_APEX_LANE);
      }
      return clamp(Math.sign(domCurv) * MAX_APEX_LANE * apexStrength, -MAX_APEX_LANE, MAX_APEX_LANE);
    }

    // 2. Outside entry setup right before a heavy upcoming corner
    if (absAhead > 0.0042) {
      const setupStrength = clamp((absAhead - 0.0035) / 0.011, 0.4, 1.0);
      return clamp(-Math.sign(aheadCurv) * (MAX_APEX_LANE * 0.94) * setupStrength, -MAX_APEX_LANE, MAX_APEX_LANE);
    }

    // 3. Exit unwind: let the car drift smoothly toward the outside after clearing an apex
    if (Math.abs(exitCurv) > 0.0045) {
      const unwindStrength = clamp((Math.abs(exitCurv) - 0.004) / 0.012, 0.25, 0.82);
      return clamp(-Math.sign(exitCurv) * (MAX_APEX_LANE * 0.85) * unwindStrength, -MAX_APEX_LANE, MAX_APEX_LANE);
    }

    // 4. Straightaway default lane (slight spread off-grid)
    return clamp(this.preferredLane * 0.5, -3.2, 3.2);
  }

  getInput(allCars, playerCar, difficultyScale = 1.0) {
    const car = this.car;
    const L = this.track.totalLength;

    // Coast smoothly after checkered flag
    if (car.finished) {
      return { throttle: 0.15, brake: car.speed > 18 ? 0.5 : 0, steer: 0 };
    }

    const lookDist = clamp(15 + Math.abs(car.speed) * 0.44, 15, 48);
    const aimS = car.s + lookDist;
    const aimCurv = this.track.getSampleAtS(aimS).curvature;
    const curCurv = this.track.getSampleAtS(car.s).curvature;
    const straightAhead = Math.abs(aimCurv) < 0.0048 && Math.abs(this.track.getSampleAtS(car.s + 45).curvature) < 0.0068;

    // Base out-in-out racing line
    let laneOffset = this._computeRacingLine(aimS);
    let smoothRate = 0.13;
    let speedLimitOverride = Infinity;

    // Defensive inside-line blocking when player closes within 16m behind before a corner
    let defending = false;
    if (playerCar && !playerCar.finished && !car.wrongWay) {
      const dsBack = wrapDeltaS(car.s - playerCar.s, L);
      if (dsBack > 2.2 && dsBack < 16.0) {
        let cornerAheadCurv = 0;
        for (const d of [18, 36, 58, 82, 108]) {
          const c = this.track.getSampleAtS(car.s + d).curvature;
          if (Math.abs(c) > Math.abs(cornerAheadCurv)) cornerAheadCurv = c;
        }
        const closing = playerCar.speed >= car.speed - 2.5 || dsBack < 10.5;
        if (closing && Math.abs(cornerAheadCurv) > 0.0042) {
          const insideLine = clamp(Math.sign(cornerAheadCurv) * 4.2, -MAX_APEX_LANE, MAX_APEX_LANE);
          if (this._isLaneClear(allCars, insideLine, -4.5, 4.5)) {
            laneOffset = insideLine;
            smoothRate = 0.16;
            defending = true;
          }
        } else if (closing && dsBack > 3.2 && dsBack < 14.0 && straightAhead) {
          // One calm defensive line covering the player's run on the straight
          const coverLine = clamp(playerCar.lateral, -4.0, 4.0);
          if (this._isLaneClear(allCars, coverLine, -4.0, 4.0)) {
            laneOffset = coverLine;
            smoothRate = 0.10;
            defending = true;
          }
        }
      }
    }

    // Active slipstream hunting (6-28m ahead on straights) + clean overtaking
    let draftTarget = null;
    let closestDraftDs = 999;
    let blocker = null;
    let closestBlockDs = 999;

    for (const other of allCars) {
      if (other === car) continue;
      const ds = wrapDeltaS(other.s - car.s, L);
      if (ds <= 1.8 || ds > 28) continue;

      const latDiff = Math.abs(other.lateral - car.lateral);

      // Candidate to draft behind on a straight
      if (straightAhead && car.speed > 32 && ds >= 6 && ds <= 28 && Math.abs(other.lateral) <= 5.4) {
        if (ds < closestDraftDs) {
          closestDraftDs = ds;
          draftTarget = other;
        }
      }

      // Candidate directly blocking our path
      if (ds < 26 && (latDiff < 3.0 || Math.abs(other.lateral - laneOffset) < 2.5)) {
        if (ds < closestBlockDs) {
          closestBlockDs = ds;
          blocker = other;
        }
      }
    }

    // Tuck into slipstream when 12.5-28m behind (and not already faster right on their bumper)
    const shouldOvertake = blocker && (
      closestBlockDs < 12.5 ||
      car.speed > blocker.speed + 1.8 ||
      !straightAhead
    );

    if (shouldOvertake) {
      const bLat = blocker.lateral;
      const leftOption = clamp(bLat - 3.45, -MAX_PASS_LANE, MAX_PASS_LANE);
      const rightOption = clamp(bLat + 3.45, -MAX_PASS_LANE, MAX_PASS_LANE);
      const leftSpace = Math.abs(leftOption - bLat);
      const rightSpace = Math.abs(rightOption - bLat);
      const leftClear = leftSpace > 2.4 && this._isLaneClear(allCars, leftOption, -4.2, closestBlockDs + 5.0);
      const rightClear = rightSpace > 2.4 && this._isLaneClear(allCars, rightOption, -4.2, closestBlockDs + 5.0);

      let chosenLat = laneOffset;
      if (leftClear && rightClear) {
        if (this._overtakeSide < 0) chosenLat = leftOption;
        else if (this._overtakeSide > 0) chosenLat = rightOption;
        else {
          // Prefer side with more room toward track center / wider space
          chosenLat = leftSpace > rightSpace + 0.1 ? leftOption : rightSpace > leftSpace + 0.1 ? rightOption : (bLat >= 0 ? leftOption : rightOption);
          this._overtakeSide = chosenLat < bLat ? -1 : 1;
        }
      } else if (leftClear) {
        chosenLat = leftOption;
        this._overtakeSide = -1;
      } else if (rightClear) {
        chosenLat = rightOption;
        this._overtakeSide = 1;
      } else {
        // Boxed in cleanly: avoid rear-ending while waiting for an opening
        this._overtakeSide = 0;
        if (closestBlockDs < 7.5 && Math.abs(blocker.lateral - car.lateral) < 2.3) {
          speedLimitOverride = Math.max(20, blocker.speed + 0.8);
        }
      }

      laneOffset = chosenLat;
      smoothRate = 0.17;
      // Avoid rear-ending while still sliding laterally around a close car
      if (closestBlockDs < 5.0 && Math.abs(blocker.lateral - car.lateral) < 2.1 && blocker.speed < speedLimitOverride) {
        speedLimitOverride = Math.max(20, blocker.speed + 0.5);
      }
    } else if (draftTarget && !defending && closestDraftDs >= 6 && closestDraftDs <= 28) {
      // Hunt the slipstream directly behind the car ahead
      this._overtakeSide = 0;
      const tuckLat = clamp(draftTarget.lateral, -MAX_APEX_LANE, MAX_APEX_LANE);
      if (this._isLaneClear(allCars, tuckLat, -4.0, closestDraftDs - 2.0)) {
        laneOffset = tuckLat;
        smoothRate = 0.15;
      }
    } else {
      this._overtakeSide = 0;
    }

    // Gentle door-to-door avoidance when running side-by-side
    for (const other of allCars) {
      if (other === car) continue;
      const ds = wrapDeltaS(other.s - car.s, L);
      if (Math.abs(ds) < 3.6) {
        const dLat = car.lateral - other.lateral;
        if (Math.abs(dLat) < 2.65) {
          const pushSign = dLat >= 0 ? 1 : -1;
          laneOffset = clamp(laneOffset + pushSign * (2.65 - Math.abs(dLat)) * 0.9, -MAX_PASS_LANE, MAX_PASS_LANE);
          smoothRate = Math.max(smoothRate, 0.18);
        }
      }
    }

    // Keep target cleanly clamped to asphalt bounds
    laneOffset = clamp(laneOffset, -MAX_PASS_LANE, MAX_PASS_LANE);
    this.targetLateral += (laneOffset - this.targetLateral) * smoothRate;

    // Lookahead target point on track
    const targetSample = this.track.getSampleAtS(aimS);
    const tx = targetSample.pos.x + targetSample.right.x * this.targetLateral;
    const tz = targetSample.pos.z + targetSample.right.z * this.targetLateral;

    const desiredHeading = Math.atan2(-(tx - car.x), -(tz - car.z));
    const angleErr = wrapAngle(desiredHeading - car.heading);
    // Positive angleErr means target is to LEFT -> steer must be negative
    const steerGain = Math.abs(curCurv) > 0.012 ? 2.55 : 2.35;
    const steer = clamp(-angleErr * steerGain, -1, 1);

    // Zero leader slowdown! Only gentle pack catch-up when >120m behind the player.
    let paceAdjust = 1.0;
    if (playerCar && !playerCar.finished) {
      const gap = car.totalProgress - playerCar.totalProgress;
      if (gap < -120) {
        paceAdjust = 1.0 + clamp((-gap - 120) / 550, 0.015, 0.055);
      }
    }

    const effSkill = clamp(this.baseSkill * difficultyScale * paceAdjust, 0.84, 1.16);
    const cornerGrip = 25.5 * effSkill;
    const brakeDecel = 37.0 * effSkill;

    // True kinematic threshold-braking speed planner:
    // vCorner = sqrt(cornerGrip / max(|c|, 0.0004))
    // vAllowed = sqrt(vCorner^2 + 2 * brakeDecel * d)
    // Include d = 0 (current curvature) plus 12m..220m in 12m steps.
    let targetSpeed = Math.sqrt(cornerGrip / Math.max(Math.abs(curCurv), 0.0004));
    for (let d = 12; d <= 220; d += 12) {
      const s = this.track.getSampleAtS(car.s + d);
      const c = Math.max(Math.abs(s.curvature), 0.0004);
      const vCorner = Math.sqrt(cornerGrip / c);
      const vAllowed = Math.sqrt(vCorner * vCorner + 2 * brakeDecel * d);
      if (vAllowed < targetSpeed) targetSpeed = vAllowed;
    }

    const maxSpeedCap = difficultyScale >= 1.08 ? Math.min(106, 101 * effSkill) : 101 * effSkill;
    targetSpeed = clamp(targetSpeed, 22, maxSpeedCap);

    if (speedLimitOverride < targetSpeed) {
      targetSpeed = speedLimitOverride;
    }

    // Pull back modestly if forced wide off the asphalt onto gravel
    if (Math.abs(car.lateral) > OFF_LINE_LIMIT) {
      targetSpeed *= 0.84;
    }

    // Sharp bang-bang threshold throttle/brake control (no 0.52 deadband!)
    let throttle = 0;
    let brake = 0;
    if (car.speed > targetSpeed + 0.6) {
      // 100% threshold braking immediately above the exact braking curve
      brake = car.speed > targetSpeed + 2.0 ? 1.0 : clamp((car.speed - targetSpeed) * 0.55, 0.35, 1.0);
      throttle = 0;
    } else {
      // 100% full throttle right up to the braking point and immediately on corner exit
      throttle = 1.0;
      brake = 0;
    }

    // Hard recovery if facing backwards
    if (car.wrongWay) {
      throttle = 0.65;
      brake = 0;
    }

    return { throttle, brake, steer };
  }
}
