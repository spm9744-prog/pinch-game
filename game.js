// 찌찌 떼기 — 게임 로직
import * as THREE from './vendor/three.module.js';
import { buildWorld, loadImages, colliders, NODES, RW, LIMIT, SUN_DIR } from './world.js';
import { makePerson, walkPose } from './people.js';
import { loadModels, syncPeople } from './models.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- 렌더러 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
$('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe6c3ad, 45, 260);
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 900);

scene.add(new THREE.HemisphereLight(0xbcd2f5, 0x8a7868, 1.7));
const sun = new THREE.DirectionalLight(0xffd3a0, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- 사운드 (WebAudio 합성) ----------
let actx = null, stretchOsc = null, stretchGain = null;
const bgm = new Audio('./audio/bgm.mp3'); bgm.loop = true; bgm.volume = 0.32; bgm.preload = 'auto';
let musicOn = true;
try { musicOn = localStorage.getItem('pinch-music') !== 'off'; } catch (e) {}
function setMusic(on) {
  musicOn = on;
  try { localStorage.setItem('pinch-music', on ? 'on' : 'off'); } catch (e) {}
  if (on && game.started) bgm.play().catch(() => {}); else bgm.pause();
  $('music').textContent = on ? '♪ 음악 켜짐 (M)' : '♪ 음악 꺼짐 (M)';
  $('music').classList.toggle('off', !on);
}
function audioInit() {
  if (actx) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    stretchOsc = actx.createOscillator(); stretchOsc.type = 'sawtooth';
    const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 4;
    stretchGain = actx.createGain(); stretchGain.gain.value = 0;
    stretchOsc.connect(f).connect(stretchGain).connect(actx.destination); stretchOsc.start();
  } catch (e) { actx = null; }
}
function tone(freq, freq2, dur, type = 'sine', vol = 0.2) {
  if (!actx) return;
  const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, hp = 400) {
  if (!actx) return;
  const n = Math.floor(actx.sampleRate * dur), buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = actx.createBufferSource(), g = actx.createGain(), f = actx.createBiquadFilter();
  f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol; s.buffer = buf;
  s.connect(f).connect(g).connect(actx.destination); s.start();
}
const sfx = {
  bump() { tone(120, 50, 0.25, 'sine', 0.5); noise(0.12, 0.25, 100); },
  pinch() { tone(900, 1500, 0.09, 'square', 0.12); tone(500, 300, 0.2, 'triangle', 0.15); },
  snap() { noise(0.18, 0.6, 1200); tone(700, 90, 0.45, 'sawtooth', 0.22); tone(180, 60, 0.3, 'sine', 0.5); },
  land() { tone(90, 40, 0.3, 'sine', 0.55); noise(0.15, 0.3, 80); },
  ko() { [660, 880, 1320].forEach((f, i) => setTimeout(() => tone(f, f, 0.18, 'triangle', 0.18), i * 90)); },
  whiff() { noise(0.1, 0.1, 2500); },
  taunt() { [520, 660, 520, 780].forEach((f, i) => setTimeout(() => tone(f, f * 1.08, 0.09, 'square', 0.05), i * 85)); },
  stretch(power) {
    if (!actx) return;
    stretchGain.gain.setTargetAtTime(power > 0 ? 0.05 + power * 0.06 : 0, actx.currentTime, 0.03);
    stretchOsc.frequency.setTargetAtTime(110 + power * 520 + Math.random() * 25, actx.currentTime, 0.03);
  },
};

// ---------- 충돌/길찾기 ----------
function blocked(x, z, r) {
  if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT) return true;
  for (const c of colliders) if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
  return false;
}
// 축별 슬라이딩 이동. 실제 이동 거리 반환
function moveWithCollision(pos, dx, dz, r = 0.4) {
  const ox = pos.x, oz = pos.z;
  if (!blocked(pos.x + dx, pos.z, r)) pos.x += dx;
  if (!blocked(pos.x, pos.z + dz, r)) pos.z += dz;
  return Math.hypot(pos.x - ox, pos.z - oz);
}
const nearNode = (v) => NODES.reduce((b, n) => (Math.abs(n - v) < Math.abs(b - v) ? n : b), NODES[0]);
const onV = (p) => { const n = nearNode(p.x); return Math.abs(p.x - n) <= RW ? n : null; }; // 세로 도로(x 고정)
const onH = (p) => { const n = nearNode(p.z); return Math.abs(p.z - n) <= RW ? n : null; };
const stepNode = (n, dir) => clamp(n + dir * 30, -60, 60);
// 목표 지점으로 가기 위한 다음 웨이포인트 (도로 격자 위)
function seekPoint(p, t, out) {
  const vx = onV(p), hz = onH(p), tvx = onV(t), thz = onH(t);
  if ((vx !== null && tvx === vx) || (hz !== null && thz === hz)) return out.set(t.x, 0, t.z);
  const cands = [];
  if (vx !== null && hz !== null) {
    cands.push([vx, stepNode(hz, Math.sign(t.z - p.z) || 1)], [stepNode(vx, Math.sign(t.x - p.x) || 1), hz]);
  } else if (vx !== null) {
    const lo = Math.floor((p.z + 60) / 30) * 30 - 60; cands.push([vx, lo], [vx, Math.min(60, lo + 30)]);
  } else if (hz !== null) {
    const lo = Math.floor((p.x + 60) / 30) * 30 - 60; cands.push([lo, hz], [Math.min(60, lo + 30), hz]);
  } else return out.set(nearNode(p.x), 0, nearNode(p.z));
  let best = null, bd = 1e9;
  for (const [x, z] of cands) {
    const d = Math.hypot(x - p.x, z - p.z) + Math.abs(x - t.x) + Math.abs(z - t.z);
    if (d < bd && Math.hypot(x - p.x, z - p.z) > 0.3) { bd = d; best = [x, z]; }
  }
  return best ? out.set(best[0], 0, best[1]) : out.set(t.x, 0, t.z);
}
// 도망: 플레이어에게서 멀어지는 교차로 선택
function fleeGoal(p, from) {
  const vx = onV(p), hz = onH(p);
  const cands = [];
  const atNode = vx !== null && hz !== null && Math.abs(p.x - vx) < 1 && Math.abs(p.z - hz) < 1;
  if (atNode) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = vx + dx * 30, z = hz + dz * 30;
      if (Math.abs(x) <= 60 && Math.abs(z) <= 60) cands.push([x, z]);
    }
  } else if (vx !== null) {
    const lo = Math.floor((p.z + 60) / 30) * 30 - 60; cands.push([vx, lo], [vx, Math.min(60, lo + 30)]);
  } else if (hz !== null) {
    const lo = Math.floor((p.x + 60) / 30) * 30 - 60; cands.push([lo, hz], [Math.min(60, lo + 30), hz]);
  } else cands.push([nearNode(p.x), nearNode(p.z)]);
  let best = cands[0], bs = -1e9;
  const tx = from.x - p.x, tz = from.z - p.z, tl = Math.hypot(tx, tz) || 1;
  for (const [x, z] of cands) {
    const gx = x - p.x, gz = z - p.z, gl = Math.hypot(gx, gz) || 1;
    const toward = (gx * tx + gz * tz) / (gl * tl);
    let s = Math.hypot(x - from.x, z - from.z) + Math.random() * 6;
    if (toward > 0.6 && tl < 26) s -= 100; // 플레이어 쪽으로는 안 감
    if (gl < 0.5) s -= 50;
    if (s > bs) { bs = s; best = [x, z]; }
  }
  return new THREE.Vector3(best[0], 0, best[1]);
}
const turnTo = (cur, target, rate) => {
  let d = ((target - cur + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return cur + clamp(d, -rate, rate);
};

// ---------- DOM 말풍선/팝업 ----------
const floats = [];
const tmpV = new THREE.Vector3();
function floatText(getPos, text, dur = 1.4, cls = 'bubble') {
  const el = document.createElement('div'); el.className = 'float ' + cls; el.textContent = text;
  $('floats').appendChild(el); floats.push({ el, getPos, t: 0, dur, rise: cls !== 'bubble' });
}
function updateFloats(dt) {
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i]; f.t += dt;
    if (f.t > f.dur) { f.el.remove(); floats.splice(i, 1); continue; }
    tmpV.copy(f.getPos()); if (f.rise) tmpV.y += f.t * 1.2;
    tmpV.project(camera);
    const vis = tmpV.z < 1 && Math.abs(tmpV.x) < 1.2 && Math.abs(tmpV.y) < 1.2;
    f.el.style.display = vis ? '' : 'none';
    f.el.style.left = ((tmpV.x * 0.5 + 0.5) * innerWidth) + 'px';
    f.el.style.top = ((-tmpV.y * 0.5 + 0.5) * innerHeight) + 'px';
    f.el.style.opacity = String(clamp((f.dur - f.t) / 0.3, 0, 1));
  }
}
let bannerT = 0;
function banner(text, dur = 2.2) { $('banner').textContent = text; $('banner').classList.add('show'); bannerT = dur; }

// ---------- 게임 상태 ----------
const keys = {};
const player = { person: null, pos: new THREE.Vector3(0, 0, 8), heading: Math.PI, speed: 0, stamina: 100, stun: 0, kx: 0, kz: 0, armRaise: 0 };
const peds = [];
const WAVE = 5;            // 한 번에 등장하는 건달 수
let thugs = [];            // 현재 웨이브의 건달들
let held = null;           // 지금 붙잡고 있는 건달
const CATCHABLE = ['flee', 'taunt', 'ouch', 'loiter'];
const game = { started: false, score: 0, ko: 0, level: 1, best: 0, bestDist: 0, shake: 0, respawn: 0, time: 0 };
try { game.best = Number(localStorage.getItem('pinch-best') || 0) || 0; } catch (e) {}

const bandMat = new THREE.MeshStandardMaterial({ color: 0xe8b792, roughness: 0.6 });
const bandGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
const bands = [0, 1].map(() => { const m = new THREE.Mesh(bandGeo, bandMat); m.castShadow = true; m.visible = false; return m; });
const tips = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshStandardMaterial({ color: 0xc9756b, roughness: 0.6 })); m.visible = false; return m; });
const starGeo = new THREE.OctahedronGeometry(0.09), starMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
const markerGeo = new THREE.ConeGeometry(0.22, 0.45, 4), markerMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
const UP = new THREE.Vector3(0, 1, 0), a3 = new THREE.Vector3(), b3 = new THREE.Vector3(), c3 = new THREE.Vector3();
function setBand(mesh, a, b, r) {
  c3.subVectors(b, a); const len = c3.length();
  mesh.position.copy(a).addScaledVector(c3, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, c3.normalize());
  mesh.scale.set(r, Math.max(len, 0.001), r);
}

const BUMP_LINES = ['어이쿠~ 미안~ ㅋ', '앞 좀 보고 다녀라~', '뭘 봐?', '좁다 좁아~', '어깨 좀 치우지?'];
const TAUNTS = ['메롱~', '못 잡겠지~', '느려 터졌네 ㅋ', '헥헥… 아직이야?', '여기야 여기~', '어깨 아프냐? ㅋㅋ', '잡아봐라~ 용용 죽겠지', '그 다리로 뛰는 거야?', '에베베베~', '형이 한 수 가르쳐줄까?', '운동 좀 해라~'];
const TAUNTS_HELD = ['야! 우리 형님 놔줘!', '어어, 그건 반칙이지!', '형님 버텨요!! ㅋㅋ', '다음은 나 아니지…?'];
const OUCH = ['아얏!', '악!', '아 따가!', '으악!'];
const STRETCH_LINES = ['어어어…?!', '자, 잠깐만요!!', '혀, 형님 잘못했어요!!', '살려주세요오오!!!', '놓지 마!! 제발 놓지 마!!!'];

function spawnWave() {
  // 플레이어에게서 먼 교차로 5곳에 한 명씩 등장
  const nodes = [];
  for (const x of NODES) for (const z of NODES) nodes.push([x, z, Math.hypot(x - player.pos.x, z - player.pos.z) + Math.random() * 12]);
  nodes.sort((a, b) => b[2] - a[2]);
  const spots = nodes.filter((n) => n[2] > 28).sort(() => Math.random() - 0.5).slice(0, WAVE);
  while (spots.length < WAVE) spots.push(nodes[spots.length]);
  spots.sort((a, b) => a[2] - b[2]); // 가장 가까운 한 명이 어깨빵 담당
  thugs = spots.map(([x, z], i) => {
    const person = makePerson({ thug: true, shirt: pick([0xf4f4f0, 0xf4f4f0, 0xe9dfc8, 0xd9e4ea]), pants: pick([0x1d1e22, 0x3d4a66, 0x6b1f24, 0x2f5d3a]), hair: pick([0x16130f, 0x8a5a1a, 0xc9a23a]) });
    scene.add(person.group);
    const stars = [0, 1, 2].map(() => { const m = new THREE.Mesh(starGeo, starMat); m.visible = false; scene.add(m); return m; });
    const marker = new THREE.Mesh(markerGeo, markerMat); marker.rotation.x = Math.PI; marker.visible = false; scene.add(marker);
    return {
      person, stars, marker, pos: new THREE.Vector3(x, 0, z), heading: Math.random() * 6, state: i === 0 ? 'approach' : 'loiter', t: 0, speed: 0,
      goal: new THREE.Vector3(), fleeGoal: null, pinches: 0, power: 0, hold: 0, vel: new THREE.Vector3(), spin: 0,
      tauntIn: 1.5 + i * 0.9 + Math.random() * 2, back: 'flee', fleeSpeed: Math.min(7.9, 6.0 + game.level * 0.22 + Math.random() * 0.4), y: 0, startFly: new THREE.Vector3(), lineI: 0, bounced: false,
    };
  });
  banner(game.level === 1 ? `신현동에 건달 ${WAVE}명이 나타났다…` : `${game.level}번째 패거리 ${WAVE}명 등장!`, 2.4);
}
function removeThug(T) {
  scene.remove(T.person.group, T.marker, ...T.stars);
  thugs = thugs.filter((x) => x !== T);
  if (held === T) { held = null; bands.forEach((b) => (b.visible = false)); tips.forEach((b) => (b.visible = false)); }
}
// 붙잡을 수 있는 건달 중 가장 가까운 한 명
function nearestCatchable() {
  let best = null, bd = 1e9;
  for (const T of thugs) if (CATCHABLE.includes(T.state)) {
    const d = Math.hypot(T.pos.x - player.pos.x, T.pos.z - player.pos.z);
    if (d < bd) { bd = d; best = T; }
  }
  return best ? { T: best, d: bd } : null;
}
const headPos = (ent, h = 2.15) => () => tmpHead.set(ent.pos.x, (ent.y || 0) + h, ent.pos.z);
const tmpHead = new THREE.Vector3();

// ---------- 입력 ----------
const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyA'];
addEventListener('keydown', (e) => {
  if (GAME_KEYS.includes(e.code)) e.preventDefault();
  if (!game.started) { if (e.code === 'Enter' || e.code === 'Space') start(); return; }
  if (e.repeat) return;
  if (e.code === 'KeyM') { setMusic(!musicOn); return; }
  keys[e.code] = true;
  if (e.code === 'KeyA') onADown();
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyA') onAUp(); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; onAUp(); });
$('start').addEventListener('click', start);
$('music').addEventListener('click', (e) => { e.stopPropagation(); setMusic(!musicOn); });
// 터치 버튼 (모바일)
document.querySelectorAll('[data-key]').forEach((b) => {
  const code = b.dataset.key;
  const down = (e) => { e.preventDefault(); if (!game.started) return; keys[code] = true; if (code === 'KeyA') onADown(); };
  const up = (e) => { e.preventDefault(); keys[code] = false; if (code === 'KeyA') onAUp(); };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
});

function start() {
  if (game.started) return;
  game.started = true; audioInit(); setMusic(musicOn);
  $('start').classList.add('hide'); $('hud').classList.remove('hide');
  spawnWave();
}

function onADown() {
  if (held || player.stun > 0) return;
  const near = nearestCatchable();
  if (near && near.d < 2.2) {
    const thug = near.T, d = near.d;
    held = thug;
    thug.state = 'grabbed'; thug.t = 0; thug.hold = 0; thug.power = 0; thug.lineI = 0;
    // 마주 보게 정렬
    const dx = (thug.pos.x - player.pos.x) / (d || 1), dz = (thug.pos.z - player.pos.z) / (d || 1);
    thug.pos.set(player.pos.x + dx * 1.15, 0, player.pos.z + dz * 1.15);
    player.heading = Math.atan2(dx, dz); thug.heading = player.heading + Math.PI;
    sfx.pinch();
  } else {
    player.armRaise = 0.25; sfx.whiff();
    if (near && near.d < 6) floatText(headPos(player, 2.0), '더 가까이!', 0.7, 'hint');
  }
}
function onAUp() {
  const thug = held;
  if (!thug) return;
  if (thug.state === 'grabbed') { // 짧게 누름 = 꼬집기
    thug.state = 'ouch'; thug.t = 0; thug.pinches++; held = null;
    const pts = 100 * thug.pinches;
    game.score += pts; game.shake = Math.max(game.shake, 0.15);
    floatText(headPos(thug), pick(OUCH), 0.9);
    floatText(headPos(thug, 1.5), `꼬집! +${pts}`, 1.0, 'score');
    sfx.pinch(); bands.forEach((b) => (b.visible = false)); tips.forEach((b) => (b.visible = false));
  } else if (thug.state === 'stretch') { // 길게 누르다 뗌 = 새총 발사
    thug.state = 'snap'; thug.t = 0; sfx.stretch(0);
  }
}

// ---------- 업데이트 ----------
function updatePlayer(dt) {
  const p = player, per = p.person;
  const locked = !!held;
  let spd = 0;
  if (p.stun > 0) {
    p.stun -= dt; moveWithCollision(p.pos, p.kx * dt, p.kz * dt); p.kx *= 0.9; p.kz *= 0.9;
  } else if (!locked) {
    const turn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
    p.heading += turn * 2.7 * dt;
    const fwd = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
    const sprint = keys.Space && fwd > 0 && p.stamina > 0;
    const target = fwd > 0 ? (sprint ? 8.8 : 4.7) : fwd < 0 ? -2.6 : 0;
    p.speed = lerp(p.speed, target, 1 - Math.exp(-10 * dt));
    if (sprint) p.stamina = Math.max(0, p.stamina - 17 * dt); else p.stamina = Math.min(100, p.stamina + (fwd ? 14 : 24) * dt);
    moveWithCollision(p.pos, Math.sin(p.heading) * p.speed * dt, Math.cos(p.heading) * p.speed * dt);
    spd = Math.abs(p.speed);
  } else p.speed = 0;
  per.group.position.copy(p.pos); per.group.rotation.y = p.heading;
  walkPose(per, dt, spd);
  if (p.stun > 0) per.pivot.rotation.z = Math.sin(p.stun * 20) * 0.25; else per.pivot.rotation.z = 0;
  // 팔 들기
  if (locked) { per.armL.rotation.x = per.armR.rotation.x = -Math.PI / 2; per.armL.rotation.z = 0.12; per.armR.rotation.z = -0.12; per.pivot.rotation.x = -0.25 * (held.power || 0); }
  else if (p.armRaise > 0) { p.armRaise -= dt; per.armR.rotation.x = -Math.PI / 2; }
}

function updateThug(T, dt) {
  const per = T.person, P = player.pos;
  T.t += dt;
  const dx = P.x - T.pos.x, dz = P.z - T.pos.z, dist = Math.hypot(dx, dz);
  let moveSpeed = 0;
  per.pivot.rotation.z = 0; per.pivot.position.y = 0.95; per.headMat.color.copy(per.baseSkin);
  const steer = (goal, speed) => {
    const gx = goal.x - T.pos.x, gz = goal.z - T.pos.z, gl = Math.hypot(gx, gz);
    if (gl < 0.05) return gl;
    T.heading = turnTo(T.heading, Math.atan2(gx, gz), 9 * dt);
    const st = Math.min(gl, speed * dt);
    T.pos.x += (gx / gl) * st; T.pos.z += (gz / gl) * st; moveSpeed = speed;
    return gl;
  };

  switch (T.state) {
    case 'approach': {
      seekPoint(T.pos, P, T.goal); steer(T.goal, 5.3 + game.level * 0.1);
      if (dist < 0.95 && !held && player.stun <= 0) {
        T.state = 'bump'; T.t = 0;
        const l = dist || 1; player.stun = 0.55; player.kx = (dx / l) * 7 + (dz / l) * 3; player.kz = (dz / l) * 7 - (dx / l) * 3;
        game.shake = 0.5; sfx.bump();
        floatText(headPos(T), pick(BUMP_LINES), 1.6);
        floatText(headPos(player, 2.0), '퍽!', 0.7, 'impact');
        banner('어깨빵 당했다! 쫓아가서 A 버튼!', 2.6);
      }
      break;
    }
    case 'bump':
      T.heading = turnTo(T.heading, Math.atan2(dx, dz), 6 * dt);
      if (T.t > 0.9) { T.state = 'flee'; T.fleeGoal = null; }
      break;
    case 'loiter': { // 플레이어 주변을 맴돌며 약올리다가, 다가오면 도망
      const g = T.fleeGoal;
      if (!g || Math.hypot(g.x - T.pos.x, g.z - T.pos.z) < 0.4) {
        const nx = nearNode(T.pos.x), nz = nearNode(T.pos.z);
        let n = [nx, nz];
        if (Math.hypot(nx - T.pos.x, nz - T.pos.z) <= 1) {
          // 플레이어와 18m쯤 떨어진 자리를 찾아 어슬렁거린다
          let bs = 1e9;
          for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const x = nx + ax * 30, z = nz + az * 30;
            if (Math.abs(x) > 60 || Math.abs(z) > 60) continue;
            const sc = Math.abs(Math.hypot(x - P.x, z - P.z) - 18) + Math.random() * 14;
            if (sc < bs) { bs = sc; n = [x, z]; }
          }
        }
        T.fleeGoal = new THREE.Vector3(n[0], 0, n[1]);
      }
      steer(T.fleeGoal, dist > 30 ? 4.2 : 2.2);
      T.tauntIn -= dt;
      if (dist < 10) { T.state = 'flee'; T.fleeGoal = null; floatText(headPos(T), pick(['헉, 들켰다!', '튀어!', '온다 온다!!', '어이쿠야!']), 1.2); }
      else if (T.tauntIn <= 0 && dist < 45) { T.state = 'taunt'; T.t = 0; T.back = 'loiter'; floatText(headPos(T), pick(held ? TAUNTS_HELD : TAUNTS), 1.6); if (dist < 28) sfx.taunt(); }
      break;
    }
    case 'flee': {
      const g = T.fleeGoal;
      const needNew = !g || Math.hypot(g.x - T.pos.x, g.z - T.pos.z) < 0.4 ||
        (dist < 7 && ((g.x - T.pos.x) * dx + (g.z - T.pos.z) * dz) > 0 && Math.hypot(g.x - T.pos.x, g.z - T.pos.z) > dist * 0.5);
      if (needNew && (T.replan || 0) <= 0) { T.fleeGoal = fleeGoal(T.pos, P); T.replan = 0.35; }
      T.replan = (T.replan || 0) - dt;
      steer(T.fleeGoal, T.fleeSpeed);
      T.tauntIn -= dt;
      if (dist > 26) { T.state = 'loiter'; T.fleeGoal = null; break; }
      if (T.tauntIn <= 0 && dist > 7.5) { T.state = 'taunt'; T.t = 0; T.back = 'flee'; floatText(headPos(T), pick(held ? TAUNTS_HELD : TAUNTS), 1.5); sfx.taunt(); }
      break;
    }
    case 'taunt':
      T.heading = turnTo(T.heading, Math.atan2(dx, dz), 8 * dt);
      per.armL.rotation.z = -2.4 + Math.sin(T.t * 14) * 0.3; per.armR.rotation.z = 2.4 - Math.sin(T.t * 14) * 0.3;
      per.pivot.rotation.z = Math.sin(T.t * 10) * 0.15;
      if (T.t > 1.6 || dist < (T.back === 'loiter' ? 10 : 4.5)) { T.state = dist < 10 ? 'flee' : (T.back || 'flee'); T.fleeGoal = null; T.tauntIn = 2.5 + Math.random() * 3.5; }
      break;
    case 'ouch':
      per.pivot.position.y = 0.95 + Math.sin(Math.min(1, T.t / 0.45) * Math.PI) * 0.45;
      per.headMat.color.lerpColors(per.baseSkin, RED, 0.5);
      per.armL.rotation.x = per.armR.rotation.x = -1.6; per.armL.rotation.z = 0.7; per.armR.rotation.z = -0.7;
      if (T.t > 0.75) { T.state = 'flee'; T.fleeGoal = null; }
      break;
    case 'grabbed':
      T.hold += dt;
      if (T.hold > 0.22) { T.state = 'stretch'; floatText(headPos(T), STRETCH_LINES[0], 1.0); T.lineI = 1; }
      break;
    case 'stretch': {
      T.hold += dt;
      T.power = clamp((T.hold - 0.22) / 2.8, 0, 1);
      const l = dist || 1, bx = dx / l, bz = dz / l; // 건달→플레이어 방향 = 플레이어 후퇴 방향
      if (T.power < 1) {
        const want = 2.7 * dt, got = moveWithCollision(P, bx * want, bz * want);
        if (got < want * 0.5) moveWithCollision(T.pos, -bx * (want - got), -bz * (want - got));
      }
      player.heading = Math.atan2(-bx, -bz); T.heading = Math.atan2(bx, bz);
      if (T.lineI < STRETCH_LINES.length && T.power > T.lineI * 0.24) { floatText(headPos(T), STRETCH_LINES[T.lineI], 1.0); T.lineI++; }
      sfx.stretch(Math.max(0.05, T.power));
      if (T.power >= 1) game.shake = Math.max(game.shake, 0.12);
      if (T.hold > 0.22 + 2.8 + 2.2) { T.state = 'snap'; T.t = 0; sfx.stretch(0); floatText(headPos(player, 2), '손에 쥐가…!', 0.9, 'hint'); }
      break;
    }
    case 'snap':
      if (T.t > 0.12) launch(T);
      break;
    case 'fly': {
      T.vel.y -= 24 * dt; T.y += T.vel.y * dt;
      const ox = T.pos.x, oz = T.pos.z;
      T.pos.x += T.vel.x * dt; if (blocked(T.pos.x, T.pos.z, 0.4)) { T.pos.x = ox; T.vel.x *= -0.45; sfx.land(); }
      T.pos.z += T.vel.z * dt; if (blocked(T.pos.x, T.pos.z, 0.4)) { T.pos.z = oz; T.vel.z *= -0.45; sfx.land(); }
      per.pivot.rotation.x -= T.spin * dt;
      per.headMat.color.copy(RED);
      if (T.y <= 0 && T.vel.y < 0) {
        T.y = 0; sfx.land(); game.shake = Math.max(game.shake, 0.3);
        if (!T.bounced && Math.abs(T.vel.y) > 5) { T.bounced = true; T.vel.y *= -0.35; T.vel.x *= 0.5; T.vel.z *= 0.5; }
        else knockedOut(T);
      }
      break;
    }
    case 'down':
      if (T.t > 3.2) { removeThug(T); if (!thugs.length) { game.level++; game.respawn = 1.0; } return; }
      break;
  }

  // 자세
  per.group.position.set(T.pos.x, T.y, T.pos.z); per.group.rotation.y = T.heading;
  if (['approach', 'flee', 'bump', 'loiter'].includes(T.state)) walkPose(per, dt, moveSpeed);
  if (T.state === 'grabbed' || T.state === 'stretch' || T.state === 'snap') {
    const w = T.state === 'stretch' ? T.power : 0;
    per.pivot.rotation.x = 0.1 + w * 0.42;
    per.pivot.rotation.z = Math.sin(T.t * 30) * 0.05 * (0.3 + w);
    per.armL.rotation.x = per.armR.rotation.x = 0;
    per.armL.rotation.z = -2.2 + Math.sin(T.t * 22) * 0.5; per.armR.rotation.z = 2.2 - Math.sin(T.t * 22 + 1) * 0.5;
    per.legL.rotation.x = -0.3; per.legR.rotation.x = -0.3;
    // 당길수록 새파랗게 질린다
    per.headMat.color.lerpColors(per.baseSkin, T.state === 'snap' ? RED : PALE, T.state === 'snap' ? 0.6 : w * 0.85);
    per.legL.rotation.x = -0.3 + Math.sin(T.t * 34) * 0.12 * w; per.legR.rotation.x = -0.3 - Math.sin(T.t * 34) * 0.12 * w;
  }
  if (T.state === 'down') {
    per.pivot.rotation.x = -Math.PI / 2; per.pivot.position.y = 0.24;
    per.armL.rotation.set(0, 0, -1.3); per.armR.rotation.set(0, 0, 1.3); per.legL.rotation.x = 0.25; per.legR.rotation.x = -0.15;
    T.stars.forEach((s, i) => {
      const a = T.t * 4 + (i * Math.PI * 2) / 3; s.visible = true;
      s.position.set(T.pos.x + Math.sin(T.heading) * -1.0 + Math.cos(a) * 0.35, 0.75 + Math.sin(T.t * 6 + i) * 0.05, T.pos.z + Math.cos(T.heading) * -1.0 + Math.sin(a) * 0.35);
      s.rotation.y = a * 2;
    });
  }
  if (per.setFear) per.setFear(T.state === 'stretch' ? T.power : T.state === 'grabbed' ? 0 : (T.state === 'snap' || T.state === 'fly') ? 1 : T.state === 'down' ? 'ko' : null);
  if (T === held) updateBands();
  // 표적 마커
  const marker = T.marker;
  marker.visible = CATCHABLE.includes(T.state);
  marker.position.set(T.pos.x, 2.75 + Math.sin(game.time * 6) * 0.1, T.pos.z); marker.rotation.y += dt * 3;
}
const RED = new THREE.Color(0xff4a3a), PALE = new THREE.Color(0x9fc0f0);

function updateBands() {
  const T = held, on = ['grabbed', 'stretch', 'snap'].includes(T.state);
  bands.forEach((b) => (b.visible = on)); tips.forEach((b) => (b.visible = on));
  if (!on) return;
  const per = T.person, pp = player.person;
  per.group.updateMatrixWorld(true); pp.group.updateMatrixWorld(true);
  [[per.chestL, pp.handR], [per.chestR, pp.handL]].forEach(([chest, hand], i) => {
    chest.getWorldPosition(a3); hand.getWorldPosition(b3);
    if (T.state === 'snap') { const k = clamp(T.t / 0.12, 0, 1); b3.lerp(a3, k * k); }
    const len = a3.distanceTo(b3);
    setBand(bands[i], a3, b3, Math.max(0.011, 0.034 / Math.sqrt(1 + len * 1.6)));
    tips[i].position.copy(b3);
  });
}

function launch(T) {
  const P = player.pos;
  if (held === T) { held = null; bands.forEach((b) => (b.visible = false)); tips.forEach((b) => (b.visible = false)); }
  let dx = T.pos.x - P.x, dz = T.pos.z - P.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const pw = T.power;
  T.state = 'fly'; T.t = 0; T.y = 0.05; T.bounced = false;
  T.vel.set(dx * (5 + 17 * pw), 5.5 + 7 * pw, dz * (5 + 17 * pw)); T.spin = 6 + 12 * pw;
  T.startFly.copy(T.pos);
  game.shake = 0.35 + pw * 0.6; sfx.snap();
  $('flash').classList.remove('go'); void $('flash').offsetWidth; $('flash').classList.add('go');
  floatText(headPos(T, 1.6), pw > 0.75 ? '쫘아악!!!' : pw > 0.35 ? '짝!!' : '틱!', 1.0, 'impact');
  floatText(headPos(T, 2.3), pick(['끄아아악!!', '으아아아!!', '엄마아아!!']), 1.2);
}
function knockedOut(T) {
  T.state = 'down'; T.t = 0;
  const flown = T.pos.distanceTo(T.startFly);
  const pts = Math.round((300 + T.power * 1200) * (1 + T.pinches * 0.25) + flown * 20);
  game.score += pts; game.ko++; game.bestDist = Math.max(game.bestDist, flown);
  if (game.score > game.best) { game.best = game.score; try { localStorage.setItem('pinch-best', String(game.best)); } catch (e) {} }
  sfx.ko();
  floatText(headPos(T, 1.6), `K.O.! +${pts}`, 2.2, 'score big');
  banner(`새총 명중! 비거리 ${flown.toFixed(1)}m` + (T.pinches ? ` · 꼬집기 보너스 x${(1 + T.pinches * 0.25).toFixed(2)}` : '') + ` · 남은 건달 ${thugs.filter((x) => x.state !== 'down').length}명`, 2.8);
}

function updatePeds(dt) {
  for (const d of peds) {
    const gx = d.goal.x - d.pos.x, gz = d.goal.z - d.pos.z, gl = Math.hypot(gx, gz);
    if (gl < 0.3) {
      // 다음 교차로 (되돌아가기는 피함)
      const opts = [];
      for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = d.node[0] + ax * 30, z = d.node[1] + az * 30;
        if (Math.abs(x) <= 60 && Math.abs(z) <= 60 && !(x === d.prev[0] && z === d.prev[1])) opts.push([x, z]);
      }
      const n = pick(opts); d.prev = d.node; d.node = n;
      d.goal.set(n[0] + d.lane * (n[0] === d.prev[0] ? 1 : 0) * 1, 0, n[1] + d.lane * (n[1] === d.prev[1] ? 1 : 0));
      d.goal.set(n[0] + d.lane, 0, n[1] + d.lane);
      continue;
    }
    d.heading = turnTo(d.heading, Math.atan2(gx, gz), 5 * dt);
    const st = Math.min(gl, d.speed * dt); d.pos.x += (gx / gl) * st; d.pos.z += (gz / gl) * st;
    d.person.group.position.copy(d.pos); d.person.group.rotation.y = d.heading;
    walkPose(d.person, dt, d.speed);
  }
}

const camPos = new THREE.Vector3(0, 6, 20), camLook = new THREE.Vector3(), desired = new THREE.Vector3(), focus = new THREE.Vector3();
function updateCamera(dt) {
  const p = player.pos, fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  const thug = held || thugs.find((x) => x.state === 'fly') || thugs.find((x) => x.state === 'down' && x.t < 1.6);
  const st = !!held;
  const watch = !st && !!thug;
  if (st) {
    focus.set((p.x + thug.pos.x) / 2, 1.4, (p.z + thug.pos.z) / 2);
    const d = Math.hypot(p.x - thug.pos.x, p.z - thug.pos.z);
    desired.set(focus.x - fx * (2.6 + d * 0.55) + fz * 2.3, 2.6 + d * 0.22, focus.z - fz * (2.6 + d * 0.55) - fx * 2.3);
  } else if (watch) {
    focus.set(lerp(p.x, thug.pos.x, 0.6), 1.3 + thug.y * 0.5, lerp(p.z, thug.pos.z, 0.6));
    desired.set(p.x - fx * 5.5 + fz * 1.2, 3.4, p.z - fz * 5.5 - fx * 1.2);
  } else {
    focus.set(p.x + fx * 1.5, 1.55, p.z + fz * 1.5);
    desired.set(p.x - fx * 6.2, 3.5, p.z - fz * 6.2);
  }
  // 건물 속으로 들어가지 않게
  const from = a3.set(p.x, 0, p.z);
  let ok = 0;
  for (let i = 1; i <= 14; i++) {
    const t = i / 14, x = lerp(from.x, desired.x, t), z = lerp(from.z, desired.z, t);
    if (blockedCam(x, z)) break; ok = t;
  }
  desired.x = lerp(from.x, desired.x, ok); desired.z = lerp(from.z, desired.z, ok);
  const k = 1 - Math.exp(-5.5 * dt);
  camPos.lerp(desired, k); camLook.lerp(focus, 1 - Math.exp(-9 * dt));
  camera.position.copy(camPos);
  if (game.shake > 0) {
    game.shake = Math.max(0, game.shake - dt * 1.6);
    camera.position.x += (Math.random() - 0.5) * game.shake * 0.5; camera.position.y += (Math.random() - 0.5) * game.shake * 0.5;
  }
  camera.lookAt(camLook);
  // 그림자/하늘이 플레이어를 따라감
  sun.target.position.set(p.x, 0, p.z); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 80);
  world.sky.position.copy(camera.position);
}
function blockedCam(x, z) {
  if (Math.abs(x) > 63.6 || Math.abs(z) > 63.6) return true;
  for (const c of colliders) if (c.maxX - c.minX > 10 && x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5) return true;
  return false;
}

// ---------- HUD ----------
const mm = $('minimap').getContext('2d');
function updateHud(dt) {
  $('score').textContent = game.score.toLocaleString();
  $('ko').textContent = game.ko; $('best').textContent = game.best.toLocaleString();
  $('stamina').style.width = player.stamina + '%';
  $('stamina').classList.toggle('low', player.stamina < 20);
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('show'); }
  const thug = held;
  const st = !!thug;
  $('power').classList.toggle('show', !!st);
  if (st) { $('powerfill').style.width = (thug.power * 100) + '%'; $('power').classList.toggle('max', thug.power >= 1); }
  // 상태 안내
  let tip = '';
  const near = nearestCatchable();
  const left = thugs.filter((x) => x.state !== 'down').length;
  $('left').textContent = left;
  if (held && held.state === 'stretch') tip = held.power >= 1 ? '최대! 지금 A를 떼라!' : '계속 당기는 중… A를 떼면 발사';
  else if (near) tip = near.d < 2.2 ? 'A 짧게: 꼬집기 · A 길게: 새총!' : `가장 가까운 건달 ${near.d.toFixed(0)}m — SPACE로 전력질주`;
  $('tip').textContent = tip;
  // 화면 밖 표적 화살표 (가장 가까운 건달)
  const arrow = $('arrow');
  if (near && !held) {
    tmpV.set(near.T.pos.x, 1.5, near.T.pos.z).project(camera);
    const off = tmpV.z > 1 || Math.abs(tmpV.x) > 0.95 || Math.abs(tmpV.y) > 0.95;
    arrow.style.display = off ? '' : 'none';
    if (off) {
      let x = tmpV.x, y = tmpV.y; if (tmpV.z > 1) { x = -x; y = -y; }
      const ang = Math.atan2(-y, x), r = Math.min(innerWidth, innerHeight) * 0.38;
      arrow.style.left = (innerWidth / 2 + Math.cos(ang) * r) + 'px'; arrow.style.top = (innerHeight / 2 + Math.sin(ang) * r) + 'px';
      arrow.style.transform = `translate(-50%,-50%) rotate(${ang}rad)`;
    }
  } else arrow.style.display = 'none';
  // 미니맵
  const S = 150, sc = S / 132, o = S / 2;
  mm.clearRect(0, 0, S, S);
  mm.fillStyle = 'rgba(20,22,28,0.72)'; mm.fillRect(0, 0, S, S);
  mm.fillStyle = 'rgba(215,200,180,0.55)';
  for (const c of colliders) if (c.maxX - c.minX > 10) mm.fillRect(o + c.minX * sc, o + c.minZ * sc, (c.maxX - c.minX) * sc, (c.maxZ - c.minZ) * sc);
  mm.fillStyle = 'rgba(255,255,255,0.5)';
  for (const d of peds) mm.fillRect(o + d.pos.x * sc - 1, o + d.pos.z * sc - 1, 2, 2);
  for (const T of thugs) {
    mm.fillStyle = T.state === 'down' ? '#8a8a8a' : '#ff4040'; mm.beginPath(); mm.arc(o + T.pos.x * sc, o + T.pos.z * sc, T === (near && near.T) ? 4 + Math.sin(game.time * 8) : 3, 0, 7); mm.fill();
  }
  mm.save(); mm.translate(o + player.pos.x * sc, o + player.pos.z * sc); mm.rotate(-player.heading);
  mm.fillStyle = '#4ad3ff'; mm.beginPath(); mm.moveTo(0, 7); mm.lineTo(4.5, -5); mm.lineTo(-4.5, -5); mm.fill(); mm.restore();
}

// ---------- 시작 ----------
let world = null;
async function init() {
  try { await Promise.race([Promise.all([document.fonts.load('40px "Black Han Sans"', '찌찌'), document.fonts.load('20px "Jua"', '가')]), new Promise((r) => setTimeout(r, 2500))]); } catch (e) {}
  const [imgs, mdl] = await Promise.all([loadImages(), loadModels().catch(() => null)]);
  world = buildWorld(scene, renderer, imgs, mdl);
  // 하늘을 환경광으로 구워 재질 반사에 사용
  try {
    const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
    const skyCopy = world.sky.clone(); skyCopy.position.set(0, 0, 0); envScene.add(skyCopy);
    scene.environment = pm.fromScene(envScene, 0, 1, 1000).texture; scene.environmentIntensity = 0.55; pm.dispose();
  } catch (e) {}
  scene.add(...bands, ...tips);
  player.person = makePerson({ model: 'player', shirt: 0x2f7fe0, pants: 0x2b3140, hair: 0x16130f, scale: 1 });
  scene.add(player.person.group);
  for (let i = 0; i < 14; i++) {
    const person = makePerson(); scene.add(person.group);
    const node = [pick(NODES), pick(NODES)], lane = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 0.8);
    peds.push({ person, pos: new THREE.Vector3(node[0] + lane, 0, node[1] + lane), goal: new THREE.Vector3(node[0] + lane, 0, node[1] + lane), node, prev: node, lane, heading: 0, speed: 1.2 + Math.random() * 0.9 });
  }
  resize();
  camPos.set(player.pos.x + 3, 3.4, player.pos.z + 7); camLook.set(player.pos.x, 1.5, player.pos.z);
  $('loading').remove(); $('start').classList.remove('loading');
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; game.time += dt;
    if (game.started) {
      updatePlayer(dt);
      for (const T of thugs.slice()) updateThug(T, dt);
      if (!thugs.length && game.respawn > 0) { game.respawn -= dt; if (game.respawn <= 0) spawnWave(); }
    } else { // 타이틀: 카메라가 천천히 돈다
      player.heading += dt * 0.25; player.person.group.position.copy(player.pos); player.person.group.rotation.y = player.heading + Math.PI; walkPose(player.person, dt, 0);
    }
    updatePeds(dt);
    syncPeople(dt);
    updateCamera(dt);
    updateFloats(dt);
    if (game.started) updateHud(dt);
    renderer.render(scene, camera);
  });
  window.__game = { game, player, get thug() { return held || thugs.find((x) => x.state !== 'loiter') || thugs[0] || null; }, get thugs() { return thugs; }, get held() { return held; }, keys };
}
init();
