/**
 * Live 2D track minimap rendered onto a small crisp canvas.
 */
export class Minimap {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.w = canvas.width;
    this.h = canvas.height;

    const { minX, maxX, minZ, maxZ } = track.bounds;
    const pad = 16;
    const rangeX = maxX - minX;
    const rangeZ = maxZ - minZ;
    const scale = Math.min((this.w - pad * 2) / rangeX, (this.h - pad * 2) / rangeZ);
    const ox = (this.w - rangeX * scale) * 0.5;
    const oz = (this.h - rangeZ * scale) * 0.5;

    this.mapX = (x) => ox + (x - minX) * scale;
    this.mapY = (z) => oz + (z - minZ) * scale;

    // Pre-sample polyline
    this.points = [];
    for (let i = 0; i < track.samples.length; i += 6) {
      const p = track.samples[i].pos;
      this.points.push([this.mapX(p.x), this.mapY(p.z)]);
    }
  }

  render(cars) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    // Track outline
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    this.points.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.88)';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Checkered Finish line marker
    const s0 = this.track.samples[0];
    const fx = this.mapX(s0.pos.x);
    const fy = this.mapY(s0.pos.z);
    ctx.fillStyle = '#ff2a3c';
    ctx.fillRect(fx - 7, fy - 2.5, 14, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(fx - 3.5, fy - 2.5, 7, 5);

    // AI cars first
    for (const c of cars) {
      if (c.isPlayer) continue;
      ctx.beginPath();
      ctx.arc(this.mapX(c.x), this.mapY(c.z), 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#' + c.carMesh.paintMat.color.getHexString();
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();
    }

    // Player car directional arrow
    const p = cars.find((c) => c.isPlayer);
    if (p) {
      const px = this.mapX(p.x);
      const py = this.mapY(p.z);
      ctx.translate(px, py);
      // Heading 0 -> pointing -Z (up on minimap)
      ctx.rotate(-p.heading);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fillStyle = '#00e5ff';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#0b1120';
      ctx.stroke();
    }
    ctx.restore();
  }
}
