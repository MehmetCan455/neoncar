import * as THREE from 'three';

/**
 * Lightweight pooled skid marks, tire smoke/gravel dust, collision sparks,
 * and finish-line confetti fireworks.
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;

    // Pooled skid mark quads on the asphalt
    this.maxSkids = 260;
    this.skidIndex = 0;
    this.skidGeom = new THREE.PlaneGeometry(0.34, 1.05);
    this.skidGeom.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0c0f,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    this.skids = new THREE.InstancedMesh(this.skidGeom, this.skidMat, this.maxSkids);
    this.skids.frustumCulled = false;
    this._hideAllSkids();
    scene.add(this.skids);

    // Pooled particles (smoke, dust, sparks, confetti)
    this.maxParticles = 220;
    this.particles = [];
    this.pGeom = new THREE.BoxGeometry(0.38, 0.38, 0.38);
    this.pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
    this.pInst = new THREE.InstancedMesh(this.pGeom, this.pMat, this.maxParticles);
    this.pInst.frustumCulled = false;
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();

    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        x: 0, y: -100, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1,
        scale: 1, grow: 1,
        gravity: 0
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.pInst.setMatrixAt(i, this.dummy.matrix);
      this.pInst.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.pInst.instanceMatrix.needsUpdate = true;
    this.pCursor = 0;
    this.skidTimer = 0;
    scene.add(this.pInst);
  }

  _hideAllSkids() {
    const d = new THREE.Object3D();
    d.position.set(0, -100, 0);
    d.scale.setScalar(0.001);
    d.updateMatrix();
    for (let i = 0; i < this.maxSkids; i++) {
      this.skids.setMatrixAt(i, d.matrix);
    }
    this.skids.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this._hideAllSkids();
    for (const p of this.particles) p.active = false;
  }

  _spawnParticle({ x, y, z, vx, vy, vz, life, scale, grow, color, gravity = 0 }) {
    const p = this.particles[this.pCursor];
    this.pCursor = (this.pCursor + 1) % this.maxParticles;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.maxLife = life;
    p.scale = scale; p.grow = grow;
    p.gravity = gravity;
    this.pInst.setColorAt(this.pCursor === 0 ? this.maxParticles - 1 : this.pCursor - 1, this.tmpColor.setHex(color));
    if (this.pInst.instanceColor) this.pInst.instanceColor.needsUpdate = true;
  }

  emitCarEffects(car, dt) {
    this.skidTimer += dt;
    const isGravel = car.surface === 'gravel' && Math.abs(car.speed) > 8;
    const shouldSkid = car.isDrifting || (car.isBraking && Math.abs(car.speed) > 18);

    if (shouldSkid && this.skidTimer > 0.032) {
      this.skidTimer = 0;
      const rx = Math.cos(car.heading);
      const rz = -Math.sin(car.heading);
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);

      for (const side of [-0.94, 0.94]) {
        const sx = car.x + rx * side - fx * 1.28;
        const sz = car.z + rz * side - fz * 1.28;
        this.dummy.position.set(sx, car.y + 0.045, sz);
        this.dummy.rotation.set(0, car.heading, 0);
        this.dummy.scale.set(1, 1, Math.min(2.0, Math.max(0.9, Math.abs(car.speed) * 0.045)));
        this.dummy.updateMatrix();
        this.skids.setMatrixAt(this.skidIndex, this.dummy.matrix);
        this.skidIndex = (this.skidIndex + 1) % this.maxSkids;
        this.skids.instanceMatrix.needsUpdate = true;

        // Tire smoke
        if (Math.random() < 0.7) {
          this._spawnParticle({
            x: sx, y: car.y + 0.25, z: sz,
            vx: (Math.random() - 0.5) * 1.6,
            vy: 1.0 + Math.random() * 1.4,
            vz: (Math.random() - 0.5) * 1.6,
            life: 0.45 + Math.random() * 0.25,
            scale: 0.55,
            grow: 2.2,
            color: 0xe2e8f0
          });
        }
      }
    }

    if (isGravel && Math.random() < 0.6) {
      const rx = Math.cos(car.heading);
      const rz = -Math.sin(car.heading);
      const side = Math.random() > 0.5 ? 0.95 : -0.95;
      this._spawnParticle({
        x: car.x + rx * side,
        y: car.y + 0.22,
        z: car.z + rz * side,
        vx: (Math.random() - 0.5) * 2.5,
        vy: 1.5 + Math.random() * 2.2,
        vz: (Math.random() - 0.5) * 2.5,
        life: 0.55,
        scale: 0.5,
        grow: 1.8,
        color: 0xb6a892,
        gravity: -3.5
      });
    }
  }

  emitSparks(x, y, z, count = 8) {
    for (let i = 0; i < count; i++) {
      this._spawnParticle({
        x, y: y + 0.55, z,
        vx: (Math.random() - 0.5) * 9,
        vy: 2 + Math.random() * 5,
        vz: (Math.random() - 0.5) * 9,
        life: 0.35 + Math.random() * 0.2,
        scale: 0.26,
        grow: 0.2,
        color: i % 2 === 0 ? 0xfacc15 : 0xff7b00,
        gravity: -14
      });
    }
  }

  emitFinishConfetti(x, y, z) {
    const colors = [0xff2a3c, 0x00e5ff, 0xfacc15, 0x22c55e, 0xffffff, 0xa855f7];
    for (let i = 0; i < 65; i++) {
      this._spawnParticle({
        x: x + (Math.random() - 0.5) * 16,
        y: y + 6 + Math.random() * 6,
        z: z + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 12,
        vy: 4 + Math.random() * 10,
        vz: (Math.random() - 0.5) * 12,
        life: 2.2 + Math.random() * 1.4,
        scale: 0.65,
        grow: 0.9,
        color: colors[i % colors.length],
        gravity: -6.5
      });
    }
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      any = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0.001);
      } else {
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const t = 1 - p.life / p.maxLife;
        const sc = p.scale * (1 + (p.grow - 1) * t) * (1 - t * 0.45);
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(t * 4, t * 3, 0);
        this.dummy.scale.setScalar(Math.max(0.01, sc));
      }
      this.dummy.updateMatrix();
      this.pInst.setMatrixAt(i, this.dummy.matrix);
    }
    if (any) this.pInst.instanceMatrix.needsUpdate = true;
  }
}
