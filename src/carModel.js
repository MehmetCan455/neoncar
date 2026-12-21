import * as THREE from 'three';

/**
 * Builds a sculpted procedural GT Supercar mesh.
 * Coordinate convention: Forward = -Z, Rear = +Z, Right = +X, Up = +Y.
 */
export function createCarMesh({ primaryColor = 0xe11d48, accentColor = 0x111827, number = '07', isPlayer = false } = {}) {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Materials
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    metalness: 0.68,
    roughness: 0.22,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x171a20,
    metalness: 0.35,
    roughness: 0.42
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1524,
    metalness: 0.9,
    roughness: 0.08,
    clearcoat: 1.0,
    envMapIntensity: 1.35
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.4,
    roughness: 0.28
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fbff,
    emissive: 0xdff2ff,
    emissiveIntensity: 2.2,
    roughness: 0.1
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x6b0000,
    emissive: 0xff1e2a,
    emissiveIntensity: 1.1,
    roughness: 0.2
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7a0000,
    emissive: 0xff1020,
    emissiveIntensity: 0.9,
    roughness: 0.2
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    metalness: 0.9,
    roughness: 0.25
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    metalness: 0.88,
    roughness: 0.2
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16171a,
    roughness: 0.88,
    metalness: 0.05
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: isPlayer ? 0xff3b30 : primaryColor,
    metalness: 0.3,
    roughness: 0.35
  });

  // Ground contact shadow blob for crisp grounding on mobile
  const shadowBlob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.45, 5.0),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.46,
      depthWrite: false
    })
  );
  shadowBlob.rotation.x = -Math.PI / 2;
  shadowBlob.position.y = 0.03;
  root.add(shadowBlob);

  // Lower chassis / carbon splitter + floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.14, 4.46), carbonMat);
  floor.position.set(0, 0.24, 0);
  floor.castShadow = true;
  bodyTilt.add(floor);

  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.06, 0.56), carbonMat);
  frontSplitter.position.set(0, 0.19, -2.14);
  bodyTilt.add(frontSplitter);

  // Main sculpted lower body
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.48, 4.22), paintMat);
  lowerBody.position.set(0, 0.50, 0.02);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyTilt.add(lowerBody);

  // Sloped front nose hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.26, 1.56), paintMat);
  hood.position.set(0, 0.68, -1.30);
  hood.rotation.x = 0.14;
  hood.castShadow = true;
  bodyTilt.add(hood);

  // Center racing stripe
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 1.52), stripeMat);
  hoodStripe.position.set(0, 0.815, -1.29);
  hoodStripe.rotation.x = 0.14;
  bodyTilt.add(hoodStripe);

  // Flared fenders (front & rear)
  const fenderGeom = new THREE.BoxGeometry(0.32, 0.40, 1.15);
  for (const sx of [-1, 1]) {
    const ff = new THREE.Mesh(fenderGeom, paintMat);
    ff.position.set(sx * 0.90, 0.62, -1.32);
    ff.castShadow = true;
    bodyTilt.add(ff);

    const rf = new THREE.Mesh(fenderGeom, paintMat);
    rf.position.set(sx * 0.92, 0.66, 1.28);
    rf.castShadow = true;
    bodyTilt.add(rf);

    // Side skirts
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 2.0), carbonMat);
    skirt.position.set(sx * 0.99, 0.27, 0);
    bodyTilt.add(skirt);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.18), paintMat);
    mirror.position.set(sx * 0.98, 0.86, -0.52);
    bodyTilt.add(mirror);
  }

  // Sculpted Cabin Canopy
  const cabinBase = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.46, 1.85), glassMat);
  cabinBase.position.set(0, 0.94, 0.16);
  cabinBase.castShadow = true;
  bodyTilt.add(cabinBase);

  // Windshield rake (front glass slope)
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.42, 0.72), glassMat);
  windshield.position.set(0, 0.92, -0.68);
  windshield.rotation.x = 0.56;
  bodyTilt.add(windshield);

  // Painted Roof Panel + rear fastback deck
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 1.28), paintMat);
  roof.position.set(0, 1.18, 0.14);
  roof.castShadow = true;
  bodyTilt.add(roof);

  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 1.24), stripeMat);
  roofStripe.position.set(0, 1.224, 0.14);
  bodyTilt.add(roofStripe);

  const fastback = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.30, 1.05), paintMat);
  fastback.position.set(0, 0.94, 1.18);
  fastback.rotation.x = -0.34;
  fastback.castShadow = true;
  bodyTilt.add(fastback);

  // Tall Carbon GT Rear Wing
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.06, 0.36), carbonMat);
  wingBlade.position.set(0, 1.14, 1.94);
  wingBlade.rotation.x = -0.10;
  wingBlade.castShadow = true;
  bodyTilt.add(wingBlade);

  for (const sx of [-0.56, 0.56]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.24), carbonMat);
    pylon.position.set(sx, 0.92, 1.88);
    bodyTilt.add(pylon);
  }
  for (const sx of [-1.02, 1.02]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.44), paintMat);
    endplate.position.set(sx, 1.14, 1.94);
    bodyTilt.add(endplate);
  }

  // Rear diffuser + twin exhausts
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.22, 0.22), carbonMat);
  diffuser.position.set(0, 0.29, 2.13);
  bodyTilt.add(diffuser);
  for (const sx of [-0.46, 0.46]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.22, 12), exhaustMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx, 0.30, 2.22);
    bodyTilt.add(pipe);
  }

  // Headlights (front -Z)
  for (const sx of [-0.70, 0.70]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.10), headlightMat);
    hl.position.set(sx, 0.59, -2.10);
    bodyTilt.add(hl);
  }
  // Front air intake grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.20, 0.08), carbonMat);
  grille.position.set(0, 0.38, -2.11);
  bodyTilt.add(grille);

  // Full-width LED tail light bar + twin brake pods (rear +Z)
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.06, 0.06), tailLightMat);
  tailBar.position.set(0, 0.68, 2.14);
  bodyTilt.add(tailBar);
  for (const sx of [-0.70, 0.70]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.08), brakeLightMat);
    pod.position.set(sx, 0.67, 2.15);
    bodyTilt.add(pod);
  }

  // Number decal badge on roof
  if (number) {
    const nc = document.createElement('canvas');
    nc.width = 128;
    nc.height = 128;
    const nctx = nc.getContext('2d');
    nctx.fillStyle = '#ffffff';
    nctx.beginPath();
    nctx.arc(64, 64, 58, 0, Math.PI * 2);
    nctx.fill();
    nctx.fillStyle = '#0f172a';
    nctx.font = '900 66px system-ui, sans-serif';
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.fillText(number, 64, 68);
    const nTex = new THREE.CanvasTexture(nc);
    nTex.colorSpace = THREE.SRGBColorSpace;
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.56),
      new THREE.MeshBasicMaterial({ map: nTex, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    badge.rotation.x = -Math.PI / 2;
    badge.position.set(0, 1.248, 0.14);
    bodyTilt.add(badge);
  }

  // 4 Wheel Assemblies (radius = 0.34m)
  const wheelRadius = 0.34;
  const wheelConfigs = [
    { name: 'fl', x: -0.94, z: -1.34, steer: true },
    { name: 'fr', x: 0.94, z: -1.34, steer: true },
    { name: 'rl', x: -0.96, z: 1.32, steer: false },
    { name: 'rr', x: 0.96, z: 1.32, steer: false }
  ];
  const tireGeom = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.28, 22);
  tireGeom.rotateZ(Math.PI / 2);
  const rimGeom = new THREE.CylinderGeometry(0.22, 0.22, 0.295, 16);
  rimGeom.rotateZ(Math.PI / 2);
  const spokeGeom = new THREE.BoxGeometry(0.31, 0.38, 0.055);
  const discGeom = new THREE.CylinderGeometry(0.18, 0.18, 0.06, 14);
  discGeom.rotateZ(Math.PI / 2);

  const steerPivots = [];
  const spinMeshes = [];

  for (const wc of wheelConfigs) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, wheelRadius, wc.z);
    root.add(pivot);

    // Non-spinning brake caliper
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.12), caliperMat);
    caliper.position.set(wc.x > 0 ? -0.05 : 0.05, 0.06, 0.14);
    pivot.add(caliper);

    const wheelSpin = new THREE.Group();
    pivot.add(wheelSpin);

    const tire = new THREE.Mesh(tireGeom, tireMat);
    tire.castShadow = true;
    wheelSpin.add(tire);

    const rim = new THREE.Mesh(rimGeom, rimMat);
    wheelSpin.add(rim);

    // 5-spoke star appearance (3 crossing bars)
    for (let k = 0; k < 3; k++) {
      const sp = new THREE.Mesh(spokeGeom, rimMat);
      sp.rotation.x = (k * Math.PI) / 3;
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
    updateVisuals({ steerAngle = 0, wheelSpin = 0, pitch = 0, roll = 0, braking = false }) {
      bodyTilt.rotation.x = pitch;
      bodyTilt.rotation.z = roll;
      for (const p of steerPivots) {
        p.rotation.y = steerAngle;
      }
      for (const w of spinMeshes) {
        w.rotation.x = wheelSpin;
      }
      brakeLightMat.emissiveIntensity = braking ? 5.2 : 0.9;
      tailLightMat.emissiveIntensity = braking ? 3.2 : 1.1;
    }
  };
}
