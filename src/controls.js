function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Unified input manager supporting:
 * - Mobile Tilt Steering (W3C gimbal-lock-free gravity projection via DeviceOrientation
 *   with automatic DeviceMotion accelerometer fallback)
 * - On-screen multi-touch Gas & Brake pedals (pointer events with capture)
 * - Optional touch steer buttons fallback
 * - Full Desktop Keyboard controls (WASD / Arrow keys)
 */
export class InputManager {
  constructor() {
    this.keys = new Set();

    // Pedal states
    this.gasPressed = false;
    this.brakePressed = false;
    this.touchLeft = false;
    this.touchRight = false;

    // Tilt sensor states
    this.tiltEnabled = true;
    this.tiltAvailable = false;
    this.tiltActive = false;
    this.tiltPermission = 'unknown'; // 'unknown' | 'granted' | 'denied' | 'unsupported'
    this.sensorSource = 'none';      // 'orientation' | 'motion' | 'none'
    this.rawTiltDeg = 0;
    this.zeroOffsetDeg = 0;
    this.tiltNormalized = 0;         // -1 (left) .. +1 (right)
    this.maxTiltDeg = 28;            // sensitivity: low=34, med=28, high=20
    this.deadzoneDeg = 2.5;
    this._receivedOrientation = false;
    this._orientationFallbackTimer = null;

    this.onCameraToggle = null;
    this.onReset = null;
    this.onPauseToggle = null;
    this.onTiltStatusChange = null;

    this._isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);

    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundKeyUp = this._onKeyUp.bind(this);
    this._boundOrientation = this._onDeviceOrientation.bind(this);
    this._boundMotion = this._onDeviceMotion.bind(this);

    window.addEventListener('keydown', this._boundKeyDown, { passive: false });
    window.addEventListener('keyup', this._boundKeyUp);
  }

  isTouchDevice() {
    return this._isTouchDevice;
  }

  setSensitivity(mode) {
    if (mode === 'high') this.maxTiltDeg = 20;
    else if (mode === 'low') this.maxTiltDeg = 35;
    else this.maxTiltDeg = 28;
  }

  recalibrateTilt() {
    this.zeroOffsetDeg = this.rawTiltDeg;
    this.tiltNormalized = 0;
  }

  async requestTiltPermission() {
    if (typeof window === 'undefined') {
      this.tiltPermission = 'unsupported';
      this._notifyTilt();
      return false;
    }

    const hasDO = 'DeviceOrientationEvent' in window;
    const hasDM = 'DeviceMotionEvent' in window;
    if (!hasDO && !hasDM) {
      this.tiltPermission = 'unsupported';
      this._notifyTilt();
      return false;
    }

    let granted = true;
    try {
      // iOS 13+ requires explicit user-gesture permission prompt
      if (hasDO && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') granted = false;
      }
      if (hasDM && typeof DeviceMotionEvent.requestPermission === 'function') {
        try {
          const mRes = await DeviceMotionEvent.requestPermission();
          if (mRes === 'granted') granted = true;
        } catch {
          // ignore secondary motion prompt rejection if orientation succeeded
        }
      }
    } catch {
      granted = false;
    }

    if (!granted) {
      this.tiltPermission = 'denied';
      this.tiltActive = false;
      this._notifyTilt();
      return false;
    }

    this.tiltPermission = 'granted';
    this.startTiltListeners();
    this._notifyTilt();
    return true;
  }

  startTiltListeners() {
    if (this._listenersAttached) return;
    this._listenersAttached = true;

    window.addEventListener('deviceorientation', this._boundOrientation, true);
    // Automatic accelerometer fallback if deviceorientation never delivers angles within 1s
    this._orientationFallbackTimer = setTimeout(() => {
      if (!this._receivedOrientation) {
        window.addEventListener('devicemotion', this._boundMotion, true);
      }
    }, 1000);
  }

  _getScreenAngle() {
    if (screen.orientation && typeof screen.orientation.angle === 'number') {
      return ((screen.orientation.angle % 360) + 360) % 360;
    }
    const wo = typeof window.orientation === 'number' ? window.orientation : 0;
    return ((wo % 360) + 360) % 360;
  }

  _applyGravityTilt(screenRightG, source) {
    const gClamped = clamp(screenRightG, -1, 1);
    const tiltDeg = (Math.asin(gClamped) * 180) / Math.PI;
    this.rawTiltDeg = tiltDeg;
    this.tiltAvailable = true;
    this.tiltActive = this.tiltEnabled;
    this.sensorSource = source;

    let delta = tiltDeg - this.zeroOffsetDeg;
    // Deadzone
    if (Math.abs(delta) < this.deadzoneDeg) {
      delta = 0;
    } else {
      delta = Math.sign(delta) * (Math.abs(delta) - this.deadzoneDeg);
    }

    const range = Math.max(10, this.maxTiltDeg - this.deadzoneDeg);
    const target = clamp(delta / range, -1, 1);
    // Smooth low-pass filter so steering feels planted and natural
    this.tiltNormalized += (target - this.tiltNormalized) * 0.22;
    this._notifyTilt();
  }

  _onDeviceOrientation(e) {
    if (e.beta === null || e.gamma === null || (e.beta === undefined && e.gamma === undefined)) return;
    if (!this._receivedOrientation) {
      this._receivedOrientation = true;
      if (this._orientationFallbackTimer) {
        clearTimeout(this._orientationFallbackTimer);
        this._orientationFallbackTimer = null;
      }
    }

    // Exact gimbal-lock-free W3C gravity vector projection
    const beta = (e.beta * Math.PI) / 180;
    const gamma = (e.gamma * Math.PI) / 180;
    const gx = Math.sin(gamma) * Math.cos(beta);
    const gy = -Math.sin(beta);

    const angle = this._getScreenAngle();
    let screenRightG = gx;
    if (angle === 90) {
      // Landscape-left (top of phone on left)
      screenRightG = -gy;
    } else if (angle === 270) {
      // Landscape-right (top of phone on right)
      screenRightG = gy;
    } else if (angle === 180) {
      screenRightG = -gx;
    }

    this._applyGravityTilt(screenRightG, 'orientation');
  }

  _onDeviceMotion(e) {
    const acc = e.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null) return;
    const mag = Math.hypot(acc.x, acc.y, acc.z || 0);
    if (mag < 1) return;

    // Normalize gravity direction (in screen-right axis, note sign convention across platforms)
    const gx = -acc.x / mag;
    const gy = acc.y / mag;
    const angle = this._getScreenAngle();
    let screenRightG = gx;
    if (angle === 90) screenRightG = -gy;
    else if (angle === 270) screenRightG = gy;
    else if (angle === 180) screenRightG = -gx;

    this._applyGravityTilt(screenRightG, 'motion');
  }

  _notifyTilt() {
    if (this.onTiltStatusChange) {
      this.onTiltStatusChange({
        available: this.tiltAvailable,
        active: this.tiltActive,
        permission: this.tiltPermission,
        value: this.tiltNormalized,
        source: this.sensorSource
      });
    }
  }

  bindPedal(el, type) {
    if (!el) return;
    const activePointers = new Set();

    const update = () => {
      const pressed = activePointers.size > 0;
      el.classList.toggle('pressed', pressed);
      if (type === 'gas') this.gasPressed = pressed;
      else if (type === 'brake') this.brakePressed = pressed;
      else if (type === 'left') this.touchLeft = pressed;
      else if (type === 'right') this.touchRight = pressed;
    };

    const down = (e) => {
      e.preventDefault();
      activePointers.add(e.pointerId);
      try { el.setPointerCapture(e.pointerId); } catch {}
      update();
    };
    const up = (e) => {
      activePointers.delete(e.pointerId);
      update();
    };

    el.addEventListener('pointerdown', down, { passive: false });
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _onKeyDown(e) {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.keys.add(code);

    if (e.repeat) return;
    if (code === 'KeyC' && this.onCameraToggle) this.onCameraToggle();
    if (code === 'KeyR' && this.onReset) this.onReset();
    if ((code === 'KeyP' || code === 'Escape') && this.onPauseToggle) this.onPauseToggle();
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
  }

  getInput() {
    let throttle = this.gasPressed ? 1 : 0;
    let brake = this.brakePressed ? 1 : 0;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.keys.has('Space')) brake = 1;

    let keySteer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchLeft) keySteer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchRight) keySteer += 1;

    let steer = 0;
    if (keySteer !== 0) {
      steer = keySteer;
    } else if (this.tiltEnabled && this.tiltAvailable) {
      steer = this.tiltNormalized;
    }

    return { throttle, brake, steer: clamp(steer, -1, 1) };
  }

  dispose() {
    window.removeEventListener('keydown', this._boundKeyDown);
    window.removeEventListener('keyup', this._boundKeyUp);
    window.removeEventListener('deviceorientation', this._boundOrientation, true);
    window.removeEventListener('devicemotion', this._boundMotion, true);
    if (this._orientationFallbackTimer) clearTimeout(this._orientationFallbackTimer);
  }
}
