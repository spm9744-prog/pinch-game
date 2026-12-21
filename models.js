// 3D 스캔풍 모델(GLB) 로딩 + 뼈대 캐릭터 어댑터
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from './vendor/utils/SkeletonUtils.js';

const CHARS = ['player', 'thug_a', 'thug_b', 'woman', 'hiker', 'student'];
const PROPS = ['sedan', 'truck', 'scooter', 'vending', 'trash'];
export const models = { chars: {}, props: {} };

const BASE_H = 1.72;      // group.scale 1 일 때 키
const WALK_SPEED = 1.35;  // 걷기 클립의 자연스러운 이동 속도(m/s)

// GLB 원본을 base64 로 감싼 JSON 에서 복원
async function loadGlb(loader, name) {
  const { glb } = await (await fetch(`./models/${name}.json`)).json();
  const bin = atob(glb), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return loader.parseAsync(buf.buffer, './models/');
}

export async function loadModels() {
  const loader = new GLTFLoader(), tl = new THREE.TextureLoader();
  const one = async (name, isChar) => {
    const [gltf, tex] = await Promise.all([loadGlb(loader, name), tl.loadAsync(`./models/${name}.webp`)]);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: isChar ? 0.82 : 0.5, metalness: isChar ? 0 : 0.12 });
    let mesh = null;
    gltf.scene.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = true; mesh = o; } });
    if (!mesh) throw new Error('no mesh');
    if (isChar) models.chars[name] = prepChar(gltf, mesh, mat);
    else models.props[name] = prepProp(gltf.scene, mesh);
  };
  await Promise.allSettled([...CHARS.map((n) => one(n, true)), ...PROPS.map((n) => one(n, false))]);
  return models;
}

// ---------- 소품 ----------
function prepProp(scene, mesh) {
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox, size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  mesh.position.set(-c.x, -bb.min.y, -c.z);
  return { scene, size };
}
// 가장 긴 변이 len 이 되도록 맞춘 복제본. 원점은 바닥 중앙.
export function propInstance(name, len, yaw = 0) {
  const t = models.props[name]; if (!t) return null;
  const g = new THREE.Group(), inner = t.scene.clone();
  inner.scale.setScalar(len / Math.max(t.size.x, t.size.y, t.size.z)); inner.rotation.y = yaw; g.add(inner);
  return g;
}

// ---------- 캐릭터 ----------
function prepChar(gltf, mesh, mat) {
  const pos = mesh.geometry.getAttribute('position');
  let H = 0; for (let i = 0; i < pos.count; i++) H = Math.max(H, pos.getY(i));
  // 가슴 앞면 찾기 (바인드 포즈 기준)
  const chest = [-1, 1].map((sx) => {
    const x0 = sx * 0.055 * H, y0 = 0.735 * H; let z = 0.08;
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i) - x0) < 0.035 && Math.abs(pos.getY(i) - y0) < 0.035) z = Math.max(z, pos.getZ(i));
    return new THREE.Vector3(x0, y0, z + 0.004);
  });
  let clip = gltf.animations[0] || null;
  if (clip) {
    clip = clip.clone();
    clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.scale'));
    for (const t of clip.tracks) if (t.name === 'Hips.position') { const v = t.values, x = v[0], z = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x; v[i + 2] = z; } }
  }
  return { scene: gltf.scene, mat, H, chest, clip };
}

const people = [];
const Y = new THREE.Vector3(0, 1, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v1 = new THREE.Vector3();
const REST_ARM = [new THREE.Vector3(-0.1, -1, 0.03).normalize(), new THREE.Vector3(0.1, -1, 0.03).normalize()];

export function hasChar(name) { return !!models.chars[name]; }

export function makeModelPerson(name, scale) {
  const t = models.chars[name];
  const root = cloneSkinned(t.scene);
  const mat = t.mat.clone();
  root.traverse((o) => { if (o.isSkinnedMesh) { o.material = mat; o.frustumCulled = false; } });
  root.updateMatrixWorld(true);
  const B = (n) => root.getObjectByName(n);
  const bones = []; root.traverse((o) => { if (o.isBone) bones.push(o); });

  // 뼈를 원하는 방향으로 겨누기 위한 바인드 정보
  const chainQ = (o, out) => { out.identity(); for (let n = o; n && n !== root; n = n.parent) out.premultiply(n.quaternion); return out; };
  const mkLimb = (upper, lowers) => {
    const b = B(upper), bindQ = chainQ(b, new THREE.Quaternion()).clone();
    return { bone: b, bindQ, dir: Y.clone().applyQuaternion(bindQ), lowers: lowers.map(B).filter(Boolean) };
  };
  const aim = (L, dir) => {
    q1.setFromUnitVectors(L.dir, dir).multiply(L.bindQ);
    chainQ(L.bone.parent, q2).invert();
    L.bone.quaternion.copy(q2.multiply(q1));
  };
  // 화면 왼쪽(-x)이 모델의 Right 뼈
  const limbs = {
    armL: mkLimb('RightArm', ['RightForeArm', 'RightHand']), armR: mkLimb('LeftArm', ['LeftForeArm', 'LeftHand']),
    legL: mkLimb('RightUpLeg', ['RightLeg', 'RightFoot']), legR: mkLimb('LeftUpLeg', ['LeftLeg', 'LeftFoot']),
  };
  // 마커(손, 가슴)
  const marker = (bone, world) => { const m = new THREE.Object3D(); bone.add(m); m.position.copy(bone.worldToLocal(world.clone())); m.scale.setScalar(100); return m; };
  const handOf = (n, fore) => { const h = B(n), f = B(fore); const a = h.getWorldPosition(new THREE.Vector3()), b = f.getWorldPosition(new THREE.Vector3()); return marker(h, a.clone().add(a.clone().sub(b).normalize().multiplyScalar(0.09))); };
  const handL = handOf('RightHand', 'RightForeArm'), handR = handOf('LeftHand', 'LeftForeArm');
  const spine = B('Spine') || B('Spine01');
  const chestL = marker(spine, t.chest[0]), chestR = marker(spine, t.chest[1]);
  const dotMat = new THREE.MeshStandardMaterial({ color: 0x9a6258, roughness: 0.6 });
  const dotL = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), dotMat), dotR = dotL.clone();
  if (name.startsWith('thug')) { chestL.add(dotL); chestR.add(dotR); }

  // 차렷 자세를 기본 자세로
  aim(limbs.armL, REST_ARM[0]); aim(limbs.armR, REST_ARM[1]);
  const rest = bones.map((b) => ({ b, q: b.quaternion.clone(), p: b.position.clone() }));
  const restOf = new Map(rest.map((r) => [r.b, r.q]));

  const k = BASE_H / t.H; root.scale.setScalar(k);
  const group = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group();
  pivot.position.y = 0.95; group.add(pivot); body.position.y = -0.95; pivot.add(body); body.add(root);
  group.scale.setScalar(scale);

  let mixer = null;
  if (t.clip) { mixer = new THREE.AnimationMixer(root); const a = mixer.clipAction(t.clip); a.play(); a.time = Math.random() * t.clip.duration; }
  const virt = () => new THREE.Object3D();
  const p = {
    group, pivot, body, head: B('Head'), headMat: mat, baseSkin: new THREE.Color(1, 1, 1), mouth: new THREE.Object3D(),
    armL: virt(), armR: virt(), legL: virt(), legR: virt(), handL, handR, chestL, chestR, dotL, dotR, phase: 0,
    model: true, _walk: null, _mixer: mixer, _limbs: limbs, _rest: rest, _restOf: restOf, _aim: aim, _was: false,
  };
  people.push(p);
  return p;
}

export function modelWalkPose(p, dt, speed) {
  p._walk = speed;
  for (const k of ['armL', 'armR', 'legL', 'legR']) p[k].rotation.set(0, 0, 0);
  p.body.position.y = -0.95;
  p.pivot.rotation.x = Math.min(1, speed / 7) * 0.16;
}

// 매 프레임, 게임 로직 뒤에 호출: 걷기 클립 재생 + 게임이 지정한 팔다리 자세 반영
export function syncPeople(dt) {
  for (let i = people.length - 1; i >= 0; i--) {
    const p = people[i];
    if (!p.group.parent) { people.splice(i, 1); continue; }
    const moving = p._walk != null && p._walk > 0.05 && p._mixer;
    if (moving) {
      p._mixer.update(dt * Math.max(0.7, Math.min(3.2, 0.35 + (p._walk / WALK_SPEED) * 0.65)));
    } else {
      const a = 1 - Math.exp(-14 * dt);
      for (const r of p._rest) { r.b.quaternion.slerp(r.q, a); r.b.position.lerp(r.p, a); }
    }
    p._walk = null;
    for (const k of ['armL', 'armR', 'legL', 'legR']) {
      const e = p[k].rotation; if (!e.x && !e.z) continue;
      const L = p._limbs[k];
      p._aim(L, v1.set(0, -1, 0).applyEuler(e));
      for (const b of L.lowers) b.quaternion.copy(p._restOf.get(b));
    }
  }
}
