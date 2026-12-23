import * as THREE from 'three';
import { createCarbonTexture, createCarShadowTexture, createTireSidewallTexture } from './textures.js';

let sharedCarbonTex = null;
let sharedShadowTex = null;
let sharedTireTex = null;

function ensureSharedTextures() {
  if (!sharedCarbonTex) sharedCarbonTex = createCarbonTexture(8);
  if (!sharedShadowTex) sharedShadowTex = createCarShadowTexture();
  if (!sharedTireTex) sharedTireTex = createTireSidewallTexture(8);
}

/**
 * Builds a sculpted, beveled aerodynamic GT Supercar mesh.
 * Coordinate convention: Forward = -Z, Rear = +Z, Right = +X, Up = +Y.
 */
export function createCarMesh({ primaryColor = 0xe11d48, accentColor = 0x111827, number = '07', isPlayer = false } = {}) {
  ensureSharedTextures();

  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Materials
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    metalness: 0.72,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    map: sharedCarbonTex,
    color: 0xffffff,
    metalness: 0.42,
    roughness: 0.36
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x091322,
    metalness: 0.92,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.65
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.45,
    roughness: 0.24
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    metalness: 0.7,
    roughness: 0.42
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fbff,
    emissive: 0xdff2ff,
    emissiveIntensity: 3.2,
    roughness: 0.1
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x7a0008,
    emissive: 0xff1e2a,
    emissiveIntensity: 2.0,
    roughness: 0.18
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x850008,
    emissive: 0xff1422,
    emissiveIntensity: 1.6,
    roughness: 0.18
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0xb0b8c4,
    metalness: 0.92,
    roughness: 0.2
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    metalness: 0.9,
    roughness: 0.22
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141518,
    roughness: 0.9,
    metalness: 0.04
  });
  const sidewallMat = new THREE.MeshStandardMaterial({
    map: sharedTireTex,
    roughness: 0.85,
    metalness: 0.05
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: isPlayer ? 0xff2a3c : primaryColor,
    metalness: 0.35,
    roughness: 0.3
  });

  // Soft radial ambient-occlusion contact shadow beneath car
  const shadowBlob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 5.4),
    new THREE.MeshBasicMaterial({
      map: sharedShadowTex,
      transparent: true,
      depthWrite: false
    })
  );
  shadowBlob.rotation.x = -Math.PI / 2;
  shadowBlob.position.y = 0.032;
  root.add(shadowBlob);

  // ---------- Sculpted Side-Profile Beveled Main Chassis ----------
  // Shape coords: sx = -2.18 (front nose) .. +2.10 (rear tail), sy = vertical height
  // Rotated -PI/2 around Y maps +X -> +Z, so sx=-2.18 becomes z=-2.18 (front)!
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.14, 0.25);
  bodyShape.lineTo(-2.18, 0.42);
  bodyShape.quadraticCurveTo(-2.12, 0.62, -1.62, 0.68);
  bodyShape.quadraticCurveTo(-1.12, 0.77, -0.58, 0.79);
  bodyShape.lineTo(0.88, 0.81);
  bodyShape.quadraticCurveTo(1.56, 0.84, 2.02, 0.86); // subtle ducktail kick
  bodyShape.lineTo(2.10, 0.68);
  bodyShape.lineTo(2.04, 0.29);
  bodyShape.lineTo(-2.14, 0.25);

  const mainBodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.09,
    bevelSegments: 4,
    curveSegments: 16
  });
  mainBodyGeom.translate(0, 0, -0.78);
  mainBodyGeom.rotateY(-Math.PI / 2);
  const mainBody = new THREE.Mesh(mainBodyGeom, paintMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyTilt.add(mainBody);

  // Center racing stripe on hood/nose
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 1.48), stripeMat);
  hoodStripe.position.set(0, 0.805, -1.24);
  hoodStripe.rotation.x = 0.11;
  bodyTilt.add(hoodStripe);

  // Carbon floor pan & aggressive front splitter with canards
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 4.38), carbonMat);
  floor.position.set(0, 0.21, -0.02);
  floor.castShadow = true;
  bodyTilt.add(floor);

  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.045, 0.54), carbonMat);
  frontSplitter.position.set(0, 0.18, -2.14);
  bodyTilt.add(frontSplitter);

  // ---------- Sculpted Curved Greenhouse Canopy ----------
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-0.98, 0.72);
  canopyShape.quadraticCurveTo(-0.62, 1.15, -0.14, 1.21);
  canopyShape.lineTo(0.46, 1.20);
  canopyShape.quadraticCurveTo(1.06, 1.12, 1.56, 0.80);
  canopyShape.lineTo(-0.98, 0.72);

  const canopyGeom = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 1.16,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.07,
    bevelSegments: 4,
    curveSegments: 14
  });
  canopyGeom.translate(0, 0, -0.58);
  canopyGeom.rotateY(-Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeom, glassMat);
  canopy.castShadow = true;
  bodyTilt.add(canopy);

  // Painted roof cap & center stripe
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.055, 0.84), paintMat);
  roofCap.position.set(0, 1.245, 0.14);
  roofCap.castShadow = true;
  bodyTilt.add(roofCap);

  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.82), stripeMat);
  roofStripe.position.set(0, 1.275, 0.14);
  bodyTilt.add(roofStripe);

  // Shark-fin dorsal aero stabilizer on rear deck
  const finShape = new THREE.Shape();
  finShape.moveTo(0.45, 1.20);
  finShape.lineTo(1.58, 0.84);
  finShape.lineTo(1.58, 0.96);
  finShape.lineTo(0.55, 1.24);
  finShape.closePath();
  const finGeom = new THREE.ExtrudeGeometry(finShape, { depth: 0.03, bevelEnabled: false });
  finGeom.translate(0, 0, -0.015);
  finGeom.rotateY(-Math.PI / 2);
  const dorsalFin = new THREE.Mesh(finGeom, carbonMat);
  bodyTilt.add(dorsalFin);

  // ---------- Flared Sculpted Fender Haunches, Side Intakes & Mirrors ----------
  // thetaStart=0..PI is +X half-cylinder; rotateZ(PI/2) puts axis on X and arch crown on +Y
  const archGeom = new THREE.CylinderGeometry(0.44, 0.44, 0.34, 18, 1, false, 0, Math.PI);
  archGeom.rotateZ(Math.PI / 2);

  for (const sx of [-1, 1]) {
    // Front & rear rounded wheel-arch haunches
    const fHaunch = new THREE.Mesh(archGeom, paintMat);
    fHaunch.position.set(sx * 0.90, 0.40, -1.34);
    fHaunch.scale.set(1.0, 0.96, 1.22);
    fHaunch.castShadow = true;
    bodyTilt.add(fHaunch);

    const rHaunch = new THREE.Mesh(archGeom, paintMat);
    rHaunch.position.set(sx * 0.93, 0.42, 1.32);
    rHaunch.scale.set(1.08, 1.02, 1.28);
    rHaunch.castShadow = true;
    bodyTilt.add(rHaunch);

    // Side intake scoops & sculpted carbon side skirts
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.30, 0.68), darkMetalMat);
    intake.position.set(sx * 0.92, 0.56, 0.52);
    bodyTilt.add(intake);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 1.98), carbonMat);
    skirt.position.set(sx * 0.99, 0.24, 0.0);
    bodyTilt.add(skirt);

    // Aerodynamic wing mirrors on angled stalks
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.06), carbonMat);
    stalk.position.set(sx * 0.88, 0.84, -0.52);
    stalk.rotation.z = sx * 0.35;
    bodyTilt.add(stalk);

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.085, 0.14), paintMat);
    mirror.position.set(sx * 0.98, 0.89, -0.50);
    bodyTilt.add(mirror);

    // Front dive-plane canards
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.26), carbonMat);
    canard.position.set(sx * 1.02, 0.36, -1.96);
    canard.rotation.x = 0.24;
    bodyTilt.add(canard);
  }

  // ---------- Cambered Carbon GT Rear Wing (Swan-Neck Mounts) ----------
  const airfoil = new THREE.Shape();
  airfoil.moveTo(-0.20, 0.02);
  airfoil.quadraticCurveTo(0.0, 0.06, 0.20, 0.04);
  airfoil.quadraticCurveTo(0.0, -0.02, -0.20, 0.02);
  const wingGeom = new THREE.ExtrudeGeometry(airfoil, {
    depth: 2.08,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.01,
    bevelSegments: 2
  });
  wingGeom.translate(0, 0, -1.04);
  wingGeom.rotateY(-Math.PI / 2);
  const wingBlade = new THREE.Mesh(wingGeom, carbonMat);
  wingBlade.position.set(0, 1.18, 1.94);
  wingBlade.rotation.x = -0.14;
  wingBlade.castShadow = true;
  bodyTilt.add(wingBlade);

  for (const sx of [-0.52, 0.52]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.44, 0.20), carbonMat);
    pylon.position.set(sx, 0.96, 1.88);
    pylon.rotation.x = -0.18;
    bodyTilt.add(pylon);
  }
  for (const sx of [-1.06, 1.06]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.32, 0.48), paintMat);
    endplate.position.set(sx, 1.16, 1.94);
    bodyTilt.add(endplate);
  }

  // ---------- Detailed Rear Fascia: Diffuser, HDR LED Lights & Quad Exhausts ----------
  const rearGrille = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.30, 0.08), darkMetalMat);
  rearGrille.position.set(0, 0.56, 2.13);
  bodyTilt.add(rearGrille);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.20, 0.24), carbonMat);
  diffuser.position.set(0, 0.27, 2.12);
  bodyTilt.add(diffuser);
  // 5 vertical carbon diffuser strakes
  for (let i = -2; i <= 2; i++) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.22, 0.28), carbonMat);
    strake.position.set(i * 0.34, 0.25, 2.14);
    bodyTilt.add(strake);
  }

  // Glowing HDR full-width LED tail light blade
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.055, 0.06), tailLightMat);
  tailBar.position.set(0, 0.72, 2.16);
  bodyTilt.add(tailBar);

  for (const sx of [-0.66, 0.66]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.08), brakeLightMat);
    pod.position.set(sx, 0.71, 2.17);
    bodyTilt.add(pod);
  }

  // Center F1 rain/brake LED module
  const rainLed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.06), brakeLightMat);
  rainLed.position.set(0, 0.29, 2.25);
  bodyTilt.add(rainLed);

  // Quad titanium exhaust tips + additive backfire flame cones
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff8c2b,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const flames = [];
  for (const sx of [-0.54, -0.36, 0.36, 0.54]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.068, 0.20, 12), exhaustMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx, 0.35, 2.19);
    bodyTilt.add(pipe);
  }
  for (const sx of [-0.45, 0.45]) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.78, 10), flameMat);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(sx, 0.35, 2.62);
    bodyTilt.add(flame);
    flames.push(flame);
  }

  // Front LED headlights & intake grille
  for (const sx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.085, 0.10), headlightMat);
    hl.position.set(sx, 0.54, -2.14);
    bodyTilt.add(hl);
  }
  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.20, 0.08), darkMetalMat);
  frontGrille.position.set(0, 0.34, -2.17);
  bodyTilt.add(frontGrille);

  // Roof Number Decal Badge (clearly above roof & stripe, zero Z-fighting)
  if (number) {
    const nc = document.createElement('canvas');
    nc.width = 128;
    nc.height = 128;
    const nctx = nc.getContext('2d');
    nctx.fillStyle = '#f8fafc';
    nctx.beginPath();
    nctx.arc(64, 64, 58, 0, Math.PI * 2);
    nctx.fill();
    nctx.lineWidth = 6;
    nctx.strokeStyle = '#0f172a';
    nctx.stroke();
    nctx.fillStyle = '#0f172a';
    nctx.font = '900 66px system-ui, sans-serif';
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.fillText(number, 64, 68);
    const nTex = new THREE.CanvasTexture(nc);
    nTex.colorSpace = THREE.SRGBColorSpace;
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.50, 0.50),
      new THREE.MeshBasicMaterial({ map: nTex, polygonOffset: true, polygonOffsetFactor: -3 })
    );
    badge.rotation.x = -Math.PI / 2;
    badge.position.set(0, 1.292, 0.14);
    bodyTilt.add(badge);
  }

  // ---------- 4 Detailed Wheel Assemblies (Sidewall Texture + Y-Spoke Rims) ----------
  const wheelRadius = 0.34;
  const wheelConfigs = [
    { name: 'fl', x: -0.95, z: -1.34, steer: true, wide: false },
    { name: 'fr', x: 0.95, z: -1.34, steer: true, wide: false },
    { name: 'rl', x: -0.98, z: 1.32, steer: false, wide: true },
    { name: 'rr', x: 0.98, z: 1.32, steer: false, wide: true }
  ];

  const spokeGeom = new THREE.BoxGeometry(0.32, 0.39, 0.048);
  const discGeom = new THREE.CylinderGeometry(0.18, 0.18, 0.06, 16);
  discGeom.rotateZ(Math.PI / 2);

  const steerPivots = [];
  const spinMeshes = [];

  for (const wc of wheelConfigs) {
    const tireW = wc.wide ? 0.33 : 0.28;
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, wheelRadius, wc.z);
    root.add(pivot);

    // Non-spinning Brembo brake caliper
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.16, 0.13), caliperMat);
    caliper.position.set(wc.x > 0 ? -0.05 : 0.05, 0.06, 0.14);
    pivot.add(caliper);

    const wheelSpin = new THREE.Group();
    pivot.add(wheelSpin);

    // Multi-material cylinder: [side/tread, top cap, bottom cap]
    const tireGeom = new THREE.CylinderGeometry(wheelRadius, wheelRadius, tireW, 24);
    tireGeom.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeom, [tireMat, sidewallMat, sidewallMat]);
    tire.castShadow = true;
    wheelSpin.add(tire);

    const rimGeom = new THREE.CylinderGeometry(0.22, 0.22, tireW + 0.015, 18);
    rimGeom.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeom, darkMetalMat);
    wheelSpin.add(rim);

    // 5-spoke metallic star
    for (let k = 0; k < 5; k++) {
      const sp = new THREE.Mesh(spokeGeom, rimMat);
      sp.scale.x = wc.wide ? 1.12 : 1.0;
      sp.rotation.x = (k * Math.PI * 2) / 5;
      wheelSpin.add(sp);
    }

    const disc = new THREE.Mesh(discGeom, exhaustMat);
    wheelSpin.add(disc);

    if (wc.steer) steerPivots.push(pivot);
    spinMeshes.push(wheelSpin);
  }

  return {
    root,
    bodyTilt,
    paintMat,
    brakeLightMat,
    tailLightMat,
    wheelRadius,
    updateVisuals({ steerAngle = 0, wheelSpin = 0, pitch = 0, roll = 0, braking = false, backfire = 0 }) {
      bodyTilt.rotation.x = pitch;
      bodyTilt.rotation.z = roll;
      for (const p of steerPivots) {
        p.rotation.y = steerAngle;
      }
      for (const w of spinMeshes) {
        w.rotation.x = wheelSpin;
      }
      // HDR emissive values drive UnrealBloomPass glow
      brakeLightMat.emissiveIntensity = braking ? 6.5 : 1.6;
      tailLightMat.emissiveIntensity = braking ? 4.4 : 2.0;
      flameMat.opacity = Math.min(1, backfire * 1.1);
      for (let i = 0; i < flames.length; i++) {
        flames[i].visible = backfire > 0.02;
        if (backfire > 0.02) {
          flames[i].scale.set(0.85 + Math.random() * 0.35, 0.7 + backfire * 0.9, 0.85 + Math.random() * 0.35);
        }
      }
    }
  };
}
