import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTexture(canvas, { repeatX = 1, repeatY = 1, srgb = true, anisotropy = 8, wrapX = THREE.RepeatWrapping, wrapY = THREE.RepeatWrapping } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapX;
  tex.wrapT = wrapY;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function makeRng(seedStart) {
  let seed = seedStart;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function createAsphaltTextures(maxAnisotropy = 8) {
  const w = 512;
  const h = 512;
  const colorCanvas = makeCanvas(w, h);
  const ctx = colorCanvas.getContext('2d');
  const roughCanvas = makeCanvas(w, h);
  const rctx = roughCanvas.getContext('2d');
  const bumpCanvas = makeCanvas(w, h);
  const bctx = bumpCanvas.getContext('2d');

  // Rich charcoal tarmac base
  ctx.fillStyle = '#25282e';
  ctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  // Subtle weathered racing-line darkening & slightly glossier rubber polish
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(14,16,20,0.48)');
  grad.addColorStop(0.11, 'rgba(14,16,20,0.0)');
  grad.addColorStop(0.30, 'rgba(10,11,14,0.28)');
  grad.addColorStop(0.50, 'rgba(42,46,54,0.06)');
  grad.addColorStop(0.70, 'rgba(10,11,14,0.28)');
  grad.addColorStop(0.89, 'rgba(14,16,20,0.0)');
  grad.addColorStop(1.0, 'rgba(14,16,20,0.48)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rand = makeRng(1337);

  // Subtle tarmac patch variations
  for (let i = 0; i < 10; i++) {
    const px = 40 + rand() * (w - 80);
    const py = rand() * h;
    const pw = 36 + rand() * 90;
    const ph = 42 + rand() * 140;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(15,17,21,0.12)' : 'rgba(65,70,78,0.08)';
    ctx.fillRect(px - pw * 0.5, py - ph * 0.5, pw, ph);
  }

  // Dense mineral aggregate speckle (color + roughness + bump)
  for (let i = 0; i < 36000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 28 + Math.floor(rand() * 44);
    const sz = rand() > 0.86 ? 2 : 1;
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, sz, sz);

    const rv = 152 + Math.floor(rand() * 88);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, sz, sz);

    const bv = 92 + Math.floor(rand() * 96);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, sz, sz);
  }

  // Rubber tire tracks & braking marbles
  for (let i = 0; i < 26; i++) {
    const x = 86 + rand() * 340;
    const width = 3 + rand() * 13;
    ctx.fillStyle = `rgba(8,9,11,${0.08 + rand() * 0.09})`;
    ctx.fillRect(x, 0, width, h);
    rctx.fillStyle = 'rgba(102,102,102,0.3)';
    rctx.fillRect(x, 0, width, h);
  }

  // Crisp FIA white track-limit edge lines
  ctx.fillStyle = '#eceff2';
  ctx.fillRect(14, 0, 12, h);
  ctx.fillRect(w - 26, 0, 12, h);
  for (let i = 0; i < 550; i++) {
    ctx.fillStyle = `rgba(34,36,40,${rand() * 0.3})`;
    ctx.fillRect(14 + rand() * 12, rand() * h, 2, 2);
    ctx.fillRect(w - 26 + rand() * 12, rand() * h, 2, 2);
  }

  // Subtle worn dashed centerline
  ctx.fillStyle = 'rgba(232, 236, 240, 0.42)';
  ctx.fillRect(w / 2 - 3.5, 44, 7, 118);
  ctx.fillRect(w / 2 - 3.5, 300, 7, 118);

  return {
    map: finalizeTexture(colorCanvas, { anisotropy: maxAnisotropy, srgb: true }),
    roughnessMap: finalizeTexture(roughCanvas, { anisotropy: maxAnisotropy, srgb: false }),
    bumpMap: finalizeTexture(bumpCanvas, { anisotropy: maxAnisotropy, srgb: false })
  };
}

export function createCarbonTexture(maxAnisotropy = 8) {
  const s = 64;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#15181e';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 8) {
    for (let x = 0; x < s; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = alt ? '#232833' : '#101318';
      ctx.fillRect(x, y, 4, 4);
      ctx.fillStyle = alt ? '#181c24' : '#2c3240';
      ctx.fillRect(x + 4, y + 4, 4, 4);
    }
  }
  return finalizeTexture(c, { repeatX: 6, repeatY: 6, anisotropy: maxAnisotropy, srgb: true });
}

export function createTireSidewallTexture(maxAnisotropy = 8) {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const cx = s / 2;
  const cy = s / 2;

  ctx.fillStyle = '#121316';
  ctx.fillRect(0, 0, s, s);

  // Subtle concentric rubber sheen rings
  for (let r = 80; r < 126; r += 2) {
    ctx.strokeStyle = r % 4 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Crisp red motorsport rim pinstripe
  ctx.strokeStyle = '#ff2a3c';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.stroke();

  // White sidewall tire lettering
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.font = '900 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels = ['VELOCE GT', 'RACING SLICK'];
  labels.forEach((txt, idx) => {
    const baseAngle = idx * Math.PI;
    for (let i = 0; i < txt.length; i++) {
      const a = baseAngle + (i - (txt.length - 1) / 2) * 0.145;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 106, cy + Math.sin(a) * 106);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillText(txt[i], 0, 0);
      ctx.restore();
    }
  });

  return finalizeTexture(c, {
    anisotropy: maxAnisotropy,
    srgb: true,
    wrapX: THREE.ClampToEdgeWrapping,
    wrapY: THREE.ClampToEdgeWrapping
  });
}

export function createCarShadowTexture() {
  const w = 256;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  const g = ctx.createRadialGradient(w / 2, h / 2, 18, w / 2, h / 2, w * 0.5);
  g.addColorStop(0.0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.52, 'rgba(0,0,0,0.48)');
  g.addColorStop(0.78, 'rgba(0,0,0,0.16)');
  g.addColorStop(1.0, 'rgba(0,0,0,0.0)');

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1.0, h / w);
  ctx.translate(-w / 2, -h / 2);
  ctx.fillStyle = g;
  ctx.fillRect(0, -h, w, h * 3);
  ctx.restore();

  return finalizeTexture(c, {
    srgb: true,
    wrapX: THREE.ClampToEdgeWrapping,
    wrapY: THREE.ClampToEdgeWrapping
  });
}

export function createGrandstandCrowdTexture(maxAnisotropy = 8) {
  const w = 512;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rand = makeRng(7741);

  // Shaded concrete bleacher tiers
  ctx.fillStyle = '#333b48';
  ctx.fillRect(0, 0, w, h);

  const rows = 14;
  const rh = h / rows;
  const colors = ['#dc2626', '#2563eb', '#f59e0b', '#e2e8f0', '#0ea5e9', '#16a34a', '#1e293b', '#ec4899', '#f8fafc', '#475569'];

  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    // Concrete step lip + dark shadow beneath
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, y, w, rh * 0.25);
    ctx.fillStyle = '#1e2430';
    ctx.fillRect(0, y + rh * 0.25, w, rh * 0.75);

    // Dense realistic crowd heads & jerseys
    for (let x = 4; x < w - 4; x += 6) {
      // Concrete aisle staircases every 128px
      if (x % 128 < 14) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(x, y, 6, rh);
        continue;
      }
      if (rand() < 0.16) continue; // occasional empty seat
      const col = colors[Math.floor(rand() * colors.length)];
      ctx.fillStyle = col;
      ctx.fillRect(x + (rand() - 0.5) * 1.5, y + rh * 0.32, 4.5, rh * 0.56);
      // Skin/cap head dot
      ctx.fillStyle = rand() > 0.3 ? '#f1c27d' : '#f8fafc';
      ctx.fillRect(x + 1, y + rh * 0.18, 2.5, rh * 0.22);
    }
  }

  return finalizeTexture(c, { repeatX: 2, repeatY: 1, anisotropy: maxAnisotropy, srgb: true });
}

export function createPitFacadeTexture(maxAnisotropy = 8) {
  const w = 1024;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Modern dark-aluminum & architectural white cladding
  ctx.fillStyle = '#dde3ec';
  ctx.fillRect(0, 0, w, h);

  // Upper Paddock Club dark steel band
  ctx.fillStyle = '#141a24';
  ctx.fillRect(0, 0, w, 108);

  // Red motorsport accent stripe
  ctx.fillStyle = '#ff2a3c';
  ctx.fillRect(0, 106, w, 8);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(0, 114, w, 3);

  // Reflective upper glass windows with warm interior glow
  const winGrad = ctx.createLinearGradient(0, 22, 0, 92);
  winGrad.addColorStop(0, '#1e3a5f');
  winGrad.addColorStop(0.45, '#4270a3');
  winGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = winGrad;
  ctx.fillRect(14, 22, w - 28, 68);
  for (let x = 14; x < w - 14; x += 48) {
    ctx.fillStyle = 'rgba(255, 226, 175, 0.16)';
    ctx.fillRect(x + 8, 56, 30, 30);
    ctx.fillStyle = '#0b1019';
    ctx.fillRect(x, 20, 4, 72);
  }

  // 8 numbered open pit garage bays
  const bays = 8;
  const bw = w / bays;
  const teamAccents = ['#ff2a3c', '#0ea5e9', '#f59e0b', '#10b981', '#a855f7', '#e11d48', '#00e5ff', '#f97316'];
  for (let i = 0; i < bays; i++) {
    const bx = i * bw;
    // Recessed dark garage bay
    const bg = ctx.createLinearGradient(0, 138, 0, h);
    bg.addColorStop(0, '#090d14');
    bg.addColorStop(1, '#1c2330');
    ctx.fillStyle = bg;
    ctx.fillRect(bx + 12, 138, bw - 24, h - 138);

    // Overhead glowing LED garage strip
    ctx.fillStyle = 'rgba(240, 249, 255, 0.92)';
    ctx.fillRect(bx + 26, 144, bw - 52, 6);
    ctx.fillStyle = 'rgba(224, 242, 254, 0.18)';
    ctx.fillRect(bx + 16, 150, bw - 32, 34);

    // Team accent header & bay number
    ctx.fillStyle = teamAccents[i % teamAccents.length];
    ctx.fillRect(bx + 12, 124, bw - 24, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`GARAGE 0${i + 1}`, bx + bw / 2, 131);

    // Pillar divider
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(bx, 117, 6, h - 117);
  }

  return finalizeTexture(c, {
    anisotropy: maxAnisotropy,
    srgb: true,
    wrapX: THREE.ClampToEdgeWrapping,
    wrapY: THREE.ClampToEdgeWrapping
  });
}

export function createCurbTexture(maxAnisotropy = 8) {
  const w = 128;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Alternating weathered FIA red and crisp white stripes
  ctx.fillStyle = '#d92121';
  ctx.fillRect(0, 0, w, h / 2);
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, h / 2, w, h / 2);

  // Tire scuff & beveled outer grime
  const rand = makeRng(309);
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = `rgba(18,18,22,${rand() * 0.18})`;
    ctx.fillRect(rand() * w, rand() * h, 2, 3);
  }

  const edge = ctx.createLinearGradient(0, 0, w, 0);
  edge.addColorStop(0, 'rgba(0,0,0,0.26)');
  edge.addColorStop(0.18, 'rgba(0,0,0,0.0)');
  edge.addColorStop(0.82, 'rgba(0,0,0,0.0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);

  // Rumble ridges
  for (let y = 0; y < h; y += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(0, y, w, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(0, y + 3, w, 2);
  }

  return finalizeTexture(c, { anisotropy: maxAnisotropy, srgb: true });
}

export function createCheckeredTexture(cols = 16, rows = 4, maxAnisotropy = 8) {
  const w = 512;
  const h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const cw = w / cols;
  const ch = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f4f6f8' : '#0f1218';
      ctx.fillRect(col * cw, r * ch, cw, ch);
    }
  }
  return finalizeTexture(c, { anisotropy: maxAnisotropy, srgb: true, wrapX: THREE.ClampToEdgeWrapping, wrapY: THREE.ClampToEdgeWrapping });
}

export function createFinishBannerTexture() {
  const w = 1024;
  const h = 192;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0c1017';
  ctx.fillRect(0, 0, w, h);

  const sq = 24;
  for (let y = 0; y < h; y += sq) {
    for (let x = 0; x < 168; x += sq) {
      ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f4f6f8' : '#111317';
      ctx.fillRect(x, y, sq, sq);
      ctx.fillRect(w - 168 + x, y, sq, sq);
    }
  }

  ctx.fillStyle = '#ff2a3c';
  ctx.fillRect(168, 0, w - 336, 12);
  ctx.fillRect(168, h - 12, w - 336, 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 84px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FINISH', w / 2, h / 2 - 12);

  ctx.fillStyle = '#00e5ff';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('APEX GT CIRCUIT', w / 2, h / 2 + 50);

  return finalizeTexture(c, { srgb: true, wrapX: THREE.ClampToEdgeWrapping, wrapY: THREE.ClampToEdgeWrapping });
}

export function createSponsorTexture(label, bg = '#0f172a', accent = '#ff2a3c', textColor = '#f8fafc') {
  const w = 512;
  const h = 96;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 22, h);
  ctx.fillRect(w - 22, 0, 22, h);
  ctx.fillRect(0, h - 8, w, 8);
  ctx.fillStyle = textColor;
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 - 2);
  return finalizeTexture(c, { srgb: true, wrapX: THREE.ClampToEdgeWrapping, wrapY: THREE.ClampToEdgeWrapping });
}

export function createBrakeMarkerTexture(dist) {
  const c = makeCanvas(128, 160);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 160);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 118, 150);
  ctx.fillStyle = '#111827';
  ctx.font = '900 62px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(dist), 64, 84);
  return finalizeTexture(c, { srgb: true, wrapX: THREE.ClampToEdgeWrapping, wrapY: THREE.ClampToEdgeWrapping });
}

export function createChevronTexture() {
  const c = makeCanvas(128, 96);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, 128, 96);
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(26, 8);
  ctx.lineTo(74, 8);
  ctx.lineTo(114, 48);
  ctx.lineTo(74, 88);
  ctx.lineTo(26, 88);
  ctx.lineTo(66, 48);
  ctx.closePath();
  ctx.fill();
  return finalizeTexture(c, { srgb: true, wrapX: THREE.ClampToEdgeWrapping, wrapY: THREE.ClampToEdgeWrapping });
}

export function createGuardrailTexture(maxAnisotropy = 8) {
  const w = 256;
  const h = 64;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, '#7c8591');
  g.addColorStop(0.18, '#cfd6de');
  g.addColorStop(0.38, '#5f6773');
  g.addColorStop(0.5, '#c2cad4');
  g.addColorStop(0.66, '#525a66');
  g.addColorStop(0.84, '#d9e0e8');
  g.addColorStop(1.0, '#4f5763');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.fillRect(w - 3, 0, 3, h);
  ctx.fillStyle = '#333942';
  for (const y of [18, 46]) {
    ctx.beginPath();
    ctx.arc(16, y, 2.5, 0, Math.PI * 2);
    ctx.arc(w - 16, y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, { anisotropy: maxAnisotropy, srgb: true });
}

export function createGrassTexture(maxAnisotropy = 8) {
  const s = 512;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3d5e2c';
  ctx.fillRect(0, 0, s, s);

  const rand = makeRng(4201);
  // Soft organic meadow patches (no repetitive horizontal striping)
  for (let i = 0; i < 160; i++) {
    const cx = rand() * s;
    const cy = rand() * s;
    const rad = 24 + rand() * 68;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    const warm = rand();
    if (warm > 0.65) {
      g.addColorStop(0, 'rgba(92, 118, 48, 0.24)');
    } else if (warm > 0.3) {
      g.addColorStop(0, 'rgba(42, 74, 34, 0.26)');
    } else {
      g.addColorStop(0, 'rgba(84, 92, 52, 0.18)');
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine organic grass blade speckle
  for (let i = 0; i < 28000; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const g = 74 + Math.floor(rand() * 54);
    const r = 42 + Math.floor(rand() * 42);
    const b = 24 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, rand() > 0.75 ? 2 : 1, 2 + Math.floor(rand() * 3));
  }

  return finalizeTexture(c, { repeatX: 52, repeatY: 52, anisotropy: maxAnisotropy, srgb: true });
}

export function createGravelTexture(maxAnisotropy = 8) {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9a9080';
  ctx.fillRect(0, 0, s, s);
  const rand = makeRng(8899);
  for (let i = 0; i < 12000; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const v = 114 + Math.floor(rand() * 84);
    ctx.fillStyle = `rgb(${v},${v - 9},${v - 20})`;
    ctx.fillRect(x, y, rand() > 0.7 ? 2 : 1, 2);
  }
  return finalizeTexture(c, { anisotropy: maxAnisotropy, srgb: true });
}

export function createSkyAndEnv(renderer) {
  // Rich golden-hour Alpine / Mediterranean motorsport sky dome
  const w = 1024;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.00, '#0a1f4a');
  grad.addColorStop(0.18, '#174284');
  grad.addColorStop(0.34, '#3d79be');
  grad.addColorStop(0.45, '#92b6d8');
  grad.addColorStop(0.50, '#f4b580');
  grad.addColorStop(0.54, '#ffd9a8');
  grad.addColorStop(0.58, '#536244');
  grad.addColorStop(1.00, '#22311d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rand = makeRng(5521);
  // Multi-layered volumetric-style sunlit cloud banks
  for (let i = 0; i < 64; i++) {
    const cx = rand() * w;
    const cy = 78 + rand() * 148;
    const rx = 50 + rand() * 125;
    const ry = 10 + rand() * 20;

    // Warm sunlit underside
    const ug = ctx.createRadialGradient(cx, cy + ry * 0.25, 4, cx, cy, rx);
    ug.addColorStop(0, 'rgba(255, 206, 152, 0.36)');
    ug.addColorStop(1, 'rgba(255, 190, 128, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = ug;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Bright cloud crown
    const cg = ctx.createRadialGradient(cx, cy - ry * 0.22, 2, cx, cy - ry * 0.1, rx * 0.85);
    cg.addColorStop(0, 'rgba(255, 248, 238, 0.42)');
    cg.addColorStop(1, 'rgba(232, 240, 250, 0)');
    ctx.save();
    ctx.translate(cx, cy - ry * 0.15);
    ctx.scale(1, (ry * 0.85) / (rx * 0.85));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rx * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Sun disk glow & golden atmospheric halo
  const sunX = w * 0.26;
  const sunY = h * 0.43;
  const sg = ctx.createRadialGradient(sunX, sunY, 5, sunX, sunY, 175);
  sg.addColorStop(0.0, 'rgba(255,254,245,1)');
  sg.addColorStop(0.08, 'rgba(255,232,175,0.92)');
  sg.addColorStop(0.28, 'rgba(255,186,108,0.40)');
  sg.addColorStop(0.65, 'rgba(255,154,72,0.10)');
  sg.addColorStop(1.0, 'rgba(255,140,60,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h);

  const skyTex = new THREE.CanvasTexture(c);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.mapping = THREE.EquirectangularReflectionMapping;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(skyTex).texture;
  pmrem.dispose();

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(1900, 36, 22),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );

  return { skyDome, envMap, skyTex };
}
