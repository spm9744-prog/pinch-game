// 서울 동네(골목) 월드 생성: 빌라, 간판, 전봇대, 주차된 차, 은행나무, 아파트 배경
import * as THREE from './vendor/three.module.js';
import { propInstance } from './models.js';

export const NODES = [-60, -30, 0, 30, 60]; // 도로 중심선 좌표 (x, z 공통)
export const RW = 3;                        // 도로 반폭
export const LIMIT = 62.3;                  // 이동 가능 한계
export const colliders = [];                // {minX,maxX,minZ,maxZ}
export const SUN_DIR = new THREE.Vector3(0.55, 0.62, 0.38).normalize();

const SIGN_FONT = '"Black Han Sans","Jua","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

// ---------- 유틸 ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261220);
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

let maxAniso = 4;
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}
function speckle(ctx, w, h, n, alpha) {
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

// ---------- 이미지(생성형 AI 텍스처) ----------
const IMG_NAMES = ['fac_brick', 'fac_tile', 'fac_granite', 'fac_pink', 'fac_brick2', 'shop_a', 'shop_b', 'entrance', 'apt', 'apt_ms', 'skyline', 'asphalt', 'paver'];
export function loadImages() {
  return Promise.all(IMG_NAMES.map((n) => new Promise((res) => {
    const im = new Image();
    im.onload = () => res([n, im]); im.onerror = () => res([n, null]);
    im.src = `./img/${n}.jpg`;
  }))).then((list) => Object.fromEntries(list));
}
function imgTex(im) {
  const t = new THREE.Texture(im); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; t.needsUpdate = true; return t;
}
// 이미지 밝기로 노멀맵을 만들어 벽돌·아스팔트에 요철감을 준다
function normalFrom(im, size = 512, strength = 2.2) {
  const t = canvasTex(size, size, (ctx) => {
    ctx.drawImage(im, 0, 0, size, size);
    const src = ctx.getImageData(0, 0, size, size).data, out = ctx.createImageData(size, size), o = out.data;
    const L = (x, y) => { const i = (((y + size) % size) * size + ((x + size) % size)) * 4; return (src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11) / 255; };
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (L(x + 1, y) - L(x - 1, y)) * strength, dy = (L(x, y + 1) - L(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      o[i] = (-dx * inv * 0.5 + 0.5) * 255; o[i + 1] = (dy * inv * 0.5 + 0.5) * 255; o[i + 2] = (inv * 0.5 + 0.5) * 255; o[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  }, false);
  return t;
}
// 불 켜진 창(밝고 따뜻한 픽셀)만 남긴 발광 맵
function warmEmissive(im, size = 256) {
  return canvasTex(size, size, (ctx) => {
    ctx.drawImage(im, 0, 0, size, size);
    const d = ctx.getImageData(0, 0, size, size), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const warm = p[i] > 175 && p[i + 1] > 135 && p[i] - p[i + 2] > 45;
      if (!warm) { p[i] = p[i + 1] = p[i + 2] = 0; }
    }
    ctx.putImageData(d, 0, 0);
  });
}

// ---------- 텍스처 ----------
function asphaltTex() {
  const t = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#45464b'; ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 14000, 0.16);
    // 덧씌운 포장 자국
    ctx.fillStyle = 'rgba(20,20,24,0.28)'; ctx.fillRect(60, 300, 190, 90);
    ctx.fillStyle = 'rgba(120,120,125,0.12)'; ctx.fillRect(330, 40, 110, 210);
    // 균열
    ctx.strokeStyle = 'rgba(15,15,18,0.55)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      let x = Math.random() * w, y = Math.random() * h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) { x += (Math.random() - 0.5) * 70; y += (Math.random() - 0.5) * 70; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function paverTex() {
  const t = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#8d8478'; ctx.fillRect(0, 0, w, h);
    const cols = ['#a0705f', '#94685a', '#8f8a80', '#a39b8e', '#9a6f60'];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) {
      ctx.fillStyle = cols[Math.floor(Math.random() * cols.length)];
      const ox = (y % 2) * 8;
      ctx.fillRect(x * 16 + ox + 1, y * 32 + 1, 14, 30);
    }
    speckle(ctx, w, h, 3000, 0.12);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function drawBase(ctx, w, h, style) {
  if (style === 'brick') {
    ctx.fillStyle = '#b6a698'; ctx.fillRect(0, 0, w, h);
    const base = [[150, 72, 56], [138, 64, 50], [160, 84, 62], [128, 58, 48]];
    for (let y = 0; y < h; y += 9) for (let x = -20; x < w; x += 26) {
      const c = base[Math.floor(Math.random() * base.length)];
      const d = (Math.random() - 0.5) * 18;
      ctx.fillStyle = `rgb(${c[0] + d},${c[1] + d},${c[2] + d})`;
      ctx.fillRect(x + ((y / 9) % 2) * 13, y + 1, 24, 7.4);
    }
  } else if (style === 'tile') {
    ctx.fillStyle = '#d8cdb8'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 12) for (let x = 0; x < w; x += 12) {
      const d = Math.random() * 16;
      ctx.fillStyle = `rgb(${226 - d},${216 - d},${196 - d})`;
      ctx.fillRect(x + 1, y + 1, 10.5, 10.5);
    }
  } else if (style === 'stucco') {
    ctx.fillStyle = '#cfcac0'; ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 9000, 0.07);
  } else if (style === 'granite') {
    ctx.fillStyle = '#7d7f86'; ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 16000, 0.2);
    ctx.strokeStyle = 'rgba(40,40,45,0.5)'; ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 42) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    for (let x = 0; x < w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  } else { // 'pink' 드라이비트
    ctx.fillStyle = '#d7b8a6'; ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 9000, 0.06);
  }
}
// 빌라 상층부 외벽 (색 + 발광 맵)
function facadeTex(style, floors) {
  const lit = [];
  const W = 512, H = 512, band = H / floors;
  const map = canvasTex(W, H, (ctx) => {
    drawBase(ctx, W, H, style);
    for (let f = 0; f < floors; f++) {
      const y0 = f * band;
      // 층 띠
      ctx.fillStyle = 'rgba(235,232,225,0.9)'; ctx.fillRect(0, y0 + band - 7, W, 7);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, y0 + band, W, 3);
      for (let c = 0; c < 3; c++) {
        const wide = c === 1;
        const ww = wide ? 130 : 96, wh = band * (wide ? 0.6 : 0.48);
        const x = [96, 256, 416][c] - ww / 2, y = y0 + band * 0.16;
        const on = Math.random() < 0.38;
        // 빗물 자국
        const g = ctx.createLinearGradient(0, y + wh, 0, y + wh + band * 0.45);
        g.addColorStop(0, 'rgba(30,25,20,0.28)'); g.addColorStop(1, 'rgba(30,25,20,0)');
        ctx.fillStyle = g; ctx.fillRect(x + 4, y + wh, ww - 8, band * 0.45);
        // 창틀
        ctx.fillStyle = '#e9e6df'; ctx.fillRect(x - 5, y - 5, ww + 10, wh + 10);
        if (on) {
          const gg = ctx.createLinearGradient(0, y, 0, y + wh);
          gg.addColorStop(0, '#ffe2a0'); gg.addColorStop(1, '#f2b665');
          ctx.fillStyle = gg;
        } else {
          const gg = ctx.createLinearGradient(x, y, x + ww, y + wh);
          gg.addColorStop(0, '#5f7a94'); gg.addColorStop(0.5, '#2b3a4d'); gg.addColorStop(1, '#3f566e');
          ctx.fillStyle = gg;
        }
        ctx.fillRect(x, y, ww, wh);
        if (on) lit.push([x, y, ww, wh]);
        // 커튼/블라인드
        if (Math.random() < 0.5) {
          ctx.fillStyle = on ? 'rgba(255,245,220,0.55)' : 'rgba(200,205,210,0.35)';
          ctx.fillRect(x, y, ww * rr(0.25, 0.5), wh);
        }
        // 창살
        ctx.fillStyle = '#d5d2cb'; ctx.fillRect(x + ww / 2 - 2, y, 4, wh);
        if (wide) { ctx.fillRect(x, y + wh * 0.72, ww, 3); }
        // 방범창
        if (!wide && Math.random() < 0.5) {
          ctx.strokeStyle = 'rgba(230,230,230,0.7)'; ctx.lineWidth = 1.5;
          for (let k = 1; k < 8; k++) { ctx.beginPath(); ctx.moveTo(x + (ww * k) / 8, y); ctx.lineTo(x + (ww * k) / 8, y + wh); ctx.stroke(); }
        }
      }
    }
    // 가스 배관
    ctx.strokeStyle = '#d6c35a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(180, 0); ctx.lineTo(180, H); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(183, 0); ctx.lineTo(183, H); ctx.stroke();
  });
  const emissive = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#ffc878';
    for (const [x, y, w, h] of lit) ctx.fillRect(x / 2, y / 2, w / 2, h / 2);
  });
  return { map, emissive };
}
function shopfrontTex(variant) {
  const lit = [];
  const W = 512, H = 160;
  const map = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = ['#8a8d92', '#77706a', '#9a958c', '#6f7378'][variant % 4]; ctx.fillRect(0, 0, W, H);
    speckle(ctx, W, H, 4000, 0.1);
    // 유리 진열창
    const g = ctx.createLinearGradient(0, 20, 0, H);
    g.addColorStop(0, '#ffe9b8'); g.addColorStop(1, '#e9b56a');
    const panes = [[24, 22, 150, 124], [186, 22, 120, 138], [318, 22, 170, 124]];
    panes.forEach(([x, y, w, h], i) => {
      ctx.fillStyle = '#2a2c30'; ctx.fillRect(x - 5, y - 5, w + 10, h + 10);
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
      lit.push([x, y, w, h]);
      // 실내 선반/물건 실루엣
      for (let k = 0; k < 9; k++) {
        ctx.fillStyle = `hsla(${Math.random() * 360},45%,${35 + Math.random() * 25}%,0.75)`;
        ctx.fillRect(x + 6 + Math.random() * (w - 30), y + h * 0.35 + Math.random() * h * 0.5, 10 + Math.random() * 18, 12 + Math.random() * 20);
      }
      if (i === 1) { // 출입문
        ctx.fillStyle = '#2a2c30'; ctx.fillRect(x + w / 2 - 2, y, 4, h);
        ctx.fillStyle = '#c9c9c9'; ctx.fillRect(x + w / 2 - 12, y + h * 0.5, 6, 26); ctx.fillRect(x + w / 2 + 6, y + h * 0.5, 6, 26);
      } else {
        // 유리 시트지
        ctx.fillStyle = `hsla(${variant * 60 + i * 40},70%,50%,0.85)`; ctx.fillRect(x, y + h - 30, w, 30);
        ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = `bold 20px ${SIGN_FONT}`; ctx.textAlign = 'center';
        ctx.fillText(['포장 · 배달', '영업중', '연중무휴', '어서오세요', '할인 행사', '단체 환영'][(variant + i) % 6], x + w / 2, y + h - 9);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * 0.4, y); ctx.lineTo(x + w * 0.1, y + h); ctx.lineTo(x, y + h); ctx.fill();
    });
  });
  const emissive = canvasTex(256, 80, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 256, 80);
    ctx.fillStyle = '#b98a4a';
    for (const [x, y, w, h] of lit) ctx.fillRect(x / 2, y / 2, w / 2, h / 2);
  });
  return { map, emissive };
}
function entranceTex(style) {
  return canvasTex(512, 160, (ctx) => {
    drawBase(ctx, 512, 160, style === 'brick' ? 'brick' : 'granite');
    // 현관
    ctx.fillStyle = '#1e2126'; ctx.fillRect(196, 18, 120, 142);
    ctx.fillStyle = '#39424c'; ctx.fillRect(204, 26, 50, 134); ctx.fillRect(258, 26, 50, 134);
    ctx.fillStyle = '#e6e2d8'; ctx.fillRect(186, 4, 140, 16);
    ctx.fillStyle = '#333'; ctx.font = `bold 13px ${SIGN_FONT}`; ctx.textAlign = 'center';
    ctx.fillText(pick(['행복빌라', '무지개빌라', '한솔주택', '청운빌', '새봄하우스', '은하맨션']), 256, 17);
    // 우편함
    ctx.fillStyle = '#b9bdc2';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) ctx.fillRect(340 + i * 26, 60 + j * 22, 23, 19);
    // 계량기
    ctx.fillStyle = '#d9d2c2'; ctx.fillRect(90, 70, 60, 44);
    ctx.fillStyle = '#555'; ctx.beginPath(); ctx.arc(108, 92, 9, 0, 7); ctx.arc(132, 92, 9, 0, 7); ctx.fill();
    // 작은 창
    ctx.fillStyle = '#e9e6df'; ctx.fillRect(22, 40, 54, 44); ctx.fillStyle = '#34485c'; ctx.fillRect(26, 44, 46, 36);
    ctx.fillStyle = '#e9e6df'; ctx.fillRect(440, 40, 54, 44); ctx.fillStyle = '#34485c'; ctx.fillRect(444, 44, 46, 36);
    // 전단지
    ctx.fillStyle = '#f2e25a'; ctx.fillRect(160, 96, 22, 30); ctx.fillStyle = '#ef6a5a'; ctx.fillRect(164, 60, 18, 26);
  });
}
function signTex(name, bg, fg, vertical = false) {
  const W = vertical ? 128 : 512, H = vertical ? 512 : 64;
  return canvasTex(W, H, (ctx) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4; ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (vertical) {
      const chars = [...name.replace(/\s/g, '')].slice(0, 5);
      const step = Math.min(96, (H - 40) / chars.length);
      ctx.font = `${Math.min(84, step * 0.92)}px ${SIGN_FONT}`;
      chars.forEach((ch, i) => ctx.fillText(ch, W / 2, 20 + step * (i + 0.5) + (H - 40 - step * chars.length) / 2));
    } else {
      let size = 46; ctx.font = `${size}px ${SIGN_FONT}`;
      while (ctx.measureText(name).width > W - 40 && size > 20) { size -= 2; ctx.font = `${size}px ${SIGN_FONT}`; }
      ctx.fillText(name, W / 2, H / 2 + 3);
    }
  });
}
function textDecalTex(text, color) {
  return canvasTex(512, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let size = 96; ctx.font = `${size}px ${SIGN_FONT}`;
    while (ctx.measureText(text).width > w - 20) { size -= 4; ctx.font = `${size}px ${SIGN_FONT}`; }
    ctx.fillText(text, w / 2, h / 2);
    // 닳은 느낌
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.6})`; ctx.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 6, 2 + Math.random() * 3); }
  });
}
function crosswalkTex() {
  return canvasTex(256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = 'rgba(235,235,230,0.9)'; ctx.fillRect(i * 32 + 6, 4, 20, h - 8); }
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 700; i++) { ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`; ctx.fillRect(Math.random() * w, Math.random() * h, 4, 3); }
  });
}
function glowTex() {
  return canvasTex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,200,120,0.55)'); g.addColorStop(0.5, 'rgba(255,170,90,0.18)'); g.addColorStop(1, 'rgba(255,160,80,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  });
}
function aptTex() {
  const lit = [];
  const map = canvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#c9c6bf'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#9fb0bd'; ctx.fillRect(0, 0, 26, h); ctx.fillRect(w - 26, 0, 26, h);
    for (let y = 8; y < h - 8; y += 20) for (let x = 34; x < w - 40; x += 32) {
      const on = Math.random() < 0.4;
      ctx.fillStyle = on ? '#ffd98c' : '#3b4b5e'; ctx.fillRect(x, y, 26, 13);
      if (on) lit.push([x, y, 26, 13]);
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x, y + 13, 26, 2);
    }
  });
  const emissive = canvasTex(128, 256, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#ffc878'; for (const [x, y, w, h] of lit) ctx.fillRect(x / 2, y / 2, w / 2, h / 2);
  });
  return { map, emissive };
}
function wallTex() {
  const t = canvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#a9a59c'; ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 5000, 0.1);
    ctx.strokeStyle = 'rgba(60,60,60,0.35)';
    for (let x = 0; x < w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(40,35,30,0.35)'); g.addColorStop(0.4, 'rgba(40,35,30,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ---------- 월드 ----------
const SHOPS = [
  ['신현리 손칼국수', '#c8322b', '#fff7dd'], ['모닝 세탁소', '#2a66b8', '#ffffff'], ['신현 할인마트', '#1d8f57', '#ffffff'],
  ['엄마손 분식', '#f2a71b', '#3a1d00'], ['태재 부동산', '#f5f0dc', '#1d3f8f'], ['별빛 노래연습장', '#6b2fa8', '#ffe86b'],
  ['옛날 통닭 호프', '#e0621b', '#fff3c4'], ['머리하는 날 미용실', '#e55a9b', '#ffffff'], ['번개 PC방', '#15171c', '#54e0ff'],
  ['새봄 약국', '#ffffff', '#1c8a4a'], ['오포 철물건재', '#2f5d3a', '#f6e58d'], ['신현 정육식당', '#b0202a', '#ffffff'],
  ['참맛 김밥', '#ff7a1a', '#ffffff'], ['태재고개 커피', '#3b2a22', '#f1d9a8'], ['문형산 등산용품', '#1f2a5c', '#ff6b6b'],
  ['능평 반찬가게', '#4a8f2a', '#ffffff'], ['수선의 달인', '#7a5230', '#ffe9c2'], ['튼튼 태권도', '#0e4fa3', '#ffd21f'],
  ['동네 빵집', '#f3e2c0', '#6b3d1a'], ['싱싱 청과', '#3aa13a', '#fff36b'], ['분당 가는 길 공인중개사', '#ffd400', '#111111'],
  ['한방 삼계탕', '#7b1f1f', '#ffd98c'], ['수학의 숲 학원', '#0d5c4a', '#ffffff'], ['호호 만두', '#d9412b', '#fff'],
  ['코인 빨래방', '#27b5c9', '#ffffff'], ['새싹 미술교습소', '#ffcf3f', '#c22'], ['광주 순대국', '#8a2d1c', '#fff2d0'],
];

export function buildWorld(scene, renderer, imgs = {}, mdl = null) {
  maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const M = (o) => new THREE.MeshStandardMaterial(o);
  const add = (geo, mat, x, y, z, parent = scene, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  };
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const box = (w, h, d, mat, x, y, z, parent = scene, shadow = true) => {
    const m = add(unitBox, mat, x, y, z, parent, shadow); m.scale.set(w, h, d); return m;
  };

  // --- 하늘 ---
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: SUN_DIR } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vDir; uniform vec3 sunDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 zen = vec3(0.16, 0.36, 0.72), mid = vec3(0.50, 0.68, 0.90), hor = vec3(0.98, 0.80, 0.66);
          vec3 col = mix(hor, mid, smoothstep(0.0, 0.22, h));
          col = mix(col, zen, smoothstep(0.15, 0.9, h));
          float s = max(dot(d, normalize(sunDir)), 0.0);
          col += vec3(1.0, 0.82, 0.55) * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.35);
          // 구름 띠
          float c = sin(d.x * 9.0 + d.z * 4.0) * sin(d.z * 7.0 - d.x * 3.0);
          col = mix(col, vec3(1.0, 0.93, 0.86), smoothstep(0.55, 1.0, c) * smoothstep(0.05, 0.3, h) * (1.0 - smoothstep(0.3, 0.6, h)) * 0.55);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);

  // --- 스카이라인 파노라마 ---
  if (imgs.skyline) {
    const im = imgs.skyline;
    const t = canvasTex(2048, 1024, (ctx, w, h) => {
      ctx.drawImage(im, 0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-in';
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.42, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });
    t.wrapS = THREE.MirroredRepeatWrapping; t.repeat.set(4, 1);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(430, 430, 300, 64, 1, true),
      new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, transparent: true, fog: false, depthWrite: false }));
    cyl.position.y = 112; cyl.renderOrder = -9; scene.add(cyl);
  } else {
    const N = 120, R = 380, pos = [], idx = [];
    let peak = { h: 0, a: 0 };
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const hgt = 38 + 30 * Math.sin(a * 3 + 1) + 18 * Math.sin(a * 7 + 2) + 9 * Math.sin(a * 17);
      if (hgt > peak.h) peak = { h: hgt, a };
      pos.push(Math.cos(a) * R, -5, Math.sin(a) * R, Math.cos(a) * R, Math.max(8, hgt), Math.sin(a) * R);
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const mm = new THREE.MeshBasicMaterial({ color: 0x7f8fb0, side: THREE.DoubleSide, fog: false });
    scene.add(new THREE.Mesh(g, mm));
    const tm = new THREE.MeshBasicMaterial({ color: 0x6d7c9c, fog: false });
    const tx = Math.cos(peak.a) * R, tz = Math.sin(peak.a) * R;
    add(new THREE.CylinderGeometry(1.2, 2.2, 55, 8), tm, tx, peak.h + 26, tz, scene, false);
    add(new THREE.CylinderGeometry(5, 3.5, 7, 12), tm, tx, peak.h + 44, tz, scene, false);
    add(new THREE.CylinderGeometry(0.3, 0.8, 30, 6), tm, tx, peak.h + 66, tz, scene, false);
  }

  // --- 바닥 ---
  const asph = imgs.asphalt ? imgTex(imgs.asphalt) : asphaltTex();
  asph.wrapS = asph.wrapT = THREE.RepeatWrapping; asph.repeat.set(imgs.asphalt ? 20 : 26, imgs.asphalt ? 20 : 26);
  const groundMat = M({ map: asph, roughness: 0.92 });
  if (imgs.asphalt) { const n = normalFrom(imgs.asphalt, 512, 3); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.repeat.copy(asph.repeat); groundMat.normalMap = n; }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  const decal = (tex, w, d, x, z, rot = 0, opacity = 1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = rot; m.position.set(x, 0.02, z); m.receiveShadow = true; scene.add(m); return m;
  };
  const cw = crosswalkTex();
  for (const nx of NODES) for (const nz of NODES) {
    if (nx < 60) decal(cw, 5.4, 2.4, nx + 5.2, nz, Math.PI / 2);
    if (nz < 60) decal(cw, 5.4, 2.4, nx, nz + 5.2, 0);
  }
  const slow = textDecalTex('천천히', 'rgba(240,240,235,0.9)');
  const kid = textDecalTex('어린이보호구역', 'rgba(250,205,40,0.95)');
  const p30 = textDecalTex('30', 'rgba(240,240,235,0.9)');
  [[-15, 0, 0], [15, -30, 0], [45, 30, 0], [-45, 0, 0], [15, 60, 0]].forEach(([x, z]) => decal(slow, 5, 1.6, x, z, 0));
  [[0, -15], [30, 15], [-30, 45], [0, 45], [60, -15]].forEach(([x, z]) => decal(kid, 5.4, 1.4, x, z, 0));
  [[0, 15], [-30, -15], [30, -45], [-60, 15]].forEach(([x, z]) => decal(p30, 3, 1.6, x, z, 0));
  // 노란 가장자리 실선
  const yl = M({ color: 0xd9b23a, roughness: 0.9 });
  for (const n of NODES) for (const s of [-1, 1]) {
    const a = new THREE.Mesh(new THREE.PlaneGeometry(126, 0.14), yl); a.rotation.x = -Math.PI / 2; a.position.set(0, 0.012, n + s * 2.75); scene.add(a);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 126), yl); b.rotation.x = -Math.PI / 2; b.position.set(n + s * 2.75, 0.012, 0); scene.add(b);
  }
  // 맨홀
  const mh = M({ color: 0x4a4b4f, roughness: 0.75, metalness: 0.15 });
  for (let i = 0; i < 26; i++) {
    const along = pick(NODES), t = rr(-58, 58), o = rr(-1.5, 1.5);
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), mh); m.rotation.x = -Math.PI / 2;
    if (rnd() < 0.5) m.position.set(along + o, 0.015, t); else m.position.set(t, 0.015, along + o);
    scene.add(m);
  }

  // --- 블록 & 빌라 ---
  const paver = imgs.paver ? imgTex(imgs.paver) : paverTex();
  paver.wrapS = paver.wrapT = THREE.RepeatWrapping; paver.repeat.set(imgs.paver ? 6 : 8, imgs.paver ? 6 : 8);
  const paveMat = M({ map: paver, roughness: 0.9 });
  if (imgs.paver) { const n = normalFrom(imgs.paver, 512, 2.5); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.repeat.copy(paver.repeat); paveMat.normalMap = n; }
  const curbMat = M({ color: 0x9c9c98, roughness: 0.9 });
  const STYLES = ['brick', 'brick', 'tile', 'stucco', 'granite', 'pink'];
  const facades = {};
  const getFacade = (style, floors) => {
    const k = style + floors + Math.floor(rnd() * 2);
    if (!facades[k]) {
      const { map, emissive } = facadeTex(style, floors);
      facades[k] = M({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.85 });
    }
    return facades[k];
  };
  const photoFacades = [['fac_brick', 3, 'brick'], ['fac_tile', 4, 'tile'], ['fac_granite', 4, 'granite'], ['fac_pink', 3, 'pink'], ['fac_brick2', 2, 'brick']]
    .filter(([k]) => imgs[k]).map(([k, floors, style]) => ({ floors, style,
      mat: M({ map: imgTex(imgs[k]), normalMap: normalFrom(imgs[k], 512, 1.6), emissiveMap: warmEmissive(imgs[k]), emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.82 }) }));
  const photoShops = ['shop_a', 'shop_b'].filter((k) => imgs[k]).map((k) => {
    const t = imgTex(imgs[k]); return M({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.35 });
  });
  const shopfronts = photoShops.length ? photoShops : [0, 1, 2, 3, 4, 5].map((v) => {
    const { map, emissive } = shopfrontTex(v);
    return M({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 });
  });
  const entMat = imgs.entrance ? M({ map: imgTex(imgs.entrance), normalMap: normalFrom(imgs.entrance, 512, 1.6), roughness: 0.8 }) : null;
  const entrances = entMat ? { brick: entMat, other: entMat } : { brick: M({ map: entranceTex('brick'), roughness: 0.8 }), other: M({ map: entranceTex('granite'), roughness: 0.8 }) };
  const plainWall = M({ color: 0x8e8a84, roughness: 0.9 });
  const roofGreen = M({ color: 0x3f8a63, roughness: 0.8 });
  const parapetMat = M({ color: 0xbdb8ae, roughness: 0.9 });
  const tankMats = [M({ color: 0xe8c13a, roughness: 0.6 }), M({ color: 0x3a78c9, roughness: 0.6 })];
  const acMat = M({ color: 0xdedede, roughness: 0.6 });
  const acDark = M({ color: 0x33363a, roughness: 0.6 });
  const metal = M({ color: 0x8a8d90, roughness: 0.5, metalness: 0.6 });
  const awnTex = (c1, c2) => canvasTex(128, 32, (ctx) => { for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? c1 : c2; ctx.fillRect(i * 16, 0, 16, 32); } });
  const awnings = [['#c8322b', '#f5f0e6'], ['#1d6fb8', '#f5f0e6'], ['#2f8f4a', '#f5f0e6'], ['#f2a71b', '#f5f0e6']]
    .map(([a, b]) => M({ map: awnTex(a, b), side: THREE.DoubleSide, roughness: 0.8 }));

  const faceRot = { pz: 0, px: Math.PI / 2, nz: Math.PI, nx: -Math.PI / 2 };
  const faceN = { pz: [0, 1], px: [1, 0], nz: [0, -1], nx: [-1, 0] };
  // 건물 면 위에 물체 배치: u는 면을 바라볼 때 좌우(-0.5~0.5 * 폭)
  const onFace = (obj, bx, bz, half, face, out, u, y) => {
    const [nx, nz] = faceN[face];
    obj.position.set(bx + nx * (half + out) + nz * u, y, bz + nz * (half + out) - nx * u);
    obj.rotation.y = faceRot[face];
    return obj;
  };

  const shopPool = SHOPS.slice().sort(() => rnd() - 0.5);
  let shopI = 0;
  const lampSpots = [];
  const propQueue = [];
  // 현대모닝사이드 1차 단지가 차지하는 블록 (북쪽 두 줄)
  const APT_BLOCKS = new Set(['-45,-45', '-15,-45', '15,-45', '45,-45', '15,-15', '45,-15']);
  const aptQueue = [];
  const blockCenters = [-45, -15, 15, 45];
  for (const cx of blockCenters) for (const cz of blockCenters) {
    colliders.push({ minX: cx - 12, maxX: cx + 12, minZ: cz - 12, maxZ: cz + 12 });
    // 보도 슬래브 + 경계석
    box(24, 0.14, 24, [curbMat, curbMat, paveMat, curbMat, curbMat, curbMat], cx, 0.07, cz, scene, false);
    if (APT_BLOCKS.has(cx + ',' + cz)) { aptQueue.push([cx, cz]); propQueue.push([cx, cz, true]); lampSpots.push([cx + 12.6, cz + 12.6]); continue; }
    for (const qx of [-1, 1]) for (const qz of [-1, 1]) {
      const W = rr(9.6, 10.4), half = W / 2;
      const bx = cx + qx * 5.7, bz = cz + qz * 5.7;
      const photo = photoFacades.length ? pick(photoFacades) : null;
      const floors = photo ? photo.floors : pick([2, 3, 3, 4, 4, 5]);
      const style = photo ? photo.style : pick(STYLES);
      const GH = 3.3, UH = floors * 3;
      const faceX = qx > 0 ? 'px' : 'nx', faceZ = qz > 0 ? 'pz' : 'nz';
      const shopFace = rnd() < 0.5 ? faceX : faceZ;
      const entFace = shopFace === faceX ? faceZ : faceX;
      const order = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
      const sf = pick(shopfronts);
      const gmats = order.map((f) => (f === shopFace ? sf : f === entFace ? (style === 'brick' ? entrances.brick : entrances.other) : plainWall));
      box(W, GH, W, gmats, bx, 0.14 + GH / 2, bz);
      const fm = photo ? photo.mat : getFacade(style, floors);
      box(W + 0.12, UH, W + 0.12, [fm, fm, plainWall, plainWall, fm, fm], bx, 0.14 + GH + UH / 2, bz);
      const top = 0.14 + GH + UH;
      // 옥상: 초록 방수 페인트 + 난간 + 물탱크 + 옥탑
      box(W - 0.3, 0.08, W - 0.3, roofGreen, bx, top + 0.04, bz, scene, false);
      for (const [dx, dz, sx, sz] of [[0, half, W + 0.12, 0.2], [0, -half, W + 0.12, 0.2], [half, 0, 0.2, W + 0.12], [-half, 0, 0.2, W + 0.12]])
        box(sx, 0.9, sz, parapetMat, bx + dx, top + 0.45, bz + dz);
      box(3.4, 2.4, 3, parapetMat, bx - qx * 2.6, top + 1.2, bz - qz * 2.6);
      if (rnd() < 0.8) {
        const tk = add(new THREE.CylinderGeometry(0.85, 0.85, 1.5, 14), pick(tankMats), bx + qx * 2.2, top + 1.6, bz - qz * 1.5);
        box(1.5, 0.8, 1.5, metal, tk.position.x, top + 0.45, tk.position.z);
      }
      // 간판
      const [name, bg, fg] = shopPool[shopI++ % shopPool.length];
      const sm = M({ map: signTex(name, bg, fg), emissiveMap: null, roughness: 0.5 });
      sm.emissiveMap = sm.map; sm.emissive.set(0xffffff); sm.emissiveIntensity = 0.55;
      const dark = M({ color: 0x25272b, roughness: 0.6 });
      const sign = box(W * 0.86, 1.05, 0.28, [dark, dark, dark, dark, sm, dark], 0, 0, 0);
      onFace(sign, bx, bz, half, shopFace, 0.2, 0, 0.14 + GH + 0.1);
      // 돌출 세로 간판
      if (rnd() < 0.6) {
        const vm = M({ map: signTex(name, bg, fg, true), roughness: 0.5 });
        vm.emissiveMap = vm.map; vm.emissive.set(0xffffff); vm.emissiveIntensity = 0.55;
        const v = box(0.22, 2.8, 0.75, [vm, vm, dark, dark, dark, dark], 0, 0, 0);
        onFace(v, bx, bz, half, shopFace, 0.5, rr(-half + 0.6, half - 0.6) * 0.9, 0.14 + GH + 2.6);
      }
      // 차양
      if (rnd() < 0.55) {
        const aw = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.8, 1.5), pick(awnings));
        aw.castShadow = true; aw.receiveShadow = true;
        const holder = new THREE.Group(); holder.add(aw); aw.rotation.x = -Math.PI / 2 + 0.38; aw.position.set(0, -0.25, 0.7);
        onFace(holder, bx, bz, half, shopFace, 0.05, 0, 0.14 + GH - 0.35); scene.add(holder);
      }
      // 에어컨 실외기
      for (const f of [faceX, faceZ]) for (let k = 0; k < floors; k++) if (rnd() < 0.45) {
        const g = new THREE.Group();
        box(0.85, 0.6, 0.34, acMat, 0, 0, 0, g); const fan = add(new THREE.CircleGeometry(0.22, 12), acDark, -0.12, 0, 0.175, g, false);
        box(0.95, 0.05, 0.45, metal, 0, -0.33, 0, g);
        onFace(g, bx, bz, half + 0.06, f, 0.2, pick([-0.31, 0.31]) * W + 0.9, 0.14 + GH + UH - (k + 0.82) * 3); scene.add(g);
      }
    }
    // 소품 (보도 가장자리)
    propQueue.push([cx, cz]);
    lampSpots.push([cx + 12.6, cz + 12.6]);
  }

  // --- 소품 ---
  function placeProps(cx, cz, aptBlock = false) {
    const edges = [['px', 1, 0], ['nx', -1, 0], ['pz', 0, 1], ['nz', 0, -1]];
    for (const [, ex, ez] of edges) {
      const n = aptBlock ? 1 : 3 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const t = rr(-10, 10);
        const x = cx + ex * 11.4 + (ez ? t : 0), z = cz + ez * 11.4 + (ex ? t : 0);
        const kind = aptBlock ? 'tree' : pick(['trash', 'pots', 'cone', 'vending', 'clothes', 'tree', 'pots', 'table', 'bike', 'trash', 'cone']);
        prop(kind, x, z, Math.atan2(ex, ez));
      }
      // 주차된 차
      if (rnd() < 0.55) {
        const t = rr(-7, 7);
        const x = cx + ex * 12.75 + (ez ? t : 0), z = cz + ez * 12.75 + (ex ? t : 0);
        car(x, z, ex !== 0, rnd() < 0.25);
      }
    }
  }
  const potMat = M({ color: 0xa33a2a, roughness: 0.7 });
  const leafMats = [M({ color: 0x3f8a3a, roughness: 0.8 }), M({ color: 0x5aa03c, roughness: 0.8 })];
  const ginkgo = [M({ color: 0xe9b82a, roughness: 0.8 }), M({ color: 0xd9a01f, roughness: 0.8 })];
  const trunk = M({ color: 0x5a4636, roughness: 0.9 });
  const bagMats = [M({ color: 0xe9e9e4, roughness: 0.5 }), M({ color: 0x4a7fc9, roughness: 0.5 }), M({ color: 0x1e1f22, roughness: 0.4 })];
  const coneMat = M({ color: 0xf2661b, roughness: 0.6 });
  const whiteMat = M({ color: 0xf1f1ee, roughness: 0.6 });
  const clothMat = M({ color: 0x2f8a55, roughness: 0.6 });
  const redMat = M({ color: 0xc8322b, roughness: 0.6 });
  const blueMat = M({ color: 0x2d6cc0, roughness: 0.6 });
  const vendTex = canvasTex(128, 256, (ctx) => {
    ctx.fillStyle = '#d42a2a'; ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#f7f3e6'; ctx.fillRect(10, 14, 108, 120);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) { ctx.fillStyle = `hsl(${Math.random() * 360},70%,50%)`; ctx.fillRect(16 + c * 20, 22 + r * 37, 14, 28); }
    ctx.fillStyle = '#222'; ctx.fillRect(20, 190, 88, 34);
    ctx.fillStyle = '#fff'; ctx.font = `20px ${SIGN_FONT}`; ctx.textAlign = 'center'; ctx.fillText('음료 자판기', 64, 165);
  });
  const vendMat = M({ map: vendTex, roughness: 0.4 }); vendMat.emissiveMap = vendTex; vendMat.emissive.set(0xffffff); vendMat.emissiveIntensity = 0.45;
  const sphere = new THREE.SphereGeometry(1, 10, 8);
  const blob = new THREE.IcosahedronGeometry(1, 1);

  const treeTex = new THREE.TextureLoader().load('./img/tree.png'); treeTex.colorSpace = THREE.SRGBColorSpace; treeTex.anisotropy = 4;
  const treeMat = new THREE.MeshStandardMaterial({ map: treeTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
  const treeGeo = new THREE.PlaneGeometry(1, 1); treeGeo.translate(0, 0.5, 0);
  function tree(parent, x, z, h, shadow = true) {
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(treeGeo, treeMat); m.position.set(x, 0, z); m.rotation.y = (i / 3) * Math.PI + x; m.scale.set(h * 0.622, h, 1); m.castShadow = shadow && i === 0; parent.add(m); }
  }
  const glb = (name, len, yaw, g) => { const o = propInstance(name, len, yaw); if (o) g.add(o); return o; };
  function prop(kind, x, z, rot) {
    const g = new THREE.Group(); g.position.set(x, 0.14, z); g.rotation.y = rot; scene.add(g);
    if (kind === 'trash') {
      if (glb('trash', 1.25, rr(0, 6), g)) return;
      for (let i = 0; i < 4; i++) { const s = add(sphere, pick(bagMats), rr(-0.5, 0.5), 0.25, rr(-0.25, 0.25), g); s.scale.set(rr(0.28, 0.4), rr(0.25, 0.36), rr(0.28, 0.4)); }
    } else if (kind === 'pots') {
      for (let i = 0; i < 3; i++) {
        const px = -0.7 + i * 0.7;
        add(new THREE.CylinderGeometry(0.26, 0.2, 0.36, 10), potMat, px, 0.18, 0, g);
        const l = add(blob, pick(leafMats), px, 0.62, 0, g); l.scale.set(0.3, rr(0.3, 0.5), 0.3);
      }
    } else if (kind === 'cone') {
      add(new THREE.ConeGeometry(0.2, 0.65, 10), coneMat, 0, 0.33, 0, g); box(0.5, 0.05, 0.5, coneMat, 0, 0.025, 0, g);
      const st = add(new THREE.CylinderGeometry(0.115, 0.14, 0.12, 10), whiteMat, 0, 0.36, 0, g, false);
    } else if (kind === 'vending') {
      if (glb('vending', 1.9, 0, g)) return;
      const dark = M({ color: 0x8f1f1f, roughness: 0.5 });
      box(0.95, 1.85, 0.7, [dark, dark, dark, dark, vendMat, dark], 0, 0.93, -0.15, g);
    } else if (kind === 'clothes') {
      box(0.9, 1.5, 0.75, clothMat, 0, 0.75, -0.1, g); box(0.6, 0.22, 0.05, acDark, 0, 1.15, 0.28, g, false);
    } else if (kind === 'tree') {
      tree(g, 0, 0, rr(6.2, 7.4));
    } else if (kind === 'table') {
      const parasol = pick([redMat, blueMat]);
      add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 14), whiteMat, 0, 0.72, 0, g);
      add(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 6), metal, 0, 1.05, 0, g);
      add(new THREE.ConeGeometry(1.15, 0.45, 8), parasol, 0, 2.25, 0, g);
      for (const sx of [-0.72, 0.72]) { box(0.36, 0.04, 0.36, parasol, sx, 0.44, 0, g); box(0.32, 0.44, 0.04, parasol, sx, 0.22, 0.14, g); }
    } else if (kind === 'bike') {
      // 배달 스쿠터
      if (glb('scooter', 1.85, Math.PI / 2, g)) return;
      box(0.3, 0.3, 1.2, redMat, 0, 0.5, 0, g); box(0.5, 0.5, 0.5, whiteMat, 0, 0.95, -0.5, g);
      box(0.06, 0.6, 0.06, metal, 0, 0.85, 0.55, g); box(0.55, 0.05, 0.05, acDark, 0, 1.15, 0.55, g);
      for (const wz of [-0.5, 0.55]) { const w = add(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12), acDark, 0, 0.22, wz, g); w.rotation.z = Math.PI / 2; }
    }
  }

  const glass = M({ color: 0x1c2530, roughness: 0.15, metalness: 0.6 });
  const tire = M({ color: 0x18181a, roughness: 0.9 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1c2 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xd22020 });
  function car(x, z, alongZ, truck) {
    const g = new THREE.Group(); g.position.set(x, 0, z); if (!alongZ) g.rotation.y = Math.PI / 2; scene.add(g);
    const paint = truck ? M({ color: 0x2a5fb0, roughness: 0.45, metalness: 0.2 }) : M({ color: pick([0xf2f2f0, 0xc9cdd2, 0x1d1e22, 0x6b6f76, 0x7d1f24, 0xe9e4d6]), roughness: 0.35, metalness: 0.35 });
    const body3d = propInstance(truck ? 'truck' : 'sedan', truck ? 4.5 : 4.3, Math.PI / 2);
    if (body3d) g.add(body3d);
    else if (truck) {
      box(1.65, 0.3, 4.4, tire, 0, 0.5, 0, g); box(1.6, 1.15, 1.25, paint, 0, 1.15, 1.5, g);
      box(1.5, 0.5, 0.05, glass, 0, 1.42, 2.13, g, false); box(1.7, 0.38, 2.9, M({ color: 0x9aa0a6, roughness: 0.7 }), 0, 0.85, -0.65, g);
    } else {
      box(1.75, 0.62, 4.2, paint, 0, 0.62, 0, g); box(1.62, 0.52, 2.2, glass, 0, 1.16, -0.2, g); box(1.66, 0.06, 2.0, paint, 0, 1.44, -0.2, g);
    }
    if (!body3d) for (const sx of [-0.8, 0.8]) for (const sz of [-1.35, 1.35]) { const w = add(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14), tire, sx, 0.32, sz, g); w.rotation.z = Math.PI / 2; }
    if (!body3d) for (const sx of [-0.6, 0.6]) { box(0.35, 0.14, 0.05, lampMat, sx, 0.72, truck ? 2.14 : 2.11, g, false); box(0.35, 0.12, 0.05, tailMat, sx, 0.74, truck ? -2.11 : -2.11, g, false); }
    const hx = alongZ ? 0.95 : 2.2, hz = alongZ ? 2.2 : 0.95;
    colliders.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz });
  }

  for (const [cx, cz, ab] of propQueue) placeProps(cx, cz, ab);

  // --- 전봇대, 전선, 가로등 ---
  const poleMat = M({ color: 0x8b877f, roughness: 0.9 });
  const roadSign = canvasTex(256, 64, (ctx) => {
    ctx.fillStyle = '#1f4fa8'; ctx.fillRect(0, 0, 256, 64); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(3, 3, 250, 58);
    ctx.fillStyle = '#fff'; ctx.font = `34px ${SIGN_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('신현로', 92, 28);
    ctx.font = '15px sans-serif'; ctx.fillText('Sinhyeon-ro', 92, 52); ctx.font = `26px ${SIGN_FONT}`; ctx.fillText('65', 205, 34);
  });
  const glow = glowTex();
  const wirePts = [];
  const poles = [];
  for (const cx of blockCenters) for (const cz of blockCenters) {
    const px = cx + 12.5, pz = cz + 12.5;
    poles.push([px, pz]);
    add(new THREE.CylinderGeometry(0.14, 0.19, 9.5, 10), poleMat, px, 4.75, pz);
    if (cz === -15) { // 큰길(신현로) 도로명판
      const rm = new THREE.MeshBasicMaterial({ map: roadSign });
      const pl = box(1.9, 0.5, 0.05, [poleMat, poleMat, poleMat, poleMat, rm, rm], px + 1.1, 3.3, pz, scene, false);
    }
    box(2.2, 0.1, 0.1, metal, px, 8.9, pz); box(0.1, 0.1, 1.8, metal, px, 8.3, pz);
    if (rnd() < 0.6) add(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 10), M({ color: 0x9ea2a6, roughness: 0.5, metalness: 0.4 }), px + 0.45, 7.5, pz);
    // 전단지 띠
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10), M({ color: pick([0xf2e25a, 0xef6a5a, 0x6ac0ef]), roughness: 0.8 }), px, 1.5, pz, scene, false);
    // 가로등 팔 + 빛
    box(1.6, 0.07, 0.07, metal, px + 0.8, 6.6, pz);
    add(new THREE.SphereGeometry(0.16, 10, 8), lampMat, px + 1.6, 6.5, pz, scene, false);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(px + 2, 0.03, pz + 1.5); scene.add(pool);
  }
  // 전선 (처짐)
  const sag = (a, b, drop) => { const N = 10; for (let i = 0; i < N; i++) { const t0 = i / N, t1 = (i + 1) / N; for (const t of [t0, t1]) wirePts.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t); } };
  for (const [px, pz] of poles) {
    for (const [dx, dz] of [[30, 0], [0, 30]]) {
      const qx = px + dx, qz = pz + dz;
      if (qx > 60 || qz > 60) continue;
      for (let k = 0; k < 4; k++) {
        const off = (k - 1.5) * 0.45;
        sag([px + (dz ? off : 0), 8.9 - (k % 2) * 0.6, pz + (dx ? off : 0)], [qx + (dz ? off : 0), 8.9 - (k % 2) * 0.6, qz + (dx ? off : 0)], rr(0.7, 1.5));
      }
    }
    // 건물로 가는 인입선
    for (let k = 0; k < 3; k++) sag([px, 8.3, pz], [px + rr(-9, -3) * pick([1, -0.4]), rr(6, 10), pz + rr(-9, -3) * pick([1, -0.4])], rr(0.3, 0.8));
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x15161a })));

  // --- 외곽 담장 + 아파트 단지 ---
  const wt = wallTex(); wt.repeat.set(40, 1);
  const wallMat = M({ map: wt, roughness: 0.9 });
  for (const s of [-1, 1]) {
    box(134, 2.6, 0.5, wallMat, 0, 1.3, s * 64.2); box(0.5, 2.6, 134, wallMat, s * 64.2, 1.3, 0);
    box(134, 0.14, 2, paveMat, 0, 0.07, s * 63.5 + s * 0.2, scene, false);
  }
  const apt = imgs.apt ? { map: imgTex(imgs.apt), emissive: warmEmissive(imgs.apt) } : aptTex();
  const aptMat = M({ map: apt.map, emissiveMap: apt.emissive, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.8 });
  const aptTop = M({ color: 0xb7b3ab, roughness: 0.9 });
  const numTex = (n) => canvasTex(128, 64, (ctx) => { ctx.fillStyle = '#c9c6bf'; ctx.fillRect(0, 0, 128, 64); ctx.fillStyle = '#31507a'; ctx.font = `44px ${SIGN_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n, 64, 34); });
  // --- 현대모닝사이드 1차 (2002년 입주, 15층 판상형) ---
  const msFront = (imgs.apt_ms ? (() => { const t = imgTex(imgs.apt_ms); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); return t; })() : apt.map);
  const msMat = M({ map: msFront, roughness: 0.85 });
  if (imgs.apt_ms) { const em = warmEmissive(imgs.apt_ms); em.wrapS = em.wrapT = THREE.RepeatWrapping; em.repeat.set(2, 2); msMat.emissiveMap = em; msMat.emissive.set(0xffffff); msMat.emissiveIntensity = 0.5; }
  const gableMat = (n) => M({ roughness: 0.9, map: canvasTex(256, 1024, (ctx) => {
    ctx.fillStyle = '#e9e1cf'; ctx.fillRect(0, 0, 256, 1024);
    ctx.fillStyle = '#c4703f'; ctx.fillRect(0, 0, 34, 1024); ctx.fillStyle = '#d9a071'; ctx.fillRect(34, 0, 10, 1024);
    for (let y = 60; y < 1024; y += 68) { ctx.fillStyle = 'rgba(0,0,0,0.05)'; ctx.fillRect(0, y, 256, 2); }
    for (let y = 300; y < 1000; y += 68) { ctx.fillStyle = '#5d6b78'; ctx.fillRect(170, y, 40, 34); }
    ctx.fillStyle = '#2b4f8a'; ctx.textAlign = 'center'; ctx.font = `30px ${SIGN_FONT}`; ctx.fillText('현 대', 140, 70);
    ctx.font = `36px ${SIGN_FONT}`; ctx.fillText('모닝사이드', 146, 112);
    ctx.fillStyle = '#c4703f'; ctx.font = `92px ${SIGN_FONT}`; ctx.fillText(String(n), 146, 215);
    speckle(ctx, 256, 1024, 900, 0.05);
  }) });
  const hedgeMat = M({ color: 0x2f5a2c, roughness: 1 }), lotMat = M({ color: 0x3b3d42, roughness: 0.95 }), stoneMat = M({ color: 0x8d8a84, roughness: 0.85 });
  const ivory = M({ color: 0xe6dfcf, roughness: 0.9 });
  function tower(x, z, n, yaw = 0, W = 21, H = 42) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; scene.add(g);
    const gm = gableMat(n);
    box(W, H, 9.5, [gm, gm, aptTop, aptTop, msMat, msMat], 0, 0.14 + H / 2, 0, g);
    box(W + 0.3, 0.9, 9.8, ivory, 0, H + 0.59, 0, g);
    for (const sx of [-W / 4, W / 4]) { box(4.2, 3.4, 4.5, ivory, sx, H + 1.84, -1, g); box(2.6, 0.6, 1.9, M({ color: 0x2b4f8a, roughness: 0.6 }), sx, 2.9, 5.2, g); box(2.2, 2.5, 0.2, glass, sx, 1.4, 4.8, g, false); }
    return g;
  }
  let dong = 101;
  for (const [cx, cz] of aptQueue) {
    box(22.4, 0.02, 22.4, lotMat, cx, 0.15, cz, scene, false);
    tower(cx, cz - 4.5, dong++);
    // 생울타리 (정면은 출입구를 비워 둔다)
    for (const [dx, dz, sx, sz] of [[0, -11.3, 22.6, 0.7], [-11.3, 0, 0.7, 22.6], [11.3, 0, 0.7, 22.6], [-7.2, 11.3, 8.2, 0.7], [7.2, 11.3, 8.2, 0.7]]) box(sx, 0.95, sz, hedgeMat, cx + dx, 0.6, cz + dz);
    // 지상 주차장
    for (let i = -3; i <= 3; i++) box(0.1, 0.01, 4.4, whiteMat, cx + i * 2.7, 0.165, cz + 6.6, scene, false);
    const slots = [-2, -1, 0, 1, 2, 3].sort(() => rnd() - 0.5).slice(0, 2);
    for (const i of slots) car(cx + i * 2.7 - 1.35, cz + 6.6, true, false);
    tree(scene, cx - 9.2, cz + 2.5, rr(6.5, 8)); tree(scene, cx + 9.2, cz + 2.5, rr(6.5, 8));
  }
  // 정문: 단지 표지석 + 경비실 + 버스 정류장 (큰길 쪽)
  {
    const gx = 15, gz = -15 + 11.35;
    const st = canvasTex(512, 128, (ctx) => {
      ctx.fillStyle = '#8d8a84'; ctx.fillRect(0, 0, 512, 128); speckle(ctx, 512, 128, 2500, 0.12);
      ctx.fillStyle = '#1d2a44'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `58px ${SIGN_FONT}`; ctx.fillText('현대모닝사이드 1차', 256, 66);
    });
    const sm = M({ map: st, roughness: 0.8 });
    box(5.6, 1.5, 0.7, [stoneMat, stoneMat, stoneMat, stoneMat, sm, stoneMat], gx - 6.5, 0.9, gz + 0.35);
    box(2.2, 2.5, 2.2, ivory, gx + 2.6, 1.4, gz - 1.3); box(2.6, 0.18, 2.6, M({ color: 0x2b4f8a, roughness: 0.6 }), gx + 2.6, 2.74, gz - 1.3); box(1.4, 0.9, 0.06, glass, gx + 2.6, 1.7, gz - 0.18, scene, false);
    box(4.6, 0.08, 0.12, M({ color: 0xf2c21f, roughness: 0.6 }), gx - 0.2, 1.0, gz - 0.4); // 차단기
    const bs = canvasTex(512, 256, (ctx) => {
      ctx.fillStyle = '#f4f6f8'; ctx.fillRect(0, 0, 512, 256); ctx.fillStyle = '#1f4fa8'; ctx.fillRect(0, 0, 512, 70);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `40px ${SIGN_FONT}`; ctx.fillText('현대모닝사이드1차', 256, 50);
      ctx.fillStyle = '#1a1a1a'; ctx.font = `30px ${SIGN_FONT}`; ctx.fillText('17 · 17-1 · 119 · 520 · 521 · 522', 256, 120);
      ctx.fillStyle = '#c8322b'; ctx.fillText('광역 1150 · 1151 · 1500-2', 256, 168);
      ctx.fillStyle = '#555'; ctx.font = '24px sans-serif'; ctx.fillText('분당 · 서울 방면', 256, 220);
    });
    const bm = new THREE.MeshBasicMaterial({ map: bs }), bx0 = 45 - 3, bz0 = -15 + 11.2;
    box(4.4, 0.12, 1.7, metal, bx0, 2.6, bz0); for (const sx of [-2, 2]) box(0.1, 2.5, 0.1, metal, bx0 + sx, 1.39, bz0 - 0.7);
    box(4, 1.7, 0.06, [metal, metal, metal, metal, bm, metal], bx0, 1.45, bz0 - 0.72, scene, false); box(3.4, 0.08, 0.45, metal, bx0, 0.6, bz0 - 0.4);
  }
  // 담장 너머 107~111동과 이웃 단지
  [[-52, -92], [-22, -100], [10, -94], [40, -102], [72, -92]].forEach(([x, z]) => tower(x, z, dong++, 0, 24, 43));
  for (let i = 0; i < 9; i++) {
    const a = 0.25 + (i / 9) * Math.PI * 1.1, R = rr(105, 140);
    const x = Math.cos(a) * R, z = Math.abs(Math.sin(a)) * R * 0.9 + 20, h = rr(34, 52), wd = rr(20, 28);
    const b = box(wd, h, 11, [aptMat, aptMat, aptTop, aptTop, aptMat, aptMat], x, h / 2, z, scene, false);
    b.rotation.y = Math.round((Math.atan2(x, z) + Math.PI) / (Math.PI / 2)) * (Math.PI / 2);
  }
  // 담장 뒤 나무
  for (let i = 0; i < 60; i++) {
    const s = pick([-1, 1]), t = rr(-66, 66), d = rr(66.5, 72);
    const x = rnd() < 0.5 ? s * d : t, z = x === t ? s * d : t;
    tree(scene, x, z, rr(7, 10), false);
  }

  return { sky };
}
