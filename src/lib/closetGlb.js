// C.L.O.S.E.T. from the Blender model (public/closet3d/closet.glb, scripts/closet3d_blender.py),
// drawn with three.js. closet3d.js still decides every pose; this only puts it on the model's
// pivots. Loaded on demand: three.js stays out of the main bundle.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeLooks } from './closetLooks3d.js';

const V = THREE.Vector3; const Q = THREE.Quaternion;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
// The shader's arm: shoulder, elbow, wrist, thumb joint and tip, then each finger's joint and tip.
const FINGERS = [['Index', 5], ['Middle', 7], ['Ring', 9], ['Thumb', 3]]; // he has a thumb and three
const BROW_X = [-1.33, -0.62, 0.14, 0.9, 1.35]; // where the shader's five brow points sit along the arch
const UNIT = 3.85; // model units per shader unit
const SHUT = -0.45; // how far down the eye the upper lid comes

// Fine grain the glTF can't carry: velvet on the jacket, brushing on the gold.
function grain(material, scale, colour, rough) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vGrain;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = position;');
    shader.fragmentShader = `varying vec3 vGrain;
float grainNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float n=dot(i,vec3(1.,57.,113.));
vec4 a=fract(sin(vec4(n,n+1.,n+57.,n+58.))*43758.5),b=fract(sin(vec4(n+113.,n+114.,n+170.,n+171.))*43758.5);
vec4 m=mix(a,b,f.z);vec2 k=mix(m.xz,m.yw,f.x);return mix(k.x,k.y,f.y);}
${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= 1. + ${colour.toFixed(3)} * (grainNoise(vGrain * ${scale}) - .5);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + ${rough.toFixed(3)} * (grainNoise(vGrain * ${scale} * .6) - .5), .05, 1.);`);
  };
  material.customProgramCacheKey = () => `grain-${scale}-${colour}`;
}

export function dress(material) {
  const m = material;
  if (m.name === 'Burgundy') { Object.assign(m, { roughness: 0.86, sheen: 0.55, sheenRoughness: 0.45 }); m.sheenColor?.set('#c2364a'); grain(m, 'vec3(26.)', 0.34, 0.1); }
  else if (m.name === 'Gold') grain(m, 'vec3(5.,34.,5.)', 0.09, 0.14);
  else if (m.name === 'Collar') grain(m, 'vec3(18.)', 0.07, 0.12);
  else if (m.name === 'Porcelain') grain(m, 'vec3(2.2)', 0.035, 0.08);
  m.envMapIntensity = { Burgundy: 0.4, Satin: 0.22, Porcelain: 0.62, Collar: 0.6, Sclera: 0.55, Gold: 0.85 }[m.name] ?? 0.8;
  if (m.name === 'Satin') m.color.set('#171011');
  if (m.name === 'Porcelain') m.color.set('#f3d8c6');
}

// A warm room for the gold and the glaze to reflect.
export function room(renderer) {
  const scene = new THREE.Scene();
  const shell = new THREE.SphereGeometry(20, 32, 24);
  const colours = []; const low = new THREE.Color('#5a3024'); const mid = new THREE.Color('#b88f78'); const high = new THREE.Color('#fff0dc');
  const at = shell.attributes.position;
  for (let i = 0; i < at.count; i += 1) {
    const h = at.getY(i) / 20; const c = h < 0.05 ? low.clone().lerp(mid, clamp((h + 0.6) / 0.65, 0, 1)) : mid.clone().lerp(high, clamp((h - 0.05) / 0.8, 0, 1));
    colours.push(c.r, c.g, c.b);
  }
  shell.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  scene.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  for (const [where, size, power, tint] of [[[-8, 9, 11], 5, 3.6, '#fff4e6'], [[13, 2, 4], 5, 1.7, '#ffd9ad'], [[0, 14, -4], 9, 1.2, '#ffffff']]) {
    const panel = new THREE.Mesh(new THREE.CircleGeometry(size / 2, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power) }));
    panel.position.set(...where); panel.lookAt(0, 0, 0); scene.add(panel);
  }
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(scene, 0.03).texture; maker.dispose();
  return map;
}

// His other eyes: 1 amber ring, 2 red reticle, 3 furious, 4 happy arch.
function screen(g, mode, time) {
  const c = 128; const R = 120;
  g.clearRect(0, 0, 256, 256); g.fillStyle = mode === 3 ? '#1c0302' : mode === 4 ? '#03120b' : '#060304';
  g.beginPath(); g.arc(c, c, R + 6, 0, Math.PI * 2); g.fill();
  const ring = (r, width, colour) => { g.strokeStyle = colour; g.lineWidth = width; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); };
  const dot = (x, y, r, colour) => { g.fillStyle = colour; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  g.shadowBlur = 18;
  if (mode === 1) { g.shadowColor = '#ff9a14'; ring(66, 14, '#ffb52e'); dot(c, c, 20 + Math.sin(time * 2.4) * 2, '#ffc44a'); }
  else if (mode === 2) {
    g.shadowColor = '#ff1d18'; ring(68, 4, '#ff3a30'); ring(44, 3, '#ff3a30'); dot(c, c, 15, '#ff5a50');
    g.fillStyle = '#ff3a30'; for (const [x, y, w, h] of [[30, 126, 62, 4], [164, 126, 62, 4], [126, 30, 4, 62], [126, 164, 4, 62]]) g.fillRect(x, y, w, h);
    g.save(); g.translate(c, c); g.rotate(time * 3.4); g.fillStyle = '#ff2a2055'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 68, -0.7, 0); g.fill(); g.restore();
  } else if (mode === 3) {
    g.shadowColor = '#ff3b00';
    const fire = g.createRadialGradient(c, c, 12, c, c, 78); fire.addColorStop(0, '#ffa11a'); fire.addColorStop(1, '#c4100a');
    dot(c, c, 76 + Math.sin(time * 17) * 2, fire); g.shadowBlur = 0; g.fillStyle = '#140202'; g.beginPath(); g.ellipse(c, c, 17, 31, 0, 0, Math.PI * 2); g.fill(); dot(c + 13, c - 13, 5, '#ffc27a');
  } else if (mode === 4) {
    g.shadowColor = '#2dff78'; g.strokeStyle = '#4dff93'; g.lineWidth = 22; g.lineCap = 'round';
    g.beginPath(); g.arc(c, c + 30, 64, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
  }
  g.shadowBlur = 0;
}

// His arms: tentacles of short gold rings along a curve. A ring keeps its length, so a longer reach
// takes more of them instead of stretching the ones he has.
const STEP = 0.34; const MOST = 160; const THICK = [0.31, 0.215]; // at the shoulder, at the wrist
const HAND_Z = 2.7; // how far in front of him a reaching hand travels
const mix = (a, b, t) => a.clone().lerp(b, t);

export function tentacle(parent, gold, seam) {
  const profile = [[0.001, -0.5], [0.8, -0.5], [0.97, -0.4], [1, -0.05], [0.97, 0.36], [0.82, 0.5], [0.001, 0.5]];
  const barrel = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  const skin = new THREE.InstancedMesh(barrel, gold, MOST);
  const joints = new THREE.InstancedMesh(new THREE.TorusGeometry(0.86, 0.075, 8, 24).rotateX(Math.PI / 2), seam, MOST);
  for (const mesh of [skin, joints]) { mesh.frustumCulled = false; parent.add(mesh); }
  const curve = new THREE.CubicBezierCurve3();
  const pose = new THREE.Matrix4(); const turned = new Q(); const Y = new V(0, 1, 0);
  const lay = (s, c1, c2, w) => {
    curve.v0.copy(s); curve.v1.copy(c1); curve.v2.copy(c2); curve.v3.copy(w); curve.updateArcLengths();
    const long = curve.getLength(); const n = clamp(Math.ceil(long / STEP), 4, MOST);
    const thick = (u) => THICK[0] + (THICK[1] - THICK[0]) * u;
    for (let i = 0; i < n; i += 1) {
      const u = (i + 0.5) / n;
      turned.setFromUnitVectors(Y, curve.getTangentAt(u));
      skin.setMatrixAt(i, pose.compose(curve.getPointAt(u), turned, new V(thick(u), (long / n) * 1.1, thick(u))));
      turned.setFromUnitVectors(Y, curve.getTangentAt(i / n));
      joints.setMatrixAt(i, pose.compose(curve.getPointAt(i / n), turned, new V(thick(i / n), thick(i / n), thick(i / n))));
    }
    for (const mesh of [skin, joints]) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; }
  };
  return { lay, curve, show: (on) => { skin.visible = joints.visible = on; } };
}

// A damped spring for a point: the arm's curve rides on these, so a move travels down it from the
// shoulder, overshoots a little and settles.
function ride(rig, key, goal, stiff, damp, dt, calm) {
  const it = rig[key] ||= { at: goal.clone(), v: new V() };
  if (calm) { it.at.copy(goal); it.v.set(0, 0, 0); return it.at; }
  for (let left = Math.min(dt, 0.1); left > 0; left -= 0.008) {
    const step = Math.min(left, 0.008);
    it.v.addScaledVector(goal.clone().sub(it.at), stiff * step).multiplyScalar(Math.exp(-damp * step)); it.at.addScaledVector(it.v, step);
  }
  return it.at;
}

export async function loadCloset(url = '/closet3d/closet.glb') {
  const gltf = await new GLTFLoader().loadAsync(url);
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  renderer.setPixelRatio(1); renderer.setScissorTest(true); renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene(); scene.environment = room(renderer);
  for (const [colour, power, where] of [['#fff1e0', 1.15, [-6, 8, 9]], ['#ffe6d2', 0.25, [9, 0, 8]], ['#ffcf98', 1.4, [7, 5, -4]]]) {
    const light = new THREE.DirectionalLight(colour, power); light.position.set(...where); scene.add(light);
  }
  // framed like the 1024px drawing: 10.24 units tall, nearly flat perspective
  const camera = new THREE.PerspectiveCamera(2 * Math.atan(5.12 / 40) * 180 / Math.PI, 1, 1, 100);
  camera.position.set(0, 0, 40);

  const model = gltf.scene;
  const seen = new Set();
  model.traverse((node) => { if (node.isMesh && !seen.has(node.material)) { seen.add(node.material); dress(node.material); } });
  model.updateMatrixWorld(true);
  const turn = new THREE.Group(); turn.position.set(-0.9, -1.2, 0); // he turns about his middle
  const shift = new THREE.Group(); shift.position.copy(turn.position).negate(); shift.add(model); turn.add(shift);
  const stage = new THREE.Group(); stage.add(turn); scene.add(stage); // mirrored when the guide points right
  stage.updateMatrixWorld(true);

  const part = (name) => model.getObjectByName(name);
  const world = (node) => node.getWorldPosition(new V());
  const neck = part('Neck'); const look = part('Look'); const lid = part('LidPivot'); const brow = part('Brow');

  // The lid is an oval shell: turning it inside a squashed space keeps it hugging the eye.
  const SQUASH = 0.632;
  const socket = new THREE.Group(); socket.position.copy(lid.position); socket.scale.z = SQUASH;
  lid.parent.add(socket); socket.add(lid); lid.position.set(0, 0, 0);
  const flat = new THREE.Group(); flat.scale.z = 1 / SQUASH; flat.add(...lid.children); lid.add(flat);

  // the lit faces sit just over the eyeball
  const page = document.createElement('canvas'); page.width = page.height = 256;
  const pen = page.getContext('2d');
  const picture = new THREE.CanvasTexture(page); picture.colorSpace = THREE.SRGBColorSpace;
  const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.MeshBasicMaterial({ map: picture, transparent: true }));
  const uv = lens.geometry.attributes.uv; const pos = lens.geometry.attributes.position;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, pos.getZ(i) > 0 ? 0.5 + pos.getX(i) / 2 : 0, pos.getZ(i) > 0 ? 0.5 + pos.getY(i) / 2 : 0);
  lens.scale.set(1.1, 1.1, 0.6); lens.position.copy(look.position); lens.visible = false; look.parent.add(lens);

  let gold = null; flat.traverse((node) => { if (node.isMesh && node.material.name === 'Gold') gold = node.material; });
  const under = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, Math.acos(SHUT + 0.16), Math.PI - Math.acos(SHUT + 0.16)), gold);
  under.scale.set(1.155, 1.155, 0.71); under.position.copy(socket.position); under.visible = false; socket.parent.add(under);
  // shut, the two lids meet in a seam with a rim over it
  let seamGold = null; model.traverse((node) => { if (node.isMesh && node.material.name === 'GoldSeam' && !node.geometry.attributes.color) seamGold = node.material; });
  const meet = new THREE.Group(); meet.position.copy(socket.position); meet.visible = false; socket.parent.add(meet);
  for (const [thick, drop, material] of [[0.03, 0, seamGold || gold], [0.045, 0.075, gold]]) {
    const edge = new THREE.Mesh(new THREE.TorusGeometry(1, thick, 8, 64, Math.PI).rotateX(Math.PI / 2), material);
    edge.position.y = SHUT * 1.17 + drop; edge.scale.set(1.06, 1, 0.7); meet.add(edge);
  }

  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.06, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#ff2a30', transparent: true, opacity: 0.85, depthWrite: false }));
  beam.visible = false; scene.add(beam);

  // the brow bends: remember where its points rest
  const arch = [];
  brow.traverse((node) => { if (node.isMesh) arch.push({ node, rest: Float32Array.from(node.geometry.attributes.position.array) }); });

  // materials for the parts made here: the unshaded copies (the baked ones need their vertex colours)
  const named = {}; model.traverse((node) => { if (node.isMesh && !node.geometry.attributes.color) named[node.material.name] = node.material; });
  const wearLook = makeLooks(neck, named.Gold); // the midnight and Fashion Week easter eggs
  let eyeRing = null; part('NeckMesh')?.traverse((node) => { if (node.isMesh && node.material.name === 'Gold') eyeRing = node; });
  const local = (node) => model.worldToLocal(world(node));
  const arms = ['L', 'R'].map((side) => {
    const shoulder = part(`Shoulder${side}`); const elbow = part(`Elbow${side}`); const wrist = part(`Wrist${side}`);
    const at = { s: local(shoulder), e: local(elbow), w: local(wrist) };
    model.attach(wrist); // the arm between is grown afresh each frame
    const fingers = FINGERS.map(([name, i]) => ({ name, node: part(`${name}${side}0`), at: i }));
    const knuckle = (name) => part(`${name}${side}0`).position.clone();
    const heel = knuckle('Index').add(knuckle('Middle')).add(knuckle('Ring')).divideScalar(3).normalize();
    return { side, shoulder, wrist, fingers, heel, knuckle, ...at, tube: tentacle(model, named.Gold, named.GoldSeam || named.Satin) };
  });

  // Turns a limb that rested along `from` to lie along `to` (both in shader space).
  const swing = (from, to) => new Q().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  const basis = (along, up) => {
    const x = along.clone().normalize(); const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
    return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  };
  const frame = (p) => basis(p[7].clone().sub(p[2]), p[5].clone().sub(p[11]));
  const points = (flatList) => Array.from({ length: 13 }, (_, i) => new V(flatList[i * 3], flatList[i * 3 + 1], flatList[i * 3 + 2]));

  // Where the pose puts a wrist, how the hand sits on it, and the curve the arm takes to get there.
  function solve(arm, rest, now) {
    const a = points(rest); const b = points(now);
    const diff = (p, i, j) => p[j].clone().sub(p[i]);
    const e = arm.s.clone().add(arm.e.clone().sub(arm.s).applyQuaternion(swing(diff(a, 0, 1), diff(b, 0, 1))));
    const w = e.clone().add(arm.w.clone().sub(arm.e).applyQuaternion(swing(diff(a, 1, 2), diff(b, 1, 2))));
    const hand = frame(b).multiply(frame(a).invert());
    const fingers = arm.fingers.map((f) => {
      const carried = diff(a, f.at, f.at + 1).applyQuaternion(hand);
      return hand.clone().invert().multiply(swing(carried, diff(b, f.at, f.at + 1)).multiply(hand));
    });
    const heel = arm.heel.clone().applyQuaternion(hand);
    return { e, w, hand, fingers, c1: mix(arm.s, e, 1.2), c2: mix(w.clone().addScaledVector(heel, -0.8), e, 0.55), size: 1 };
  }

  // life: his element's state, so the springs are his own. firm keeps a pointing wrist crisp.
  function wear(arm, p, life, firm = false) {
    const { rig, dt, time, calm } = life; const side = arm.side;
    const phase = side === 'L' ? 0 : 2.4;
    // at rest the tentacle never quite stops: a slow curl, each point trailing the one before
    const curl = (lag, amount) => (calm ? new V() : new V(Math.sin(time * 1.1 + phase - lag) * amount, Math.cos(time * 0.85 + phase - lag) * amount, Math.sin(time * 0.6 + phase - lag) * amount * 0.5));
    const c1 = ride(rig, `${side}1`, p.c1.clone().add(curl(0, 0.16)), 150, 15, dt, calm);
    const c2 = ride(rig, `${side}2`, p.c2.clone().add(curl(1.3, 0.24)), 85, 9.5, dt, calm);
    const w = ride(rig, `${side}w`, p.w.clone().add(curl(2.2, firm ? 0 : 0.05)), firm ? 900 : 190, firm ? 48 : 19, dt, calm);
    arm.wrist.position.copy(w); arm.wrist.quaternion.copy(p.hand); arm.wrist.scale.setScalar(p.size);
    arm.fingers.forEach((f, i) => f.node.quaternion.copy(p.fingers[i]));
    arm.tube.lay(arm.s, c1, c2, w);
    return w;
  }
  const showArm = (arm, on) => { arm.wrist.visible = on; arm.tube.show(on); };

  const hanger = part('Hanger');

  // His left hand set into a point: each bone's fold into the palm and lean toward the thumb side.
  const left = arms[0];
  const along = left.knuckle('Index').normalize();
  const up = left.knuckle('Index').sub(left.knuckle('Ring')); up.addScaledVector(along, -up.dot(along)).normalize();
  const palm = new V(0, 0, -1); palm.addScaledVector(along, -palm.dot(along)).addScaledVector(up, -palm.dot(up)).normalize();
  const hinge = along.clone().cross(palm).normalize();
  const FOLDS = { Index: [[0, 0, 4]], Middle: [[66, 165, 210]], Ring: [[82, 176, 218]], Thumb: [[10, 34], [0.5, 0.05]] };
  const pointing = left.fingers.map((f) => {
    const [folds, lean = []] = FOLDS[f.name];
    const bones = []; let node = f.node; let bone = null;
    for (let i = 0; node; i += 1) {
      const next = node.getObjectByName(`${f.name}L${i + 1}`); bone = next ? next.position.clone().normalize() : bone;
      bones.push({ node, bone, heading: along.clone().addScaledVector(up, lean[i] || 0).normalize().applyAxisAngle(hinge, folds[i] * Math.PI / 180) });
      node = next;
    }
    let before = new Q();
    return bones.map((b, i) => {
      const turned = new Q().setFromUnitVectors(b.bone, b.heading); const own = before.invert().multiply(turned); before = turned.clone();
      return { node: b.node, rest: b.node.quaternion.clone(), own, root: i === 0 };
    });
  });
  // how far the pointing fingertip is from the wrist
  pointing.flat().forEach((j) => j.node.quaternion.copy(j.own));
  left.wrist.updateMatrixWorld(true);
  let reachLong = 0;
  { const tipBone = pointing[0][pointing[0].length - 1].node; const box = new THREE.Box3(); const v = new V();
    tipBone.traverse((node) => { if (!node.isMesh) return; const at = node.geometry.attributes.position; for (let i = 0; i < at.count; i += 1) { box.expandByPoint(v.fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld)); reachLong = Math.max(reachLong, left.wrist.worldToLocal(v.clone()).dot(along)); } }); }
  pointing.flat().forEach((j) => j.node.quaternion.copy(j.rest));

  // rot is the shader's camera turn (column major), so he turns by its transpose
  const face = (rot) => turn.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(
    rot[0], rot[1], rot[2], 0, rot[3], rot[4], rot[5], 0, rot[6], rot[7], rot[8], 0, 0, 0, 0, 1));

  function draw(p, w, h, exact = false) {
    stage.scale.set(1, 1, 1); face(p.rot); dress3d(p);
    if (exact ? (canvas.width !== w || canvas.height !== h) : (canvas.width < w || canvas.height < h)) {
      renderer.setSize(exact ? w : Math.max(canvas.width, w), exact ? h : Math.max(canvas.height, h), false);
    }
    renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h);
    camera.clearViewOffset(); camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    return canvas;
  }

  // Puts the pose on the model.
  function dress3d(p) {
    // the eye gets there first, the head follows, the body (rot) comes last
    neck.rotation.set(-p.look[1] * 0.07 - p.chin * 0.16, p.look[0] * 0.14 + p.shake, -p.chin * 0.07);
    look.rotation.set(-p.dart[1] * 0.17, p.dart[0] * 0.23, 0);
    wearLook(p.wear || null, p, { brow, ring: eyeRing });
    // a slow weighted float, a figure of eight rather than a bounce
    const drift = p.calm ? [0, 0] : [Math.sin(p.time * 0.62) * 0.09, Math.sin(p.time * 1.24) * 0.075];
    turn.position.set(-0.9 + drift[0], -1.2 + drift[1], 0);
    // lid: how far the edge has come down the eye, and its slant
    const edge = clamp(1.096 - 2.096 * p.lid, SHUT, 0.97);
    socket.scale.z = SQUASH * (1 - 0.4 * Math.max(0, p.lid - 0.5)); // shut, it lies flatter than it would turn
    lid.rotation.set(Math.asin(0.342) - Math.asin(edge), 0, p.tilt - 0.31, 'ZXY');
    const lit = p.mode > 0;
    const shut = p.lid > 0.86;
    look.visible = !lit && !shut; lens.visible = lit; under.visible = shut; meet.visible = shut; // shut, the lower lid meets the upper
    if (lit) { screen(pen, p.mode, p.time); picture.needsUpdate = true; }

    // The brow's ends may only climb so far, and sit back round the head as they do, or they stand
    // off like antennae.
    const high = [0, 1, 2, 3, 4].map((i) => Math.min(p.brow[i * 3 + 1], i === 0 || i === 4 ? 0.93 : 1.02));
    const rise = [0.83, 0.959, 1.01, 0.984, 0.88].map((idle, i) => (high[i] - idle) * UNIT);
    const sink = [0.398, 0.375, 0.327, 0.284, 0.224].map((idle, i) => {
      const x = -0.33 + 0.19 * i;
      return (0.58 * Math.sqrt(Math.max(1 - (x / 0.62) ** 2 - ((high[i] - 0.5) / 0.6) ** 2, 0.03)) + 0.025 - idle) * UNIT;
    });
    for (const { node, rest } of arch) {
      const at = node.geometry.attributes.position;
      for (let i = 0; i < at.count; i += 1) {
        const x = rest[i * 3]; let k = 0; while (k < 3 && x > BROW_X[k + 1]) k += 1;
        const t = clamp((x - BROW_X[k]) / (BROW_X[k + 1] - BROW_X[k]), 0, 1);
        const soft = p.mode === 3 ? t : t * t * (3 - 2 * t); // furious keeps its sharp V
        at.setY(i, rest[i * 3 + 1] + rise[k] + (rise[k + 1] - rise[k]) * soft);
        at.setZ(i, rest[i * 3 + 2] + sink[k] + (sink[k + 1] - sink[k]) * soft);
      }
      at.needsUpdate = true;
    }

    pointing.flat().forEach((j) => j.node.quaternion.copy(j.rest));
    const life = { rig: p.rig, dt: p.dt, time: p.time, calm: p.calm };
    showArm(arms[0], !p.reach);
    if (!p.reach) wear(arms[0], solve(arms[0], p.restLeft, p.left), life);
    wear(arms[1], solve(arms[1], p.restRight, p.right), life);
    // the hanger hangs: gravity holds it level while the hand turns, and it swings on its own
    hanger.quaternion.copy(arms[1].wrist.quaternion).invert().multiply(new Q().setFromAxisAngle(new V(0, 0, 1), p.swing));

    beam.visible = p.beam > 0.05;
    if (beam.visible) {
      turn.updateMatrixWorld(true);
      const from = world(look).add(new V(0, 0, 0.72).applyQuaternion(turn.quaternion));
      const to = new V(1.2 + 1.5 * Math.sin(p.time * 2.6), -4.6, 3);
      const run = to.clone().sub(from);
      beam.position.copy(from).addScaledVector(run, 0.5); beam.scale.set(1, run.length(), 1);
      beam.quaternion.setFromUnitVectors(new V(0, 1, 0), run.normalize()); beam.material.opacity = 0.85 * p.beam;
    }
  }

  // Where his left shoulder is in a box on the page, for aiming the guide's arm.
  function shoulder(rot, box) {
    stage.scale.set(1, 1, 1); face(rot); stage.updateMatrixWorld(true);
    camera.clearViewOffset(); camera.aspect = box.width / box.height; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    const at = model.localToWorld(arms[0].s.clone()).project(camera);
    return { x: at.x * box.width / 2, y: (1 - at.y) * box.height / 2 };
  }

  // The guide: his body in a box on the page and his own left arm uncoiled to a fingertip anywhere
  // on it, one scene and one camera. Returns the part of the page it drew and where to copy it from.
  function guide(p, r, scale) {
    const { body } = r;
    stage.scale.set(r.mirrored ? -1 : 1, 1, 1); face(p.rot); dress3d({ ...p, reach: true }); stage.scale.set((r.mirrored ? -1 : 1) * (1 + r.squash * 0.6), 1 - r.squash, 1); stage.updateMatrixWorld(true);
    camera.clearViewOffset(); camera.aspect = 1; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    // a page point, as a point in the model on a plane in front of him
    const into = (x, y) => {
      const ray = new V(((x - body.x) / body.size) * 2 - 1, 1 - ((y - body.y) / body.size) * 2, 0.5).unproject(camera).sub(camera.position);
      return model.worldToLocal(camera.position.clone().addScaledVector(ray, (HAND_Z - camera.position.z) / ray.z));
    };
    const arm = arms[0]; const rest = solve(arm, p.restLeft, p.restLeft);
    const out = clamp(r.stretch, 0, 1); const k = Math.min(1, out * 1.8); const ease = k * k * (3 - 2 * k);
    const cos = Math.cos(r.angle); const sin = Math.sin(r.angle); const flip = cos < 0 ? -1 : 1;
    const tip = into(r.tip.x, r.tip.y); const back = into(r.tip.x - cos * 40, r.tip.y - sin * 40);
    const aim = tip.clone().sub(back).normalize();
    const over = into(r.tip.x - cos * 40 + sin * 20 * flip, r.tip.y - sin * 40 - cos * 20 * flip).sub(back).normalize(); // the thumb's side
    const size = 1 + 0.4 * ease;
    const wrist = tip.clone().addScaledVector(aim, -reachLong * size);
    const q = basis(aim, over).multiply(basis(along, up).invert());
    q.premultiply(new Q().setFromAxisAngle(aim, -0.5 * (r.mirrored ? -1 : 1))); // three-quarter, so the curled fingers read
    const long = wrist.distanceTo(arm.s); const root = rest.e.clone().sub(arm.s).normalize();
    // out of the socket one way, into the wrist the other: a slack S
    const c1 = arm.s.clone().addScaledVector(root, Math.min(3.4, long * 0.4)).addScaledVector(over, long * 0.06);
    const c2 = wrist.clone().addScaledVector(aim, -Math.min(4, long * 0.42)).addScaledVector(over, -long * 0.14);
    const now = { w: mix(rest.w, wrist, ease), c1: mix(rest.c1, c1, ease), c2: mix(rest.c2, c2, ease), hand: rest.hand.clone().slerp(q, ease), size: 1 + 0.4 * ease, fingers: rest.fingers };
    // the wind-up: before it goes, the arm draws back into a coil
    if (r.coil) { const recoil = aim.clone().multiplyScalar(-1.5 * r.coil).add(new V(0, 0.7 * r.coil, 0.5 * r.coil)); now.w.add(recoil); now.c2.addScaledVector(recoil, 1.8); now.c1.addScaledVector(over, 1.1 * r.coil); }
    showArm(arm, true); now.w = wear(arm, now, { rig: p.rig, dt: p.dt, time: p.time, calm: p.calm }, true);
    const curl = Math.min(1, ease * 1.4);
    pointing.forEach((chain) => chain.forEach((j) => {
      const resting = j.root ? now.fingers[pointing.indexOf(chain)] : j.rest;
      j.node.quaternion.copy(resting).slerp(j.own, curl);
    }));
    if (r.wag) pointing[0][0].node.quaternion.premultiply(new Q().setFromAxisAngle(along.clone().cross(up).normalize(), r.wag * Math.PI / 180));

    // the part of the page he and the arm cover
    stage.updateMatrixWorld(true);
    let x0 = body.x; let y0 = body.y; let x1 = body.x + body.size; let y1 = body.y + body.size;
    const seen = [...arm.tube.curve.getPoints(24), now.w.clone().addScaledVector(aim, reachLong * size)];
    const pad = body.size * 0.28;
    for (const point of seen) {
      const v = model.localToWorld(point.clone()).project(camera);
      const x = body.x + (v.x + 1) / 2 * body.size; const y = body.y + (1 - v.y) / 2 * body.size;
      x0 = Math.min(x0, x - pad); y0 = Math.min(y0, y - pad); x1 = Math.max(x1, x + pad); y1 = Math.max(y1, y + pad);
    }
    const box = { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1) - Math.floor(x0), h: Math.ceil(y1) - Math.floor(y0) };
    camera.setViewOffset(body.size, body.size, box.x - body.x, box.y - body.y, box.w, box.h);
    const w = Math.round(box.w * scale); const h = Math.round(box.h * scale);
    if (canvas.width < w || canvas.height < h) renderer.setSize(Math.max(canvas.width, w), Math.max(canvas.height, h), false);
    renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h);
    renderer.render(scene, camera);
    return { box, w, h, source: canvas, top: canvas.height - h };
  }

  return { draw, shoulder, guide, canvas };
}
