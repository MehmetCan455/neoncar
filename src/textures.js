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

export function createAsphaltTextures(maxAnisotropy = 8) {
  const w = 512;
  const h = 512;
  const colorCanvas = makeCanvas(w, h);
  const ctx = colorCanvas.getContext('2d');
  const roughCanvas = makeCanvas(w, h);
  const rctx = roughCanvas.getContext('2d');

  // Base tarmac
  ctx.fillStyle = '#2d3035';
  ctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, w, h);

  // Subtle dark racing line wear in center-left/center-right
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(20,22,26,0.38)');
  grad.addColorStop(0.12, 'rgba(20,22,26,0.0)');
  grad.addColorStop(0.32, 'rgba(12,13,16,0.22)');
  grad.addColorStop(0.5, 'rgba(35,38,44,0.0)');
  grad.addColorStop(0.68, 'rgba(12,13,16,0.22)');
  grad.addColorStop(0.88, 'rgba(20,22,26,0.0)');
  grad.addColorStop(1.0, 'rgba(20,22,26,0.38)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine aggregate speckle (deterministic-looking fast PRNG)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 24000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 34 + Math.floor(rand() * 38);
    const sz = rand() > 0.85 ? 2 : 1;
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, sz, sz);
    const rv = 165 + Math.floor(rand() * 75);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, sz, sz);
  }

  // Subtle rubber tire streaks vertically
  for (let i = 0; i < 18; i++) {
    const x = 95 + rand() * 320;
    const width = 4 + rand() * 14;
    ctx.fillStyle = `rgba(10,11,13,${0.06 + rand() * 0.08})`;
    ctx.fillRect(x, 0, width, h);
    rctx.fillStyle = `rgba(115,115,115,0.25)`;
    rctx.fillRect(x, 0, width, h);
  }

  // Crisp white track limit edge lines
  ctx.fillStyle = '#e8eaed';
  ctx.fillRect(14, 0, 12, h);
  ctx.fillRect(w - 26, 0, 12, h);
  // Subtle grime over edge lines
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(40,42,46,${rand() * 0.25})`;
    ctx.fillRect(14 + rand() * 12, rand() * h, 2, 2);
    ctx.fillRect(w - 26 + rand() * 12, rand() * h, 2, 2);
  }

  // Subtle dashed centerline
  ctx.fillStyle = 'rgba(235, 238, 242, 0.55)';
  ctx.fillRect(w / 2 - 4, 48, 8, 130);
  ctx.fillRect(w / 2 - 4, 304, 8, 130);

  return {
    map: finalizeTexture(colorCanvas, { anisotropy: maxAnisotropy, srgb: true }),
    roughnessMap: finalizeTexture(roughCanvas, { anisotropy: maxAnisotropy, srgb: false })
  };
}

export function createCurbTexture(maxAnisotropy = 8) {
  const w = 128;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Alternating weathered FIA red and off-white stripes
  ctx.fillStyle = '#d62828';
  ctx.fillRect(0, 0, w, h / 2);
  ctx.fillStyle = '#f0f0f0';
  ctx.fillRect(0, h / 2, w, h / 2);

  // Subtle bevel & dirt on outer edge
  const edge = ctx.createLinearGradient(0, 0, w, 0);
  edge.addColorStop(0, 'rgba(0,0,0,0.22)');
  edge.addColorStop(0.2, 'rgba(0,0,0,0.0)');
  edge.addColorStop(0.8, 'rgba(0,0,0,0.0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);

  // Rumble ridge highlights
  for (let y = 0; y < h; y += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y, w, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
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
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f4f6f8' : '#111317';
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

  ctx.fillStyle = '#0d1118';
  ctx.fillRect(0, 0, w, h);

  // Checkered left & right wings
  const sq = 24;
  for (let y = 0; y < h; y += sq) {
    for (let x = 0; x < 168; x += sq) {
      ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f4f6f8' : '#111317';
      ctx.fillRect(x, y, sq, sq);
      ctx.fillRect(w - 168 + x, y, sq, sq);
    }
  }

  // Red motorsport accent bars
  ctx.fillStyle = '#ff2a3c';
  ctx.fillRect(168, 0, w - 336, 12);
  ctx.fillRect(168, h - 12, w - 336, 12);

  // Center text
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
  g.addColorStop(0.38, '#666e7a');
  g.addColorStop(0.5, '#b6bec8');
  g.addColorStop(0.66, '#5c6470');
  g.addColorStop(0.84, '#d3dae2');
  g.addColorStop(1.0, '#5a626e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Subtle panel seam & bolts
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fillRect(w - 3, 0, 3, h);
  ctx.fillStyle = '#383e47';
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
  ctx.fillStyle = '#3c5e2c';
  ctx.fillRect(0, 0, s, s);
  let seed = 4201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 20000; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const g = 75 + Math.floor(rand() * 48);
    const r = 42 + Math.floor(rand() * 38);
    const b = 26 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 2, 2 + Math.floor(rand() * 3));
  }
  // Subtle mowed patches
  for (let y = 0; y < s; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(0, y, s, 64);
  }
  return finalizeTexture(c, { repeatX: 48, repeatY: 48, anisotropy: maxAnisotropy, srgb: true });
}

export function createGravelTexture(maxAnisotropy = 8) {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9a9284';
  ctx.fillRect(0, 0, s, s);
  let seed = 8899;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 9000; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const v = 120 + Math.floor(rand() * 75);
    ctx.fillStyle = `rgb(${v},${v - 8},${v - 18})`;
    ctx.fillRect(x, y, 2, 2);
  }
  return finalizeTexture(c, { anisotropy: maxAnisotropy, srgb: true });
}

export function createSkyAndEnv(renderer) {
  // Golden-hour bright Mediterranean / motorsport sky dome
  const w = 1024;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#133163');
  grad.addColorStop(0.24, '#2a66ad');
  grad.addColorStop(0.42, '#6ea4d6');
  grad.addColorStop(0.50, '#f4c89b');
  grad.addColorStop(0.55, '#ffd7a6');
  grad.addColorStop(0.58, '#4d6540');
  grad.addColorStop(1.0, '#2b3d24');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft sunlit cloud streaks
  for (let i = 0; i < 48; i++) {
    const cx = Math.random() * w;
    const cy = 90 + Math.random() * 145;
    const rx = 45 + Math.random() * 110;
    const ry = 8 + Math.random() * 16;
    const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    cg.addColorStop(0, 'rgba(255,244,228,0.34)');
    cg.addColorStop(1, 'rgba(255,232,208,0.0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Sun disk glow
  const sunX = w * 0.28;
  const sunY = h * 0.42;
  const sg = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 130);
  sg.addColorStop(0, 'rgba(255,252,235,1)');
  sg.addColorStop(0.12, 'rgba(255,224,160,0.85)');
  sg.addColorStop(0.45, 'rgba(255,180,100,0.22)');
  sg.addColorStop(1, 'rgba(255,160,80,0)');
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
    new THREE.SphereGeometry(1800, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );

  return { skyDome, envMap, skyTex };
}
