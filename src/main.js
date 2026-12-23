import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createSkyAndEnv } from './textures.js';
import { Track } from './track.js';
import { createCarMesh } from './carModel.js';
import { CarController, resolveCarCollisions } from './physics.js';
import { AIController, AI_ROSTER } from './ai.js';
import { InputManager } from './controls.js';
import { SoundEngine } from './audio.js';
import { EffectsManager } from './effects.js';
import { Minimap } from './minimap.js';

// ---------- DOM References ----------
const canvas = document.getElementById('game-canvas');
const hud = document.getElementById('hud');
const startOverlay = document.getElementById('start-overlay');
const pauseOverlay = document.getElementById('pause-overlay');
const finishOverlay = document.getElementById('finish-overlay');
const countdownOverlay = document.getElementById('countdown-overlay');
const countdownText = document.getElementById('countdown-text');
const countdownLamps = Array.from(document.querySelectorAll('.f1-lamp'));
const wrongWayEl = document.getElementById('wrong-way');
const draftBadgeEl = document.getElementById('draft-badge');
const brakeWarnEl = document.getElementById('brake-warn');
const speedVignetteEl = document.getElementById('speed-vignette');

const hudPos = document.getElementById('hud-pos');
const hudPosSuffix = document.getElementById('hud-pos-suffix');
const hudLap = document.getElementById('hud-lap');
const hudTimer = document.getElementById('hud-timer');
const hudGapEl = document.getElementById('hud-gap');
const hudDist = document.getElementById('hud-dist');
const hudProgressFill = document.getElementById('hud-progress-fill');
const hudGear = document.getElementById('hud-gear');
const hudSpeed = document.getElementById('hud-speed');
const rpmSpans = Array.from(document.querySelectorAll('#rpm-lights span'));
const tiltDot = document.getElementById('tilt-status-dot');
const tiltText = document.getElementById('tilt-status-text');
const tiltIndicator = document.getElementById('tilt-indicator');
const touchSteerPad = document.getElementById('touch-steer-pad');
const toggleTouchSteer = document.getElementById('toggle-touch-steer');
const toggleTilt = document.getElementById('toggle-tilt');

// ---------- Three.js Scene & Renderer ----------
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd9c2a8, 0.00052);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 2200);

// Sky Dome & Reflections
const { skyDome, envMap } = createSkyAndEnv(renderer);
scene.add(skyDome);
scene.environment = envMap;

// HDR Post-Processing Composer (Bloom for glowing LED tail lights, flames & sun)
let composer = null;
let bloomPass = null;
try {
  const initW = window.innerWidth;
  const initH = window.innerHeight;
  const rt = new THREE.WebGLRenderTarget(initW, initH, {
    type: THREE.HalfFloatType,
    samples: renderer.capabilities.isWebGL2 ? 4 : 0
  });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.36, 0.45, 0.88);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
} catch {
  composer = null;
  bloomPass = null;
}

// Lighting (rich golden-hour sunlight + crisp sky/ground hemisphere fill)
const hemiLight = new THREE.HemisphereLight(0xaed4ff, 0x566444, 0.92);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffebd2, 2.65);
sunLight.position.set(160, 210, 120);
sunLight.castShadow = true;
const shadowRes = window.innerWidth >= 768 ? 2048 : 1024;
sunLight.shadow.mapSize.set(shadowRes, shadowRes);
sunLight.shadow.camera.near = 20;
sunLight.shadow.camera.far = 420;
const sd = 75;
sunLight.shadow.camera.left = -sd;
sunLight.shadow.camera.right = sd;
sunLight.shadow.camera.top = sd;
sunLight.shadow.camera.bottom = -sd;
sunLight.shadow.bias = -0.0005;
sunLight.shadow.normalBias = 0.02;
scene.add(sunLight);
scene.add(sunLight.target);

// Build Track, Minimap & Effects
const track = new Track(scene, renderer);
const minimap = new Minimap(document.getElementById('minimap'), track);
const effects = new EffectsManager(scene);
const sound = new SoundEngine();
const input = new InputManager();

// Bind Pedals & Optional Touch Steer Buttons
input.bindPedal(document.getElementById('pedal-gas'), 'gas');
input.bindPedal(document.getElementById('pedal-brake'), 'brake');
input.bindPedal(document.getElementById('btn-steer-left'), 'left');
input.bindPedal(document.getElementById('btn-steer-right'), 'right');

// ---------- Game State & Options ----------
let gameState = 'menu'; // 'menu' | 'countdown' | 'racing' | 'paused' | 'finished'
let selectedColor = 0xe11d48;
let selectedAccent = 0x111827;
let targetLaps = 1;
let difficultyScale = 1.00; // Pro default
let cameraMode = 0; // 0: Dynamic Chase, 1: Hood, 2: Far Chase
let raceTime = 0;
let countdownTimer = 0;
let lastBeepStage = -1;
let screenShake = 0;
let menuOrbitAngle = 0;
let finishConfettiTimer = 0;
let fpsEstimate = 60;

// ---------- Create Grid Cars (Player P5, AI P1..P4 & P6) ----------
const cars = [];
const aiControllers = [];

function handleImpact(intensity, kind, carA, carB) {
  const involvesPlayer = carA?.isPlayer || carB?.isPlayer;
  if (involvesPlayer) {
    sound.playImpact(intensity);
    screenShake = Math.max(screenShake, intensity * 0.45);
  }
  const src = carA || carB;
  if (src) effects.emitSparks(src.x, src.y, src.z, kind === 'wall' ? 7 : 5);
}

// Slot mapping: 0=P1..4=P5 (AI pack), 5=P6 (player starts LAST for full challenge!)
const slotAssignments = [
  { aiIdx: 0, slot: 0 },
  { aiIdx: 1, slot: 1 },
  { aiIdx: 2, slot: 2 },
  { aiIdx: 3, slot: 3 },
  { aiIdx: 4, slot: 4 },
  { player: true, slot: 5 }
];

let playerCar = null;
for (const entry of slotAssignments) {
  if (entry.player) {
    const mesh = createCarMesh({
      primaryColor: selectedColor,
      accentColor: selectedAccent,
      number: '01',
      isPlayer: true
    });
    scene.add(mesh.root);
    playerCar = new CarController({
      id: 'player',
      name: 'YOU',
      track,
      carMesh: mesh,
      isPlayer: true,
      gridSlot: entry.slot,
      onImpact: handleImpact
    });
    cars.push(playerCar);
  } else {
    const spec = AI_ROSTER[entry.aiIdx];
    const mesh = createCarMesh({
      primaryColor: spec.color,
      accentColor: spec.accent,
      number: spec.number,
      isPlayer: false
    });
    scene.add(mesh.root);
    const aiCar = new CarController({
      id: `ai_${entry.aiIdx}`,
      name: spec.name,
      track,
      carMesh: mesh,
      isPlayer: false,
      gridSlot: entry.slot,
      onImpact: handleImpact
    });
    cars.push(aiCar);
    aiControllers.push(
      new AIController(aiCar, track, {
        skill: spec.skill,
        preferredLane: entry.slot % 2 === 0 ? -2.8 : 2.8
      })
    );
  }
}

// Camera state
const camPos = new THREE.Vector3(12, 6, 36);
const camLook = new THREE.Vector3(0, 1, 10);

function ordinal(n) {
  if (n === 1) return 'st';
  if (n === 2) return 'nd';
  if (n === 3) return 'rd';
  return 'th';
}

function formatTime(sec) {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function getSortedStandings() {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
}

function updatePlayerLivery(hexColor, hexAccent) {
  selectedColor = hexColor;
  selectedAccent = hexAccent;
  playerCar.carMesh.paintMat.color.setHex(hexColor);
  // Subtle stripe color update if desired
}

// ---------- UI Event Handlers ----------
document.querySelectorAll('#livery-picker .swatch').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#livery-picker .swatch').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    updatePlayerLivery(Number(btn.dataset.color), Number(btn.dataset.accent));
  });
});

document.querySelectorAll('#laps-picker .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#laps-picker .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    targetLaps = Number(btn.dataset.laps);
  });
});

document.querySelectorAll('#diff-picker .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#diff-picker .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    difficultyScale = Number(btn.dataset.diff);
  });
});

document.querySelectorAll('#sens-picker .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#sens-picker .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    input.setSensitivity(btn.dataset.sens);
  });
});

input.onTiltStatusChange = ({ active, available, value, permission }) => {
  tiltDot.classList.toggle('active', active && available);
  if (active && available) {
    tiltText.textContent = 'TILT ACTIVE';
  } else if (permission === 'denied') {
    tiltText.textContent = 'TILT BLOCKED';
    if (input.isTouchDevice()) {
      touchSteerPad.classList.remove('hidden');
      toggleTouchSteer.checked = true;
    }
  } else {
    tiltText.textContent = 'TILT / KEYS';
  }
  const pct = 50 + value * 46;
  tiltIndicator.style.left = `${pct}%`;
};

function startNewRace() {
  sound.unlock();
  // Request mobile gyroscope/accelerometer permission directly on user gesture
  input.requestTiltPermission().then((ok) => {
    if (!ok && input.isTouchDevice()) {
      touchSteerPad.classList.remove('hidden');
      toggleTouchSteer.checked = true;
    } else if (ok) {
      input.recalibrateTilt();
    }
  });

  // Reset all cars to starting grid
  for (const c of cars) c.placeOnGrid(c.gridSlot);
  effects.reset();
  raceTime = 0;
  countdownTimer = 3.6;
  lastBeepStage = -1;
  screenShake = 0;
  finishConfettiTimer = 0;
  wrongWayEl.classList.add('hidden');
  if (brakeWarnEl) brakeWarnEl.classList.add('hidden');
  track.setStartLights('off');

  // Snap camera behind player car
  const fx = -Math.sin(playerCar.heading);
  const fz = -Math.cos(playerCar.heading);
  camPos.set(playerCar.x - fx * 9.5, playerCar.y + 4.1, playerCar.z - fz * 9.5);
  camLook.set(playerCar.x + fx * 12, playerCar.y + 1.2, playerCar.z + fz * 12);

  startOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  finishOverlay.classList.add('hidden');
  hud.classList.remove('hidden');
  countdownOverlay.classList.remove('hidden');
  countdownLamps.forEach((l) => l.classList.remove('red', 'green'));
  countdownText.textContent = 'READY';
  gameState = 'countdown';
}

function togglePause() {
  if (gameState === 'racing') {
    gameState = 'paused';
    pauseOverlay.classList.remove('hidden');
    sound.update({ active: false });
  } else if (gameState === 'paused') {
    gameState = 'racing';
    pauseOverlay.classList.add('hidden');
  }
}

function showMenu() {
  gameState = 'menu';
  startOverlay.classList.remove('hidden');
  hud.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  finishOverlay.classList.add('hidden');
  countdownOverlay.classList.add('hidden');
  wrongWayEl.classList.add('hidden');
  if (brakeWarnEl) brakeWarnEl.classList.add('hidden');
  track.setStartLights('off');
  for (const c of cars) c.placeOnGrid(c.gridSlot);
  sound.update({ active: false });
}

document.getElementById('btn-start').addEventListener('click', startNewRace);
document.getElementById('btn-race-again').addEventListener('click', startNewRace);
document.getElementById('btn-restart-pause').addEventListener('click', startNewRace);
document.getElementById('btn-resume').addEventListener('click', togglePause);
document.getElementById('btn-menu-pause').addEventListener('click', showMenu);
document.getElementById('btn-finish-menu').addEventListener('click', showMenu);

document.getElementById('btn-recenter').addEventListener('click', () => {
  input.recalibrateTilt();
  input.requestTiltPermission();
});
document.getElementById('btn-camera').addEventListener('click', () => {
  cameraMode = (cameraMode + 1) % 3;
});
document.getElementById('btn-reset').addEventListener('click', () => {
  if (gameState === 'racing') playerCar.resetToTrack();
});
document.getElementById('btn-mute').addEventListener('click', (e) => {
  const next = !sound.muted;
  sound.setMuted(next);
  e.currentTarget.textContent = next ? '🔇' : '🔊';
});
document.getElementById('btn-pause').addEventListener('click', togglePause);

toggleTouchSteer.addEventListener('change', (e) => {
  touchSteerPad.classList.toggle('hidden', !e.target.checked);
});
toggleTilt.addEventListener('change', (e) => {
  input.tiltEnabled = e.target.checked;
});

input.onCameraToggle = () => {
  cameraMode = (cameraMode + 1) % 3;
};
input.onReset = () => {
  if (gameState === 'racing') playerCar.resetToTrack();
};
input.onPauseToggle = togglePause;

// ---------- Finish Screen Builder ----------
function showFinishScreen() {
  gameState = 'finished';
  sound.playFinishFanfare();
  effects.emitFinishConfetti(playerCar.x, playerCar.y, playerCar.z);
  wrongWayEl.classList.add('hidden');
  if (brakeWarnEl) brakeWarnEl.classList.add('hidden');

  const standings = getSortedStandings();
  const myRank = standings.indexOf(playerCar) + 1;
  document.getElementById('finish-pos-badge').textContent = `${myRank}${ordinal(myRank).toUpperCase()} PLACE`;
  document.getElementById('finish-time').textContent = formatTime(playerCar.finishTime);
  document.getElementById('finish-topspeed').textContent = `${playerCar.maxSpeedKmh} KM/H`;
  document.getElementById('finish-bestlap').textContent = playerCar.bestLapTime
    ? formatTime(playerCar.bestLapTime)
    : formatTime(playerCar.finishTime);

  const list = document.getElementById('standings-list');
  list.innerHTML = '';
  standings.forEach((c, i) => {
    const row = document.createElement('div');
    row.className = 'standing-row' + (c.isPlayer ? ' is-player' : '');
    let gapText = '';
    if (c.finished) {
      gapText = i === 0 ? formatTime(c.finishTime) : `+${(c.finishTime - standings[0].finishTime).toFixed(2)}s`;
    } else {
      const rem = Math.max(0, Math.round(targetLaps * track.totalLength - c.totalProgress));
      gapText = `-${rem}m`;
    }
    const hex = '#' + c.carMesh.paintMat.color.getHexString();
    row.innerHTML = `
      <span>#${i + 1}</span>
      <span class="st-dot" style="background:${hex}"></span>
      <span>${c.isPlayer ? 'YOU (APEX)' : c.name}</span>
      <span class="mono">${gapText}</span>
    `;
    list.appendChild(row);
  });

  finishOverlay.classList.remove('hidden');
}

// ---------- HUD Updater ----------
function updateHUD() {
  const standings = getSortedStandings();
  const pos = standings.indexOf(playerCar) + 1;
  hudPos.textContent = String(pos);
  hudPosSuffix.textContent = ordinal(pos);

  const displayLap = Math.min(targetLaps, Math.max(1, playerCar.lap + 1));
  hudLap.textContent = `${displayLap}/${targetLaps}`;
  hudTimer.textContent = formatTime(raceTime);

  if (hudGapEl) {
    const leader = standings[0];
    const speedRef = Math.max(40, Math.abs(playerCar.speed) || 55);
    if (pos === 1 && standings.length > 1) {
      const leadSec = Math.max(0, (playerCar.totalProgress - standings[1].totalProgress) / speedRef);
      hudGapEl.textContent = `LEAD +${leadSec.toFixed(1)}s`;
      hudGapEl.classList.add('is-leading');
    } else if (leader) {
      const gapSec = Math.max(0, (leader.totalProgress - playerCar.totalProgress) / speedRef);
      hudGapEl.textContent = `GAP +${gapSec.toFixed(1)}s`;
      hudGapEl.classList.remove('is-leading');
    }
  }

  const totalRaceDist = targetLaps * track.totalLength;
  const distLeft = Math.max(0, Math.round(totalRaceDist - playerCar.totalProgress));
  hudDist.textContent = distLeft === 0 ? 'FINISHED!' : `${distLeft.toLocaleString('en-US')}m TO FINISH`;
  const pct = THREE.MathUtils.clamp((playerCar.totalProgress / totalRaceDist) * 100, 0, 100);
  hudProgressFill.style.width = `${pct}%`;

  const speedKmh = playerCar.getSpeedKmh();
  hudSpeed.textContent = String(speedKmh);
  hudGear.textContent = playerCar.gear === 0 ? 'R' : String(playerCar.gear);

  // RPM shift lights (10 LEDs)
  const lit = Math.round(THREE.MathUtils.clamp((playerCar.rpm - 2000) / 6000, 0, 1) * rpmSpans.length);
  rpmSpans.forEach((sp, i) => {
    sp.className = '';
    if (i < lit) {
      if (i < 5) sp.className = 'on-green';
      else if (i < 8) sp.className = 'on-amber';
      else sp.className = 'on-red';
    }
  });

  // Update tilt gauge even when steering with keyboard
  const curInput = input.getInput();
  if (!input.tiltAvailable) {
    tiltIndicator.style.left = `${50 + curInput.steer * 46}%`;
  }

  wrongWayEl.classList.toggle('hidden', !playerCar.wrongWay);
  if (brakeWarnEl) {
    let showBrake = false;
    let warnCurv = 0;
    if (gameState === 'racing' && !playerCar.wrongWay) {
      let maxCurv = 0;
      for (const d of [40, 75, 115]) {
        const samp = track.getSampleAtS(playerCar.s + d);
        const absC = Math.abs(samp.curvature);
        if (absC > maxCurv) {
          maxCurv = absC;
          warnCurv = samp.curvature;
        }
      }
      if (maxCurv > 0.0085 && playerCar.speed > Math.sqrt(19.5 / maxCurv) + 14) {
        showBrake = true;
      }
    }
    brakeWarnEl.classList.toggle('hidden', !showBrake);
    if (showBrake) {
      brakeWarnEl.textContent = warnCurv < 0 ? '⚠ BRAKE ◄' : '⚠ BRAKE ►';
    }
  }
  if (draftBadgeEl) {
    draftBadgeEl.classList.toggle('hidden', !playerCar.isDrafting || gameState !== 'racing');
  }
  if (speedVignetteEl) {
    const vig = THREE.MathUtils.clamp((speedKmh - 235) / 130, 0, 1);
    speedVignetteEl.style.opacity = String(gameState === 'racing' ? vig * 0.72 : 0);
  }
  minimap.render(cars);
}

// ---------- Camera Rig ----------
function updateCamera(dt, elapsed) {
  if (gameState === 'menu') {
    menuOrbitAngle += dt * 0.22;
    const target = playerCar.carMesh.root.position;
    const cx = target.x + Math.sin(menuOrbitAngle) * 15.5;
    const cz = target.z + Math.cos(menuOrbitAngle) * 15.5 - 6;
    const cy = target.y + 5.2 + Math.sin(elapsed * 0.6) * 0.4;
    camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 3));
    camera.lookAt(target.x, target.y + 1.2, target.z - 12);
    camera.fov += (56 - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }

  const fx = -Math.sin(playerCar.heading);
  const fz = -Math.cos(playerCar.heading);
  const speedRatio = THREE.MathUtils.clamp(Math.abs(playerCar.speed) / 98, 0, 1);

  let desiredPos, desiredLook, targetFov;
  if (cameraMode === 0) {
    // Dynamic Chase Cam
    const distBack = 8.4 + speedRatio * 1.4;
    desiredPos = new THREE.Vector3(
      playerCar.x - fx * distBack,
      playerCar.y + 3.55 + speedRatio * 0.25,
      playerCar.z - fz * distBack
    );
    desiredLook = new THREE.Vector3(
      playerCar.x + fx * 11.0,
      playerCar.y + 1.25,
      playerCar.z + fz * 11.0
    );
    targetFov = 60 + speedRatio * 22;
  } else if (cameraMode === 1) {
    // Hood Cam
    desiredPos = new THREE.Vector3(
      playerCar.x + fx * 0.65,
      playerCar.y + 1.38,
      playerCar.z + fz * 0.65
    );
    desiredLook = new THREE.Vector3(
      playerCar.x + fx * 22.0,
      playerCar.y + 1.12,
      playerCar.z + fz * 22.0
    );
    targetFov = 66 + speedRatio * 18;
  } else {
    // Far Broadcast Chase Cam
    desiredPos = new THREE.Vector3(
      playerCar.x - fx * 13.0,
      playerCar.y + 5.6,
      playerCar.z - fz * 13.0
    );
    desiredLook = new THREE.Vector3(
      playerCar.x + fx * 8.0,
      playerCar.y + 1.2,
      playerCar.z + fz * 8.0
    );
    targetFov = 58 + speedRatio * 16;
  }

  const lerpRate = cameraMode === 1 ? 1.0 : Math.min(1, dt * 8.5);
  camPos.lerp(desiredPos, lerpRate);
  camLook.lerp(desiredLook, cameraMode === 1 ? 1.0 : Math.min(1, dt * 11.0));

  // Subtle screen shake on impact
  let sx = 0, sy = 0;
  if (screenShake > 0.005) {
    sx = (Math.random() - 0.5) * screenShake;
    sy = (Math.random() - 0.5) * screenShake;
    screenShake *= Math.max(0, 1 - dt * 8);
  }

  camera.position.set(camPos.x + sx, camPos.y + sy, camPos.z);
  camera.lookAt(camLook);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();

  // Keep directional shadow frustum centered on player car for razor-sharp shadows across the entire 3.2 km track
  sunLight.position.set(playerCar.x + 85, playerCar.y + 115, playerCar.z + 65);
  sunLight.target.position.set(playerCar.x, playerCar.y, playerCar.z);
}

// ---------- Resize Handling ----------
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (composer) composer.setSize(w, h);
  if (bloomPass) bloomPass.resolution.set(w, h);
});

function computeDraftBonus(car) {
  if (Math.abs(car.speed) < 35) return 0;
  const L = track.totalLength;
  let best = 0;
  for (const other of cars) {
    if (other === car) continue;
    let ds = other.s - car.s;
    if (ds < -L * 0.5) ds += L;
    if (ds > L * 0.5) ds -= L;
    if (ds > 4 && ds < 28 && Math.abs(other.lateral - car.lateral) < 2.2) {
      const b = 0.075 * (1 - (ds - 4) / 28);
      if (b > best) best = b;
    }
  }
  return best;
}

// ---------- Main Loop (Fixed Physics Substep) ----------
let prevTime = performance.now();
const FIXED_DT = 1 / 60;
let accum = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;
  fpsEstimate = fpsEstimate * 0.92 + (rawDt > 0 ? 1 / rawDt : 60) * 0.08;
  const elapsed = now * 0.001;

  track.animateProps(elapsed);

  if (gameState === 'countdown') {
    countdownTimer -= rawDt;
    const stage = countdownTimer > 2.6 ? 1 : countdownTimer > 1.8 ? 2 : countdownTimer > 1.0 ? 3 : countdownTimer > 0.45 ? 4 : countdownTimer > 0 ? 5 : 6;
    if (stage !== lastBeepStage) {
      lastBeepStage = stage;
      if (stage <= 5) {
        track.setStartLights(stage);
        countdownLamps.forEach((l, i) => l.classList.toggle('red', i < stage));
        countdownText.textContent = stage >= 4 ? 'SET...' : String(6 - stage);
        sound.playBeep(false);
      } else {
        track.setStartLights('go');
        countdownLamps.forEach((l) => {
          l.classList.remove('red');
          l.classList.add('green');
        });
        countdownText.textContent = 'GO!';
        sound.playBeep(true);
        gameState = 'racing';
        setTimeout(() => {
          countdownOverlay.classList.add('hidden');
          track.setStartLights('off');
        }, 700);
      }
    }
    // Engine idle revving during countdown
    const curInput = input.getInput();
    sound.update({ rpm: 1800 + curInput.throttle * 3400, throttle: curInput.throttle, speedKmh: 0, slip: 0, active: true });
    updateHUD();
  } else if (gameState === 'racing' || gameState === 'finished') {
    accum += rawDt;
    while (accum >= FIXED_DT) {
      if (gameState === 'racing') raceTime += FIXED_DT;
      const pInput = gameState === 'finished'
        ? { throttle: 0.1, brake: playerCar.speed > 12 ? 0.6 : 0, steer: 0 }
        : input.getInput();

      const pDraft = gameState === 'racing' ? computeDraftBonus(playerCar) : 0;
      playerCar.step(FIXED_DT, pInput, raceTime, targetLaps, 1.0, pDraft, difficultyScale);
      const aiPowerScale = difficultyScale >= 1.08 ? 1.09 : difficultyScale >= 0.98 ? 1.02 : 0.92;
      for (const ai of aiControllers) {
        const aiInput = ai.getInput(cars, playerCar, difficultyScale);
        const aiDraft = computeDraftBonus(ai.car);
        ai.car.step(FIXED_DT, aiInput, raceTime, targetLaps, aiPowerScale, aiDraft, difficultyScale);
      }
      resolveCarCollisions(cars, handleImpact);
      accum -= FIXED_DT;
    }

    effects.emitCarEffects(playerCar, rawDt);
    effects.update(rawDt);

    if (gameState === 'racing' && playerCar.finished) {
      showFinishScreen();
    }
    if (gameState === 'finished') {
      finishConfettiTimer += rawDt;
      if (finishConfettiTimer > 1.8) {
        finishConfettiTimer = 0;
        effects.emitFinishConfetti(playerCar.x, playerCar.y, playerCar.z);
      }
    }

    const pInput = input.getInput();
    sound.update({
      rpm: playerCar.rpm,
      throttle: pInput.throttle,
      speedKmh: playerCar.getSpeedKmh(),
      slip: playerCar.lateralSlip,
      active: gameState === 'racing'
    });
    updateHUD();
  }

  updateCamera(rawDt, elapsed);
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

// ---------- Read-Only Debug / Verification Hook ----------
Object.defineProperty(window, '__APEX_GT__', {
  get() {
    const standings = getSortedStandings();
    return {
      state: gameState,
      position: standings.indexOf(playerCar) + 1,
      speedKmh: playerCar.getSpeedKmh(),
      gear: playerCar.gear,
      lap: Math.max(1, playerCar.lap + 1),
      totalProgress: Math.round(playerCar.totalProgress),
      distanceToFinish: Math.max(0, Math.round(targetLaps * track.totalLength - playerCar.totalProgress)),
      trackLength: Math.round(track.totalLength),
      lateral: Number(playerCar.lateral.toFixed(2)),
      heading: Number(playerCar.heading.toFixed(3)),
      surface: playerCar.surface,
      isDrafting: playerCar.isDrafting,
      wrongWay: playerCar.wrongWay,
      tiltAvailable: input.tiltAvailable,
      tiltActive: input.tiltActive,
      tiltNormalized: Number(input.tiltNormalized.toFixed(3)),
      gasPressed: input.gasPressed,
      brakePressed: input.brakePressed,
      raceTime: Number(raceTime.toFixed(2)),
      difficultyScale,
      fps: Math.round(fpsEstimate),
      aiPositions: aiControllers.map((a) => ({
        name: a.car.name,
        progress: Math.round(a.car.totalProgress),
        speedKmh: a.car.getSpeedKmh()
      }))
    };
  }
});

requestAnimationFrame(animate);
