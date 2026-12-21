// 사람 캐릭터 (도형 조합) + 걷기 애니메이션
import * as THREE from './vendor/three.module.js';
import { hasChar, makeModelPerson, modelWalkPose } from './models.js';

const M = (c, r = 0.75) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const SKINS = [0xf1c7a3, 0xe8b792, 0xd9a47e, 0xf5d2b3];
const SHIRTS = [0x2d6cc0, 0xd9d4c8, 0x3a8f5a, 0xe0b23a, 0x7a3fa0, 0xd9534a, 0x30343c, 0xe58fb0, 0x5aa9c9];
const PANTS = [0x2b3140, 0x3d4a66, 0x55504a, 0x1d1e22, 0x6b6f76, 0x8a7a62];
const HAIRS = [0x16130f, 0x2a1d14, 0x3b2a1c, 0x555555];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 10);

export function makePerson(opts = {}) {
  const thug = !!opts.thug;
  const name = opts.model ?? (thug ? pick(['thug_a', 'thug_b']) : pick(['woman', 'hiker', 'student']));
  if (hasChar(name)) return makeModelPerson(name, opts.scale ?? (thug ? 1.1 : name === 'woman' ? 0.93 : 0.95 + Math.random() * 0.07));
  const skin = M(opts.skin ?? pick(SKINS));
  const headMat = skin.clone();
  const shirt = M(opts.shirt ?? pick(SHIRTS));
  const pants = M(opts.pants ?? pick(PANTS));
  const hair = M(opts.hair ?? pick(HAIRS), 0.9);
  const shoe = M(0x222226, 0.6);
  const dark = M(0x101012, 0.3);

  const group = new THREE.Group();          // 발 위치 원점, rotation.y = 진행 방향(+z 정면)
  const pivot = new THREE.Group();          // 몸 중심(굴러갈 때 회전)
  pivot.position.y = 0.95; group.add(pivot);
  const body = new THREE.Group(); body.position.y = -0.95; pivot.add(body);
  const mesh = (geo, mat, x, y, z, parent = body) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  const bw = thug ? 1.3 : 1.05;
  // 몸통
  const torso = mesh(capsule(0.2, 0.3), shirt, 0, 1.2, 0); torso.scale.set(bw, 1, 0.82);
  const hip = mesh(capsule(0.19, 0.08), pants, 0, 0.92, 0); hip.scale.set(bw * 0.98, 1, 0.82);
  // 머리
  const head = mesh(new THREE.SphereGeometry(0.17, 16, 12), headMat, 0, 1.64, 0);
  mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), skin, 0, 1.47, 0);
  const hairM = mesh(new THREE.SphereGeometry(0.178, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 1.655, -0.012);
  hairM.rotation.x = -0.25;
  if (thug) { // 뽀글 파마
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; mesh(new THREE.SphereGeometry(0.07, 8, 6), hair, Math.cos(a) * 0.13, 1.74 + (i % 2) * 0.03, Math.sin(a) * 0.12 - 0.02); }
    mesh(new THREE.SphereGeometry(0.08, 8, 6), hair, 0, 1.82, -0.02);
  }
  // 얼굴
  if (thug) {
    const g = mesh(new THREE.BoxGeometry(0.27, 0.07, 0.05), dark, 0, 1.67, 0.15); // 선글라스
  } else {
    mesh(new THREE.SphereGeometry(0.022, 8, 6), dark, -0.06, 1.67, 0.156);
    mesh(new THREE.SphereGeometry(0.022, 8, 6), dark, 0.06, 1.67, 0.156);
  }
  const mouth = mesh(new THREE.BoxGeometry(0.07, 0.014, 0.02), M(0x7a2a2a), 0, 1.585, 0.158);
  // 팔 (어깨 피벗)
  const mkArm = (sx) => {
    const p = new THREE.Group(); p.position.set(sx * (0.2 * bw + 0.08), 1.42, 0); body.add(p);
    mesh(capsule(0.065, 0.2), thug ? skin : shirt, 0, -0.14, 0, p);
    mesh(capsule(0.055, 0.22), skin, 0, -0.42, 0, p);
    const hand = new THREE.Object3D(); hand.position.set(0, -0.6, 0); p.add(hand);
    mesh(new THREE.SphereGeometry(0.062, 8, 6), skin, 0, -0.58, 0, p);
    return { p, hand };
  };
  const aL = mkArm(-1), aR = mkArm(1);
  // 다리 (골반 피벗)
  const mkLeg = (sx) => {
    const p = new THREE.Group(); p.position.set(sx * 0.11 * bw, 0.9, 0); body.add(p);
    mesh(capsule(0.085, 0.62), pants, 0, -0.42, 0, p);
    const s = mesh(new THREE.BoxGeometry(0.13, 0.09, 0.27), shoe, 0, -0.855, 0.05, p);
    return p;
  };
  const legL = mkLeg(-1), legR = mkLeg(1);

  // 가슴 표적 (동네 건달 전용, 만화적 표현)
  let chestL = null, chestR = null, dotL = null, dotR = null;
  if (thug) {
    const dotMat = M(0xc9756b, 0.6);
    chestL = new THREE.Object3D(); chestL.position.set(-0.12, 1.3, 0.165); body.add(chestL);
    chestR = new THREE.Object3D(); chestR.position.set(0.12, 1.3, 0.165); body.add(chestR);
    dotL = mesh(new THREE.SphereGeometry(0.028, 8, 6), dotMat, 0, 0, 0, chestL);
    dotR = mesh(new THREE.SphereGeometry(0.028, 8, 6), dotMat, 0, 0, 0, chestR);
    // 금목걸이
    const chain = mesh(new THREE.TorusGeometry(0.11, 0.014, 6, 20), new THREE.MeshStandardMaterial({ color: 0xf2c23a, metalness: 0.9, roughness: 0.25 }), 0, 1.43, 0.03);
    chain.rotation.x = Math.PI / 2 - 0.5;
  }
  const s = opts.scale ?? (thug ? 1.12 : 0.92 + Math.random() * 0.14);
  group.scale.setScalar(s);

  return { group, pivot, body, head, headMat, baseSkin: headMat.color.clone(), mouth, armL: aL.p, armR: aR.p, handL: aL.hand, handR: aR.hand, legL, legR, chestL, chestR, dotL, dotR, phase: Math.random() * 6 };
}

// 걷기/달리기 사이클. amp: 0(정지)~1(전력질주)
export function walkPose(p, dt, speed) {
  if (p.model) return modelWalkPose(p, dt, speed);
  const amp = Math.min(1, speed / 7);
  p.phase += dt * (4 + speed * 1.35);
  const sw = Math.sin(p.phase) * (0.25 + amp * 0.75) * (speed > 0.05 ? 1 : 0);
  p.legL.rotation.x = sw; p.legR.rotation.x = -sw;
  p.armL.rotation.x = -sw * 0.9; p.armR.rotation.x = sw * 0.9;
  p.armL.rotation.z = 0; p.armR.rotation.z = 0;
  p.body.position.y = -0.95 + Math.abs(Math.cos(p.phase)) * 0.04 * amp;
  p.pivot.rotation.x = amp * 0.16;
}
