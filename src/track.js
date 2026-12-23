import * as THREE from 'three';
import {
  createAsphaltTextures,
  createCurbTexture,
  createCheckeredTexture,
  createFinishBannerTexture,
  createSponsorTexture,
  createBrakeMarkerTexture,
  createChevronTexture,
  createGuardrailTexture,
  createGrassTexture,
  createGravelTexture,
  createGrandstandCrowdTexture,
  createPitFacadeTexture
} from './textures.js';

export const ROAD_HALF_WIDTH = 6.4;     // Tight technical 12.8m asphalt width
export const CURB_WIDTH = 1.2;          // ±6.4m to ±7.6m
export const RUNOFF_OUTER = 10.8;       // gravel/grass shoulder to barrier
export const BARRIER_HALF_WIDTH = 10.8; // metal guardrail position
export const CAR_BARRIER_LIMIT = 9.75;  // car center limit inside barrier

const SAMPLE_COUNT = 1200;

export class Track {
  constructor(scene, renderer) {
    this.scene = scene;
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.group = new THREE.Group();
    scene.add(this.group);

    this.startLights = [];
    this.finishFlags = [];

    // Verified non-intersecting 23-point technical Grand Prix circuit (~3.28 km)
    // Flat home straight (0,0,220) -> (0,0,0) -> (0,0,-235), Turn 1 heavy-braking chicane,
    // uphill/downhill Forest S-bends, 2nd-gear South Hairpin, and Final Bus-Stop Chicane
    const rawPts = [
      // Home straight
      [0, 0, 0],
      [0, 0, -235],
      // Turn 1 Braking Chicane (~340 -> 130 km/h, Left -> Right -> sweeping West)
      [-6, 0, -305],
      [-68, 2, -370],
      [-92, 4, -468],
      [-195, 8, -510],
      // Fast North-West sweeper into Forest S-bends (uphill -> downhill technical esses)
      [-375, 14, -505],
      [-545, 19, -460],
      [-635, 18, -340],  // S-bend entry (left, crest)
      [-555, 15, -205],  // S-bend 1 (flowing right)
      [-665, 11, -60],   // S-bend 2 (flowing left, downhill)
      [-560, 7, 85],     // S-bend 3 (flowing right)
      [-640, 3, 230],    // S-bend 4 (exit left onto West Run)
      // West Run down to South Hairpin
      [-645, 1, 415],
      [-565, 0, 565],
      // Slow 2nd-gear South Hairpin (~95 km/h apex)
      [-505, 0, 620],
      [-445, 0, 565],
      // East Run toward Final Bus-Stop Chicane
      [-385, 2, 430],
      [-265, 3, 355],
      // Final Bus-Stop Chicane (Right -> Left) exiting cleanly onto (0,0,220)
      [-148, 2, 422],
      [-52, 1, 375],
      [-4, 0, 290],
      [0, 0, 220]
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));

    this.curve = new THREE.CatmullRomCurve3(rawPts, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();
    this.samples = [];
    this._buildSamples();

    this._buildRoadAndBarriers();
    this._buildStartFinishGantryAndGrid();
    this._buildTerrain();
    this._buildMountains();
    this._buildTracksideProps();
    this._buildCornerSignage();
  }

  _buildSamples() {
    const worldUp = new THREE.Vector3(0, 1, 0);
    // First pass: positions & tangents at uniform arc-length
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const u = i / SAMPLE_COUNT;
      const pos = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const flatTan = new THREE.Vector3(tangent.x, 0, tangent.z).normalize();
      const right = new THREE.Vector3().crossVectors(flatTan, worldUp).normalize();
      const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
      this.samples.push({
        i,
        u,
        s: u * this.totalLength,
        pos,
        tangent,
        flatTan,
        right,
        up,
        curvature: 0,
        bankAngle: 0
      });
    }

    // Second pass: signed horizontal curvature (positive = turning right)
    const step = 4;
    const ds = (this.totalLength / SAMPLE_COUNT) * (step * 2);
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const prev = this.samples[(i - step + SAMPLE_COUNT) % SAMPLE_COUNT];
      const next = this.samples[(i + step) % SAMPLE_COUNT];
      const cur = this.samples[i];
      const dt = new THREE.Vector3().subVectors(next.flatTan, prev.flatTan);
      const signed = dt.dot(cur.right) / ds;
      cur.curvature = signed;
      // Gentle subtle banking on fast corners (max ~3.5 degrees)
      cur.bankAngle = THREE.MathUtils.clamp(signed * 5.2, -0.06, 0.06);
    }

    // Smooth curvature slightly
    const smoothCurv = new Float32Array(SAMPLE_COUNT);
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      let sum = 0;
      for (let k = -3; k <= 3; k++) {
        sum += this.samples[(i + k + SAMPLE_COUNT) % SAMPLE_COUNT].curvature;
      }
      smoothCurv[i] = sum / 7;
    }
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      this.samples[i].curvature = smoothCurv[i];
    }

    // Spatial bounds for minimap & terrain
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of this.samples) {
      if (s.pos.x < minX) minX = s.pos.x;
      if (s.pos.x > maxX) maxX = s.pos.x;
      if (s.pos.z < minZ) minZ = s.pos.z;
      if (s.pos.z > maxZ) maxZ = s.pos.z;
    }
    this.bounds = { minX, maxX, minZ, maxZ };
  }

  getSampleAtS(s) {
    let wrapped = s % this.totalLength;
    if (wrapped < 0) wrapped += this.totalLength;
    const idx = Math.floor((wrapped / this.totalLength) * SAMPLE_COUNT) % SAMPLE_COUNT;
    return this.samples[idx];
  }

  projectToTrack(x, z, hintIdx = -1) {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIdx >= 0 && hintIdx < SAMPLE_COUNT) {
      const window = 42;
      for (let k = -window; k <= window; k++) {
        const idx = (hintIdx + k + SAMPLE_COUNT) % SAMPLE_COUNT;
        const p = this.samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }

    // Full fallback if far from hint
    if (bestDistSq > 900) {
      for (let i = 0; i < SAMPLE_COUNT; i++) {
        const p = this.samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const s0 = this.samples[bestIdx];
    const sNext = this.samples[(bestIdx + 1) % SAMPLE_COUNT];
    const dx = x - s0.pos.x;
    const dz = z - s0.pos.z;
    const along = dx * s0.flatTan.x + dz * s0.flatTan.z;
    const segLen = this.totalLength / SAMPLE_COUNT;
    const t = THREE.MathUtils.clamp(along / segLen, 0, 1);

    const lateral = dx * s0.right.x + dz * s0.right.z;
    const height = THREE.MathUtils.lerp(s0.pos.y, sNext.pos.y, t);
    let sVal = s0.s + t * segLen;
    if (sVal >= this.totalLength) sVal -= this.totalLength;
    if (sVal < 0) sVal += this.totalLength;

    return {
      s: sVal,
      lateral,
      height,
      tangent: s0.tangent,
      flatTan: s0.flatTan,
      right: s0.right,
      up: s0.up,
      curvature: s0.curvature,
      bankAngle: s0.bankAngle,
      segIdx: bestIdx
    };
  }

  _buildRibbonGeometry(offsetLeft, offsetRight, yOffset, uvRepeatLen, uMin = 0, uMax = 1) {
    const N = SAMPLE_COUNT;
    const positions = new Float32Array((N + 1) * 2 * 3);
    const normals = new Float32Array((N + 1) * 2 * 3);
    const uvs = new Float32Array((N + 1) * 2 * 2);
    const indices = new Uint32Array(N * 6);

    for (let i = 0; i <= N; i++) {
      const s = this.samples[i % N];
      const vCoord = (i / N) * (this.totalLength / uvRepeatLen);

      const lx = s.pos.x + s.right.x * offsetLeft;
      const ly = s.pos.y + yOffset;
      const lz = s.pos.z + s.right.z * offsetLeft;

      const rx = s.pos.x + s.right.x * offsetRight;
      const ry = s.pos.y + yOffset;
      const rz = s.pos.z + s.right.z * offsetRight;

      const vi = i * 2;
      positions[vi * 3] = lx;
      positions[vi * 3 + 1] = ly;
      positions[vi * 3 + 2] = lz;

      positions[(vi + 1) * 3] = rx;
      positions[(vi + 1) * 3 + 1] = ry;
      positions[(vi + 1) * 3 + 2] = rz;

      normals[vi * 3] = s.up.x;
      normals[vi * 3 + 1] = s.up.y;
      normals[vi * 3 + 2] = s.up.z;

      normals[(vi + 1) * 3] = s.up.x;
      normals[(vi + 1) * 3 + 1] = s.up.y;
      normals[(vi + 1) * 3 + 2] = s.up.z;

      uvs[vi * 2] = uMin;
      uvs[vi * 2 + 1] = vCoord;
      uvs[(vi + 1) * 2] = uMax;
      uvs[(vi + 1) * 2 + 1] = vCoord;

      if (i < N) {
        const i0L = vi;
        const i0R = vi + 1;
        const i1L = vi + 2;
        const i1R = vi + 3;
        const ii = i * 6;
        // CCW facing +Y when forward is -Z
        indices[ii] = i0L;
        indices[ii + 1] = i0R;
        indices[ii + 2] = i1L;
        indices[ii + 3] = i0R;
        indices[ii + 4] = i1R;
        indices[ii + 5] = i1L;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    return geom;
  }

  _buildWallRibbon(offset, yBottom, yTop, faceInwardSign) {
    const N = SAMPLE_COUNT;
    const positions = new Float32Array((N + 1) * 2 * 3);
    const normals = new Float32Array((N + 1) * 2 * 3);
    const uvs = new Float32Array((N + 1) * 2 * 2);
    const indices = new Uint32Array(N * 6);

    for (let i = 0; i <= N; i++) {
      const s = this.samples[i % N];
      const uCoord = (i / N) * (this.totalLength / 6);
      const bx = s.pos.x + s.right.x * offset;
      const bz = s.pos.z + s.right.z * offset;

      const vi = i * 2;
      positions[vi * 3] = bx;
      positions[vi * 3 + 1] = s.pos.y + yBottom;
      positions[vi * 3 + 2] = bz;

      positions[(vi + 1) * 3] = bx;
      positions[(vi + 1) * 3 + 1] = s.pos.y + yTop;
      positions[(vi + 1) * 3 + 2] = bz;

      const nx = s.right.x * faceInwardSign;
      const nz = s.right.z * faceInwardSign;
      normals[vi * 3] = nx;
      normals[vi * 3 + 1] = 0;
      normals[vi * 3 + 2] = nz;
      normals[(vi + 1) * 3] = nx;
      normals[(vi + 1) * 3 + 1] = 0;
      normals[(vi + 1) * 3 + 2] = nz;

      uvs[vi * 2] = uCoord;
      uvs[vi * 2 + 1] = 0;
      uvs[(vi + 1) * 2] = uCoord;
      uvs[(vi + 1) * 2 + 1] = 1;

      if (i < N) {
        const i0 = vi;
        const i1 = vi + 1;
        const i2 = vi + 2;
        const i3 = vi + 3;
        const ii = i * 6;
        if (faceInwardSign > 0) {
          indices[ii] = i0; indices[ii + 1] = i1; indices[ii + 2] = i2;
          indices[ii + 3] = i1; indices[ii + 4] = i3; indices[ii + 5] = i2;
        } else {
          indices[ii] = i0; indices[ii + 1] = i2; indices[ii + 2] = i1;
          indices[ii + 3] = i1; indices[ii + 4] = i2; indices[ii + 5] = i3;
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    return geom;
  }

  _buildRoadAndBarriers() {
    // 1. Main asphalt road with aggregate bump map
    const asphalt = createAsphaltTextures(this.maxAnisotropy);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.045,
      roughness: 0.88,
      metalness: 0.08
    });
    const roadGeom = this._buildRibbonGeometry(-ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.02, 16);
    const roadMesh = new THREE.Mesh(roadGeom, roadMat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // 2. FIA red/white rumble curbs
    const curbTex = createCurbTexture(this.maxAnisotropy);
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex,
      roughness: 0.78,
      metalness: 0.02
    });
    const leftCurb = new THREE.Mesh(
      this._buildRibbonGeometry(-ROAD_HALF_WIDTH - CURB_WIDTH, -ROAD_HALF_WIDTH + 0.02, 0.035, 3.6),
      curbMat
    );
    const rightCurb = new THREE.Mesh(
      this._buildRibbonGeometry(ROAD_HALF_WIDTH - 0.02, ROAD_HALF_WIDTH + CURB_WIDTH, 0.035, 3.6),
      curbMat
    );
    leftCurb.receiveShadow = true;
    rightCurb.receiveShadow = true;
    this.group.add(leftCurb, rightCurb);

    // 3. Gravel / runoff shoulders extending slightly under embankment
    const gravelTex = createGravelTexture(this.maxAnisotropy);
    const gravelMat = new THREE.MeshStandardMaterial({
      map: gravelTex,
      roughness: 0.98,
      metalness: 0.0
    });
    const leftRunoff = new THREE.Mesh(
      this._buildRibbonGeometry(-RUNOFF_OUTER - 1.2, -ROAD_HALF_WIDTH - CURB_WIDTH + 0.05, -0.02, 6),
      gravelMat
    );
    const rightRunoff = new THREE.Mesh(
      this._buildRibbonGeometry(ROAD_HALF_WIDTH + CURB_WIDTH - 0.05, RUNOFF_OUTER + 1.2, -0.02, 6),
      gravelMat
    );
    leftRunoff.receiveShadow = true;
    rightRunoff.receiveShadow = true;
    this.group.add(leftRunoff, rightRunoff);

    // Subtle earthen skirt descending from outer runoff to terrain so elevated sections never float
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0x455c35, roughness: 0.98 });
    const buildSkirt = (innerOff, outerOff) => {
      const N = SAMPLE_COUNT;
      const pos = new Float32Array((N + 1) * 2 * 3);
      const idx = new Uint32Array(N * 6);
      for (let i = 0; i <= N; i++) {
        const s = this.samples[i % N];
        const vi = i * 2;
        pos[vi * 3] = s.pos.x + s.right.x * innerOff;
        pos[vi * 3 + 1] = s.pos.y - 0.05;
        pos[vi * 3 + 2] = s.pos.z + s.right.z * innerOff;
        pos[(vi + 1) * 3] = s.pos.x + s.right.x * outerOff;
        pos[(vi + 1) * 3 + 1] = s.pos.y - 6.0;
        pos[(vi + 1) * 3 + 2] = s.pos.z + s.right.z * outerOff;
        if (i < N) {
          const a = vi, b = vi + 1, c = vi + 2, d = vi + 3, ii = i * 6;
          if (innerOff < 0) {
            idx[ii] = a; idx[ii + 1] = c; idx[ii + 2] = b;
            idx[ii + 3] = b; idx[ii + 4] = c; idx[ii + 5] = d;
          } else {
            idx[ii] = a; idx[ii + 1] = b; idx[ii + 2] = c;
            idx[ii + 3] = b; idx[ii + 4] = d; idx[ii + 5] = c;
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeVertexNormals();
      return new THREE.Mesh(g, skirtMat);
    };
    this.group.add(buildSkirt(-RUNOFF_OUTER - 0.5, -RUNOFF_OUTER - 12));
    this.group.add(buildSkirt(RUNOFF_OUTER + 0.5, RUNOFF_OUTER + 12));

    // 4. Armco corrugated metal guardrails
    const railTex = createGuardrailTexture(this.maxAnisotropy);
    const railMat = new THREE.MeshStandardMaterial({
      map: railTex,
      roughness: 0.42,
      metalness: 0.65,
      side: THREE.DoubleSide
    });
    const leftRail = new THREE.Mesh(this._buildWallRibbon(-BARRIER_HALF_WIDTH, 0.35, 1.05, 1), railMat);
    const rightRail = new THREE.Mesh(this._buildWallRibbon(BARRIER_HALF_WIDTH, 0.35, 1.05, -1), railMat);
    leftRail.castShadow = false;
    leftRail.receiveShadow = true;
    rightRail.receiveShadow = true;
    this.group.add(leftRail, rightRail);

    // Rail posts (InstancedMesh for performance)
    const postCount = Math.floor(SAMPLE_COUNT / 4) * 2;
    const postGeom = new THREE.BoxGeometry(0.16, 1.15, 0.16);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.6, roughness: 0.5 });
    const postInst = new THREE.InstancedMesh(postGeom, postMat, postCount);
    const dummy = new THREE.Object3D();
    let pi = 0;
    for (let i = 0; i < SAMPLE_COUNT; i += 4) {
      const s = this.samples[i];
      for (const side of [-1, 1]) {
        dummy.position.set(
          s.pos.x + s.right.x * side * (BARRIER_HALF_WIDTH + 0.16),
          s.pos.y + 0.5,
          s.pos.z + s.right.z * side * (BARRIER_HALF_WIDTH + 0.16)
        );
        dummy.lookAt(dummy.position.x + s.flatTan.x, dummy.position.y, dummy.position.z + s.flatTan.z);
        dummy.updateMatrix();
        postInst.setMatrixAt(pi++, dummy.matrix);
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    this.group.add(postInst);

    // 5. Trackside sponsor boards along outer barrier
    const sponsors = [
      createSponsorTexture('APEX GT', '#0f172a', '#ff2a3c'),
      createSponsorTexture('VELOCE', '#1e1b4b', '#00e5ff'),
      createSponsorTexture('TURBO TECH', '#18181b', '#facc15'),
      createSponsorTexture('AERO CARBON', '#0c4a6e', '#38bdf8'),
      createSponsorTexture('NITROX', '#450a0a', '#fb923c')
    ];
    const boardGeom = new THREE.PlaneGeometry(14, 1.55);
    const boardMats = sponsors.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide }));
    let bi = 0;
    for (let i = 8; i < SAMPLE_COUNT; i += 24) {
      const s = this.samples[i];
      const side = Math.abs(s.curvature) > 0.002 ? -Math.sign(s.curvature) : (bi % 2 === 0 ? 1 : -1);
      const mesh = new THREE.Mesh(boardGeom, boardMats[bi % boardMats.length]);
      mesh.position.set(
        s.pos.x + s.right.x * side * (BARRIER_HALF_WIDTH + 0.35),
        s.pos.y + 1.55,
        s.pos.z + s.right.z * side * (BARRIER_HALF_WIDTH + 0.35)
      );
      // Face toward track centerline
      mesh.lookAt(s.pos.x, s.pos.y + 1.55, s.pos.z);
      this.group.add(mesh);
      bi++;
    }
  }

  _buildStartFinishGantryAndGrid() {
    const startSample = this.samples[0];
    const gantry = new THREE.Group();
    gantry.position.copy(startSample.pos);
    // Local -Z matches start tangent
    const angle = Math.atan2(-startSample.flatTan.x, -startSample.flatTan.z);
    gantry.rotation.y = angle;
    this.group.add(gantry);

    // Checkered Finish Line across asphalt at s = 0
    const checkerTex = createCheckeredTexture(16, 4, this.maxAnisotropy);
    const lineMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const finishStrip = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, 4.2), lineMat);
    finishStrip.rotation.x = -Math.PI / 2;
    finishStrip.position.set(0, 0.045, 0);
    finishStrip.receiveShadow = true;
    gantry.add(finishStrip);

    // White start-line border strip
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.7 });
    const leadLine = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, 0.45), stripeMat);
    leadLine.rotation.x = -Math.PI / 2;
    leadLine.position.set(0, 0.048, -2.35);
    gantry.add(leadLine);

    // Painted starting grid boxes (P1–P6 behind s = 0 along +Z)
    const boxMat = new THREE.MeshStandardMaterial({
      color: 0xf0f4f8,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });
    for (let slot = 0; slot < 6; slot++) {
      const side = slot % 2 === 0 ? -3.0 : 3.0;
      const zBack = 9.0 + slot * 6.8;
      // Front bar & side ticks
      const front = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.25), boxMat);
      front.rotation.x = -Math.PI / 2;
      front.position.set(side, 0.042, zBack - 2.2);
      gantry.add(front);
      for (const sx of [-1.25, 1.25]) {
        const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.7), boxMat);
        tick.rotation.x = -Math.PI / 2;
        tick.position.set(side + sx, 0.042, zBack - 1.35);
        gantry.add(tick);
      }
    }

    // Steel truss gantry pillars
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x202630, metalness: 0.72, roughness: 0.34 });
    const redAccent = new THREE.MeshStandardMaterial({ color: 0xff2a3c, metalness: 0.35, roughness: 0.4 });
    const span = BARRIER_HALF_WIDTH * 2 + 2.2;
    for (const side of [-1, 1]) {
      const px = side * (BARRIER_HALF_WIDTH + 1.0);
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 10.6, 1.3), steelMat);
      pillar.position.set(px, 5.3, 0);
      pillar.castShadow = true;
      gantry.add(pillar);

      const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.0, 2.2), redAccent);
      base.position.set(px, 0.5, 0);
      gantry.add(base);

      // Flagpole + checkered finish flag atop each side
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.4, 8), steelMat);
      pole.position.set(px, 12.6, 0);
      gantry.add(pole);
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(2.8, 1.6, 6, 2),
        new THREE.MeshStandardMaterial({ map: checkerTex, side: THREE.DoubleSide, roughness: 0.7 })
      );
      flag.position.set(px + side * 1.4, 13.8, 0);
      gantry.add(flag);
      this.finishFlags.push(flag);
    }

    // Crossbeam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 2.7, 1.45), steelMat);
    beam.position.set(0, 9.6, 0);
    beam.castShadow = true;
    gantry.add(beam);

    // Overhead FINISH banners (front & back so visible from both approaches!)
    const bannerTex = createFinishBannerTexture();
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.42,
      emissive: 0x222936,
      emissiveMap: bannerTex,
      emissiveIntensity: 0.25
    });
    const frontBanner = new THREE.Mesh(new THREE.PlaneGeometry(span - 3.6, 2.45), bannerMat);
    frontBanner.position.set(0, 9.6, 0.76);
    gantry.add(frontBanner);

    const backBanner = new THREE.Mesh(new THREE.PlaneGeometry(span - 3.6, 2.45), bannerMat);
    backBanner.position.set(0, 9.6, -0.76);
    backBanner.rotation.y = Math.PI;
    gantry.add(backBanner);

    // 5 F1-style starting light pods underneath the crossbeam
    const podGroup = new THREE.Group();
    podGroup.position.set(0, 7.65, 0.55);
    gantry.add(podGroup);
    for (let i = 0; i < 5; i++) {
      const lx = (i - 2) * 1.65;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.3, 0.65), steelMat);
      housing.position.set(lx, 0, 0);
      podGroup.add(housing);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0x220505,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.2
      });
      const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), bulbMat);
      bulb.position.set(lx, 0, 0.34);
      podGroup.add(bulb);
      this.startLights.push(bulbMat);
    }

    // Two overhead sponsor bridges on the far half of the circuit
    const bridgeTexs = [
      createSponsorTexture('VELOCE GP', '#0f172a', '#00e5ff'),
      createSponsorTexture('TURBO TECH', '#18181b', '#ff2a3c')
    ];
    [293, 638].forEach((idx, b) => {
      const s = this.samples[idx];
      const bg = new THREE.Group();
      bg.position.copy(s.pos);
      bg.rotation.y = Math.atan2(-s.flatTan.x, -s.flatTan.z);
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.85, 8.8, 0.95), steelMat);
        p.position.set(side * (BARRIER_HALF_WIDTH + 0.9), 4.4, 0);
        p.castShadow = true;
        bg.add(p);
      }
      const bSpan = BARRIER_HALF_WIDTH * 2 + 2.0;
      const top = new THREE.Mesh(new THREE.BoxGeometry(bSpan, 2.0, 1.15), steelMat);
      top.position.set(0, 8.3, 0);
      bg.add(top);
      const bm = new THREE.MeshStandardMaterial({ map: bridgeTexs[b], roughness: 0.5 });
      const fPlane = new THREE.Mesh(new THREE.PlaneGeometry(bSpan - 2.6, 1.8), bm);
      fPlane.position.set(0, 8.3, 0.6);
      bg.add(fPlane);
      const bPlane = new THREE.Mesh(new THREE.PlaneGeometry(bSpan - 2.6, 1.8), bm);
      bPlane.position.set(0, 8.3, -0.6);
      bPlane.rotation.y = Math.PI;
      bg.add(bPlane);
      this.group.add(bg);
    });
  }

  setStartLights(mode) {
    // mode: 'off' | 1..5 (red lights lit) | 'go' (all green)
    for (let i = 0; i < this.startLights.length; i++) {
      const m = this.startLights[i];
      if (mode === 'go') {
        m.color.setHex(0x22ff66);
        m.emissive.setHex(0x00ff55);
        m.emissiveIntensity = 3.2;
      } else if (typeof mode === 'number' && i < mode) {
        m.color.setHex(0xff2222);
        m.emissive.setHex(0xff1111);
        m.emissiveIntensity = 3.4;
      } else {
        m.color.setHex(0x241010);
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  }

  animateProps(time) {
    for (let i = 0; i < this.finishFlags.length; i++) {
      const flag = this.finishFlags[i];
      flag.rotation.y = Math.sin(time * 3.8 + i) * 0.14;
    }
  }

  _buildTerrain() {
    // Coarse track sample list for fast terrain corridor carving
    const stride = 6;
    const coarse = [];
    for (let i = 0; i < SAMPLE_COUNT; i += stride) {
      coarse.push(this.samples[i].pos);
    }

    const size = 2400;
    const segs = 136;
    const geom = new THREE.PlaneGeometry(size, size, segs, segs);
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) - 290; // center over track
      const z = pos.getZ(i) + 60;
      pos.setX(i, x);
      pos.setZ(i, z);

      // Gentle rolling hills away from circuit
      let h =
        Math.sin(x * 0.0042) * Math.cos(z * 0.0038) * 14 +
        Math.sin(x * 0.011 + 1.2) * Math.sin(z * 0.009) * 5 -
        2.4;

      // Nearest track distance
      let minD2 = Infinity;
      let nearestY = 0;
      for (let k = 0; k < coarse.length; k++) {
        const tp = coarse[k];
        const dx = x - tp.x;
        const dz = z - tp.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD2) {
          minD2 = d2;
          nearestY = tp.y;
        }
      }
      const dist = Math.sqrt(minD2);

      // Guarantee terrain stays well BELOW road corridor (no Z-fighting or poke-through ever!)
      if (dist < 24) {
        h = Math.min(h, nearestY - 1.5);
      } else if (dist < 75) {
        const t = (dist - 24) / 51;
        const smooth = t * t * (3 - 2 * t);
        const carved = Math.min(h, nearestY - 1.5);
        h = THREE.MathUtils.lerp(carved, h, smooth);
      }

      // Push outer rim softly up into foothills
      const edgeDist = Math.hypot(x + 290, z - 60);
      if (edgeDist > 800) {
        h += ((edgeDist - 800) / 400) * 32;
      }
      pos.setY(i, h);
    }
    geom.computeVertexNormals();

    const grassTex = createGrassTexture(this.maxAnisotropy);
    const mat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.96,
      metalness: 0.0
    });
    const terrain = new THREE.Mesh(geom, mat);
    terrain.receiveShadow = true;
    this.group.add(terrain);
  }

  _buildMountains() {
    // Continuous sculpted FBM Alpine mountain range with smooth vertex colors
    const innerR = 880;
    const outerR = 1680;
    const radialSegs = 160;
    const ringSegs = 14;
    const centerX = -290;
    const centerZ = 60;

    const verts = [];
    const colors = [];
    const indices = [];

    const colPine = new THREE.Color(0x2d4a2b);
    const colScree = new THREE.Color(0x525e4a);
    const colRock = new THREE.Color(0x5d6673);
    const colSnow = new THREE.Color(0xeef4fb);
    const tmpCol = new THREE.Color();

    for (let rIdx = 0; rIdx <= ringSegs; rIdx++) {
      const rt = rIdx / ringSegs; // 0 = inner foot, 1 = outer edge
      const radius = THREE.MathUtils.lerp(innerR, outerR, rt);
      // Bell-curve ridge profile: smooth rise from valley floor to jagged peaks
      const envelope = Math.sin(rt * Math.PI);

      for (let aIdx = 0; aIdx <= radialSegs; aIdx++) {
        const at = aIdx / radialSegs;
        const angle = at * Math.PI * 2;

        // Deterministic multi-octave FBM ridge noise (seamless around circle)
        const n1 = Math.sin(angle * 5.0 + 0.6) * 0.5 + 0.5;
        const n2 = Math.sin(angle * 11.0 + rt * 4.5 + 1.4) * 0.5 + 0.5;
        const n3 = Math.cos(angle * 23.0 - rt * 7.2 + 2.1) * 0.5 + 0.5;
        const n4 = Math.sin(angle * 41.0 + rt * 11.0) * 0.5 + 0.5;

        const ridge = Math.pow(n1 * 0.45 + n2 * 0.30 + n3 * 0.16 + n4 * 0.09, 1.35);
        const crestSharp = 1.0 - Math.abs(Math.sin(angle * 9.0 + rt * 3.0)) * 0.35;
        const h = -6 + envelope * (65 + ridge * 245 * crestSharp);

        const x = centerX + Math.cos(angle) * radius;
        const z = centerZ + Math.sin(angle) * radius;
        verts.push(x, h, z);

        // Elevation + noise blended alpine biome coloring
        const snowLine = 118 + (n2 - 0.5) * 38;
        if (h < 22) {
          tmpCol.copy(colPine).lerp(colScree, THREE.MathUtils.clamp((h - 4) / 20, 0, 1));
        } else if (h < snowLine) {
          tmpCol.copy(colScree).lerp(colRock, THREE.MathUtils.clamp((h - 22) / 55, 0, 1));
        } else {
          tmpCol.copy(colRock).lerp(colSnow, THREE.MathUtils.clamp((h - snowLine) / 38, 0, 1));
        }
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }

    const rowStride = radialSegs + 1;
    for (let rIdx = 0; rIdx < ringSegs; rIdx++) {
      for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
        const a = rIdx * rowStride + aIdx;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    const mountainMesh = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
        side: THREE.DoubleSide
      })
    );
    this.group.add(mountainMesh);
  }

  _buildTracksideProps() {
    // 1. Realistic Textured Grandstands along the home straight
    const crowdTex = createGrandstandCrowdTexture(this.maxAnisotropy);
    const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.88, metalness: 0.04 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.88 });
    const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x1a202c, roughness: 0.38, metalness: 0.68 });
    const accentRedMat = new THREE.MeshStandardMaterial({ color: 0xff2a3c, roughness: 0.42, metalness: 0.3 });
    const floodMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });

    const buildGrandstand = (x, y, z, rotY, len = 68) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rotY;

      // Solid concrete rear & side structural shell
      const base = new THREE.Mesh(new THREE.BoxGeometry(12.5, 3.2, len), concreteMat);
      base.position.set(6.2, 1.6, 0);
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      // Sloped seating bowl facing the track (-X) with detailed crowd texture
      const bowl = new THREE.Mesh(new THREE.PlaneGeometry(len, 12.8), crowdMat);
      bowl.rotation.y = -Math.PI / 2;
      bowl.rotation.order = 'YXZ';
      bowl.rotation.x = -0.68;
      bowl.position.set(3.8, 5.2, 0);
      bowl.receiveShadow = true;
      g.add(bowl);

      // Back enclosure wall
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9.6, len), concreteMat);
      backWall.position.set(11.6, 4.8, 0);
      backWall.castShadow = true;
      g.add(backWall);

      // Angled cantilevered roof truss
      const roof = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.55, len + 2.4), darkSteelMat);
      roof.position.set(5.4, 11.4, 0);
      roof.rotation.z = 0.08;
      roof.castShadow = true;
      g.add(roof);

      const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, len + 2.4), accentRedMat);
      fascia.position.set(-2.1, 10.6, 0);
      g.add(fascia);

      // Stadium floodlight strip beneath canopy lip
      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, len * 0.85), floodMat);
      lightBar.position.set(-1.3, 10.3, 0);
      g.add(lightBar);

      // Support steel ribs
      for (let c = -2; c <= 2; c++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11.2, 0.65), darkSteelMat);
        rib.position.set(11.2, 5.6, c * (len * 0.23));
        g.add(rib);
      }
      this.group.add(g);
    };

    buildGrandstand(21, 0, -25, 0, 74);
    buildGrandstand(21, 0, -118, 0, 62);
    buildGrandstand(21, 0, 65, 0, 56);

    // 2. Architectural Pit Garage Complex with textured bays & glowing interiors
    const pitFacadeTex = createPitFacadeTexture(this.maxAnisotropy);
    const pit = new THREE.Group();
    pit.position.set(-23, 0, -28);
    const pitShell = new THREE.Mesh(
      new THREE.BoxGeometry(14, 9.2, 128),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72 })
    );
    pitShell.position.y = 4.6;
    pitShell.castShadow = true;
    pitShell.receiveShadow = true;
    pit.add(pitShell);

    const facade = new THREE.Mesh(
      new THREE.PlaneGeometry(128, 9.2),
      new THREE.MeshStandardMaterial({ map: pitFacadeTex, roughness: 0.45, metalness: 0.22 })
    );
    facade.position.set(7.04, 4.6, 0);
    facade.rotation.y = Math.PI / 2;
    pit.add(facade);

    const overhang = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.45, 130), darkSteelMat);
    overhang.position.set(8.6, 4.55, 0);
    overhang.castShadow = true;
    pit.add(overhang);

    const pitTrim = new THREE.Mesh(new THREE.BoxGeometry(14.8, 1.1, 130), darkSteelMat);
    pitTrim.position.y = 9.5;
    pit.add(pitTrim);
    this.group.add(pit);

    // 3. Multi-story Race Control Tower overlooking the Finish Line
    const tower = new THREE.Group();
    tower.position.set(-22, 0, 48);
    const towerCore = new THREE.Mesh(new THREE.BoxGeometry(11, 22, 14), concreteMat);
    towerCore.position.y = 11;
    towerCore.castShadow = true;
    tower.add(towerCore);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f2744,
      metalness: 0.88,
      roughness: 0.08,
      clearcoat: 1.0
    });
    for (let fl = 0; fl < 3; fl++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(13.8, 3.2, 16.5), glassMat);
      box.position.set(1.2, 11 + fl * 4.5, 0);
      tower.add(box);
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.65, 17.2), darkSteelMat);
      ledge.position.set(1.2, 9.2 + fl * 4.5, 0);
      tower.add(ledge);
    }
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 16.5), accentRedMat);
    beacon.position.set(6.8, 22.4, 0);
    tower.add(beacon);
    this.group.add(tower);

    // 4. Trackside Stadium Light Towers
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff5dc });
    for (let i = 0; i < 6; i++) {
      const z = -220 + i * 76;
      const side = i % 2 === 0 ? 1 : -1;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.36, 20, 8), darkSteelMat);
      pole.position.set(side * 16.0, 10.0, z);
      this.group.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.9, 1.8), darkSteelMat);
      head.position.set(side * 14.5, 20.0, z);
      this.group.add(head);
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.65), lampMat);
      lamp.position.set(side * 14.5, 19.52, z);
      lamp.rotation.x = Math.PI / 2;
      this.group.add(lamp);
    }

    // 5. Red & White Tire Barrier Stacks along sharp braking corners
    const tireStackGeom = new THREE.CylinderGeometry(0.58, 0.58, 1.15, 12);
    const tireStackPositions = [];
    for (let i = 0; i < SAMPLE_COUNT; i += 2) {
      const s = this.samples[i];
      if (Math.abs(s.curvature) > 0.0072) {
        const outSide = -Math.sign(s.curvature);
        tireStackPositions.push({
          x: s.pos.x + s.right.x * outSide * (BARRIER_HALF_WIDTH - 0.55),
          y: s.pos.y + 0.58,
          z: s.pos.z + s.right.z * outSide * (BARRIER_HALF_WIDTH - 0.55),
          red: Math.floor(i / 2) % 2 === 0
        });
      }
    }
    if (tireStackPositions.length > 0) {
      const tireInst = new THREE.InstancedMesh(
        tireStackGeom,
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 }),
        tireStackPositions.length
      );
      const td = new THREE.Object3D();
      const cRed = new THREE.Color(0xdc2626);
      const cWhite = new THREE.Color(0xf1f5f9);
      tireStackPositions.forEach((tp, idx) => {
        td.position.set(tp.x, tp.y, tp.z);
        td.rotation.set(0, 0, 0);
        td.scale.setScalar(1);
        td.updateMatrix();
        tireInst.setMatrixAt(idx, td.matrix);
        tireInst.setColorAt(idx, tp.red ? cRed : cWhite);
      });
      tireInst.instanceMatrix.needsUpdate = true;
      if (tireInst.instanceColor) tireInst.instanceColor.needsUpdate = true;
      this.group.add(tireInst);
    }

    // 6. Multi-tiered Natural Conifer Trees with subtle green hue variation
    const treePositions = [];
    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const minX = this.bounds.minX - 240;
    const maxX = this.bounds.maxX + 240;
    const minZ = this.bounds.minZ - 240;
    const maxZ = this.bounds.maxZ + 240;

    for (let tries = 0; tries < 2800 && treePositions.length < 420; tries++) {
      const x = minX + rand() * (maxX - minX);
      const z = minZ + rand() * (maxZ - minZ);
      if (x > -48 && x < 48 && z > -175 && z < 115) continue;

      let minD2 = Infinity;
      let ny = 0;
      for (let i = 0; i < SAMPLE_COUNT; i += 8) {
        const tp = this.samples[i].pos;
        const dx = x - tp.x;
        const dz = z - tp.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD2) {
          minD2 = d2;
          ny = tp.y;
        }
      }
      if (minD2 < 23 * 23) continue;
      if (minD2 > 240 * 240 && rand() > 0.35) continue;

      treePositions.push({
        x, y: ny - 0.5, z,
        s: 0.78 + rand() * 0.95,
        rot: rand() * Math.PI * 2,
        hueShift: rand()
      });
    }

    const trunkGeom = new THREE.CylinderGeometry(0.28, 0.45, 3.6, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3528, roughness: 0.95 });
    const tier1Geom = new THREE.ConeGeometry(3.0, 5.2, 8);
    const tier2Geom = new THREE.ConeGeometry(2.3, 4.8, 8);
    const tier3Geom = new THREE.ConeGeometry(1.5, 4.2, 8);
    const folMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });

    const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, treePositions.length);
    const t1 = new THREE.InstancedMesh(tier1Geom, folMat, treePositions.length);
    const t2 = new THREE.InstancedMesh(tier2Geom, folMat, treePositions.length);
    const t3 = new THREE.InstancedMesh(tier3Geom, folMat, treePositions.length);
    const dummy = new THREE.Object3D();
    const folCol = new THREE.Color();

    treePositions.forEach((t, i) => {
      dummy.position.set(t.x, t.y + 1.8 * t.s, t.z);
      dummy.scale.setScalar(t.s);
      dummy.rotation.set(0, t.rot, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, t.y + 4.4 * t.s, t.z);
      dummy.updateMatrix();
      t1.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, t.y + 7.2 * t.s, t.z);
      dummy.rotation.set(0, t.rot + 0.5, 0);
      dummy.updateMatrix();
      t2.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, t.y + 9.6 * t.s, t.z);
      dummy.rotation.set(0, t.rot + 1.0, 0);
      dummy.updateMatrix();
      t3.setMatrixAt(i, dummy.matrix);

      // Rich varied pine/cypress greens
      folCol.setHSL(0.28 + t.hueShift * 0.08, 0.34 + t.hueShift * 0.14, 0.21 + t.hueShift * 0.09);
      t1.setColorAt(i, folCol);
      folCol.offsetHSL(0, 0, 0.03);
      t2.setColorAt(i, folCol);
      folCol.offsetHSL(0, 0, 0.03);
      t3.setColorAt(i, folCol);
    });
    trunks.instanceMatrix.needsUpdate = true;
    t1.instanceMatrix.needsUpdate = true;
    t2.instanceMatrix.needsUpdate = true;
    t3.instanceMatrix.needsUpdate = true;
    if (t1.instanceColor) t1.instanceColor.needsUpdate = true;
    if (t2.instanceColor) t2.instanceColor.needsUpdate = true;
    if (t3.instanceColor) t3.instanceColor.needsUpdate = true;
    this.group.add(trunks, t1, t2, t3);
  }

  _buildCornerSignage() {
    const chevTex = createChevronTexture();
    const chevMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.55, side: THREE.DoubleSide });
    const chevGeom = new THREE.PlaneGeometry(2.2, 1.5);
    const markerTexs = {
      150: createBrakeMarkerTexture(150),
      100: createBrakeMarkerTexture(100),
      50: createBrakeMarkerTexture(50)
    };
    const markerGeom = new THREE.PlaneGeometry(1.3, 1.6);

    let lastMarkerIdx = -100;
    for (let i = 0; i < SAMPLE_COUNT; i += 6) {
      const s = this.samples[i];
      const absC = Math.abs(s.curvature);

      // Yellow chevron boards on outside of sharp corners
      if (absC > 0.0065) {
        const outSide = -Math.sign(s.curvature);
        const sign = new THREE.Mesh(chevGeom, chevMat);
        sign.position.set(
          s.pos.x + s.right.x * outSide * (BARRIER_HALF_WIDTH + 0.65),
          s.pos.y + 2.0,
          s.pos.z + s.right.z * outSide * (BARRIER_HALF_WIDTH + 0.65)
        );
        sign.lookAt(s.pos.x - s.flatTan.x * 12, s.pos.y + 2.0, s.pos.z - s.flatTan.z * 12);
        // Flip arrow if turning left
        if (s.curvature < 0) sign.scale.x = -1;
        this.group.add(sign);

        // Place 150 / 100 / 50m brake markers ahead of corner entry
        const prevC = Math.abs(this.samples[(i - 12 + SAMPLE_COUNT) % SAMPLE_COUNT].curvature);
        if (prevC < 0.0045 && i - lastMarkerIdx > 85) {
          lastMarkerIdx = i;
          const mSide = outSide;
          for (const dist of [150, 100, 50]) {
            const ms = this.getSampleAtS(s.s - dist);
            const mat = new THREE.MeshStandardMaterial({ map: markerTexs[dist], roughness: 0.6, side: THREE.DoubleSide });
            const board = new THREE.Mesh(markerGeom, mat);
            board.position.set(
              ms.pos.x + ms.right.x * mSide * (BARRIER_HALF_WIDTH + 0.75),
              ms.pos.y + 2.1,
              ms.pos.z + ms.right.z * mSide * (BARRIER_HALF_WIDTH + 0.75)
            );
            board.lookAt(ms.pos.x - ms.flatTan.x * 20, ms.pos.y + 2.1, ms.pos.z - ms.flatTan.z * 20);
            this.group.add(board);
          }
        }
      }
    }
  }
}
