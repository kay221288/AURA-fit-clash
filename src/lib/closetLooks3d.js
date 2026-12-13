// The easter-egg looks as real 3D, built here in three.js and worn on his neck pivot (closetGlb.js):
//   midnight: a black satin sleep mask with gold piping and embroidered shut lashes, an elastic
//             strap round his head, a drooping, breathing doze that nods off and jerks awake, and
//             gold 3D Z's drifting up.
//   fashion : a glossy chin-length bob with a blunt fringe and a curled-under hem that swishes as he
//             turns, and one oversized lens in a black frame with a glint that sweeps across it. Chin
//             up; now and then the glasses slide down so he can look over them.
// Sizes are in the neck pivot's space, measured from public/closet3d/closet.glb: the head is an
// ellipsoid at HEAD with radii RADII; the eye is an oval at EYE with radii EYE_R.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const V = THREE.Vector3;
const HEAD = new V(0, 1.82, 0); const RADII = new V(2.4, 2.26, 2.2);
const EYE = new V(0.12, 1.54, 1.93); const EYE_R = new V(1.15, 1.15, 0.73);
const deg = THREE.MathUtils.degToRad;
const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

// A cap of a unit sphere round +z, from the pole out to `angle`.
function cap(angle, rings = 24) {
  return new THREE.SphereGeometry(1, 64, rings, 0, Math.PI * 2, 0, angle).rotateX(Math.PI / 2);
}

// A ring round +z at `angle` from the pole of a unit sphere, as a tube.
function rim(angle, tube) {
  const ring = new THREE.TorusGeometry(Math.sin(angle), tube, 12, 96);
  return ring.translate(0, 0, Math.cos(angle));
}

// -- the sleep mask ---------------------------------------------------------------------------

function sleepMask(gold) {
  const group = new THREE.Group(); group.position.copy(EYE);
  const satin = new THREE.MeshPhysicalMaterial({ color: '#141014', roughness: 0.38, sheen: 1, sheenColor: new THREE.Color('#6b5a72'), sheenRoughness: 0.35, clearcoat: 0.25, side: THREE.DoubleSide });
  // wide and padded, past his gold eye ring, its edges tucked back into his head
  const PAD = new V(2.05, 1.62, 1.02);
  const pad = new THREE.Mesh(cap(deg(125), 32), satin); pad.scale.copy(PAD); group.add(pad);
  const piping = new THREE.Mesh(rim(deg(72), 0.05), gold); piping.scale.copy(PAD).multiplyScalar(1.01); group.add(piping);
  // embroidered shut eye: a gold lash line, curved like a closed lid, with lashes hanging off it
  const curve = new THREE.QuadraticBezierCurve3(new V(-1.0, 0.12, 0), new V(0, -0.5, 0), new V(1.0, 0.12, 0));
  const onPad = (p) => { const r = Math.hypot(p.x / PAD.x, p.y / PAD.y); return new V(p.x, p.y, PAD.z * Math.sqrt(Math.max(0, 1 - r * r)) + 0.03); };
  const line = curve.getPoints(24).map(onPad);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 48, 0.045, 8), gold));
  for (let i = 1; i < 6; i += 1) {
    const at = curve.getPoint(i / 6); const down = new V(at.x * 0.25, -0.3, 0);
    const lash = new THREE.CatmullRomCurve3([onPad(at), onPad(at.clone().add(down.clone().multiplyScalar(0.5))), onPad(at.clone().add(down))]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(lash, 8, 0.03, 6), gold));
  }
  // the strap runs round his head just behind the pad
  const strap = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 10, 96).rotateX(Math.PI / 2), satin);
  strap.position.set(0, EYE.y + 0.05, 0); strap.scale.set(RADII.x * 1.015, 1, RADII.z * 1.02);
  const whole = new THREE.Group(); whole.add(group, strap);
  return { whole, pad };
}

// Three gold Z's drift up and away from him while he sleeps.
function snores(gold) {
  const group = new THREE.Group();
  const zs = [0, 1, 2].map(() => {
    const material = gold.clone(); material.transparent = true;
    const z = new THREE.Group();
    const bar = (w, h) => new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), material);
    const top = bar(0.6, 0.12); top.position.y = 0.3;
    const bottom = bar(0.6, 0.12); bottom.position.y = -0.3;
    const slash = bar(0.85, 0.12); slash.rotation.z = Math.PI / 4; // top right to bottom left
    z.add(top, bottom, slash); group.add(z);
    return { z, material };
  });
  function update(time, calm) {
    zs.forEach(({ z, material }, i) => {
      const t = calm ? 0.35 + i * 0.2 : ((time / 3.2 + i / 3) % 1);
      z.position.set(1.7 + t * 1.2, 3.35 + t * 1.35, 1.3 - t * 0.4);
      z.rotation.set(0, -0.35, 0.25 * Math.sin(time * 2 + i) - 0.15);
      z.scale.setScalar(0.32 + t * 0.4);
      material.opacity = calm ? 0.9 : Math.sin(Math.PI * t);
    });
  }
  return { group, update };
}

// -- the bob and the one-lens sunglasses ----------------------------------------------------------

// Honey-blonde hair: a darker base under hundreds of strand clumps, each a slightly different shade.
// The strands carry fine grooves along their length and a soft band of shine across the crown.
function hairMaterial(base) {
  const material = new THREE.MeshPhysicalMaterial({ color: base ? '#7a5a32' : '#ffffff', vertexColors: !base, roughness: 0.5, sheen: 1, sheenColor: new THREE.Color('#e9c58f'), sheenRoughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vHair;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHair = position;');
    shader.fragmentShader = `varying vec3 vHair;\n${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
float around = atan(vHair.z, vHair.x);
float groove = .5 + .5 * sin(around * 260. + vHair.y * 7.);
float shine = smoothstep(.45, .0, abs(vHair.y - 1.75));
diffuseColor.rgb *= .9 + .12 * groove + .5 * shine;`);
  };
  material.customProgramCacheKey = () => (base ? 'aura-bob-base' : 'aura-bob-strands');
  return material;
}

// The bob's volume (owner's references, 2026-12-11): a high round dome well off his head, sides
// that balloon out past his cheeks, ends that curl under at the jaw, and a centre part the strands
// flow away from. surf() takes a direction from the head's centre to the hair's outer surface.
const FRINGE = deg(71); const HEM = deg(132); const OPEN = deg(48);
function surf(d, lift = 0) {
  const theta = Math.acos(Math.max(-1, Math.min(1, d.y)));
  const t = clamp01((theta - deg(25)) / (HEM - deg(25)));
  const tuck = clamp01((t - 0.8) / 0.2);
  // round: fullest at the cheeks, curving back in to the curled ends; a tall dome on top
  const side = (1.16 + 0.3 * Math.sin(Math.PI * t) - 0.12 * tuck ** 1.5) * (1 + lift);
  return new V(d.x * RADII.x * side, d.y * RADII.y * 1.04 + 0.45 * Math.max(0, d.y) ** 2 + 0.25 * tuck, d.z * RADII.z * side * 0.97);
}
const dir = (theta, phi) => new V(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));

// One clump of hair from `from` to `to` (directions), laid on the surface: a tube with a tapered
// tip, in its own shade of blonde. `curl` turns the end under.
function strand(from, to, lift, width, rng, curl) {
  const steps = 16; const points = [];
  const a = from.clone().normalize(); const b = to.clone().normalize();
  const angle = a.angleTo(b); const axis = a.clone().cross(b).normalize();
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const d = axis.lengthSq() > 1e-6 ? a.clone().applyAxisAngle(axis, angle * u) : a.clone();
    const p = surf(d, lift * Math.sin(Math.PI * Math.min(1, u * 1.6)) + 0.008);
    if (curl && u > 0.86) { const k = (u - 0.86) / 0.14; p.x *= 1 - 0.13 * k * k; p.z *= 1 - 0.13 * k * k; p.y += 0.22 * k * k; }
    points.push(p);
  }
  const path = new THREE.CatmullRomCurve3(points);
  const segs = 30; const radial = 5;
  const tube = new THREE.TubeGeometry(path, segs, width, radial);
  const at = tube.attributes.position; const centre = new V(); const v = new V();
  for (let i = 0; i <= segs; i += 1) {
    const u = i / segs; const keep = u < 0.78 ? 1 : Math.max(0.1, (1 - u) / 0.22);
    path.getPointAt(u, centre);
    for (let j = 0; j <= radial; j += 1) {
      const k = i * (radial + 1) + j; v.fromBufferAttribute(at, k).sub(centre).multiplyScalar(keep).add(centre);
      at.setXYZ(k, v.x, v.y, v.z);
    }
  }
  tube.computeVertexNormals();
  const shade = new THREE.Color().setHSL(0.1 + (rng() - 0.5) * 0.02, 0.46 + rng() * 0.12, 0.44 + rng() * 0.17);
  const colours = new Float32Array(at.count * 3);
  // light on the dome, shadow under the curl and deep in the hair: this is what makes it read round
  const n = tube.attributes.normal; const out = new V();
  for (let k = 0; k < at.count; k += 1) {
    out.fromBufferAttribute(at, k); const facing = out.normalize().dot(new V().fromBufferAttribute(n, k));
    const lit = (0.62 + 0.6 * clamp01((at.getY(k) + 1.6) / 4.2)) * (0.72 + 0.28 * clamp01(facing * 1.5));
    colours.set([shade.r * lit, shade.g * lit, shade.b * lit], k * 3);
  }
  tube.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return tube;
}

function bob() {
  let seed = 7; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const group = new THREE.Group(); group.position.copy(HEAD);
  // the base under the strands, so no scalp shows; open in front below the fringe for his face
  const shell = (phiStart, phiLength, from, to) => {
    const g = new THREE.SphereGeometry(1, 72, 30, phiStart, phiLength, from, to - from);
    const at = g.attributes.position;
    for (let i = 0; i < at.count; i += 1) { const q = surf(new V().fromBufferAttribute(at, i), -0.02); at.setXYZ(i, q.x, q.y, q.z); }
    g.computeVertexNormals();
    return g;
  };
  const base = hairMaterial(true);
  const crown = new THREE.Mesh(shell(0, Math.PI * 2, 0, FRINGE + 0.04), base);
  const sides = new THREE.Mesh(shell(Math.PI / 2 + OPEN, Math.PI * 2 - 2 * OPEN, FRINGE, HEM), base);
  const front = []; const back = [];
  for (const s of [-1, 1]) {
    // the part runs from the front hairline over the top to the crown; strands fall away from it
    const partAt = (a) => new V(s * 0.03, Math.cos(a), Math.sin(a));
    // a swept fringe: from the front of the part across the forehead to the temple
    for (let i = 0; i < 44; i += 1) {
      const u = i / 43;
      const from = partAt(deg(52) - deg(40) * u + (rng() - 0.5) * 0.06);
      const to = dir(FRINGE + deg(4) * u + (rng() - 0.5) * 0.04, Math.PI / 2 - s * (OPEN * (0.04 + 0.98 * u)));
      front.push(strand(from, to, 0.02 + rng() * 0.04, 0.05 + rng() * 0.015, rng, false));
    }
    // the rest: from along the part and the crown down to the curled hem, front to back
    for (let i = 0; i < 130; i += 1) {
      const u = i / 129;
      const from = partAt(deg(14) - deg(120) * u + (rng() - 0.5) * 0.05);
      const phi = Math.PI / 2 - s * (OPEN + (Math.PI - OPEN) * u);
      const to = dir(HEM + (rng() - 0.5) * 0.06, phi + (rng() - 0.5) * 0.03);
      back.push(strand(from, to, 0.015 + rng() * 0.05, 0.06 + rng() * 0.02, rng, true));
    }
  }
  const strands = hairMaterial(false);
  const fringe = new THREE.Mesh(mergeGeometries(front), strands);
  const fall = new THREE.Mesh(mergeGeometries(back), strands);
  const swish = new THREE.Group(); swish.add(sides, fall); // the long part swings on its own
  group.add(crown, fringe, swish);
  return { group, swish };
}

// The lens outline, after the reference pair: a nearly flat top whose outer corners sweep up and
// out (cat-eye), and a full rounded bottom. In the unit cap's x and y, centre first.
const LENS_A = 0.62; const LENS_TOP = 0.33; const LENS_BOTTOM = 0.44;
function lensOutline(count = 128) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2; const c = Math.cos(a); const s = Math.sin(a);
    const top = s >= 0; const n = top ? 2.2 : 2.3;
    let x = LENS_A * Math.sign(c) * Math.abs(c) ** (2 / n);
    let y = (top ? LENS_TOP : LENS_BOTTOM) * Math.sign(s) * Math.abs(s) ** (2 / n);
    const wing = (Math.abs(x) / LENS_A) ** 9; // only the outer tips
    if (top) { y += 0.17 * wing; x *= 1 + 0.16 * wing * (y / (LENS_TOP + 0.17)); }
    else x *= 1 - 0.1 * (-y / LENS_BOTTOM) ** 2; // narrower at the bottom
    points.push([x, y]);
  }
  return points;
}

// The lens as its own mesh: rings from the centre out to the outline, laid on the curved front.
function lensGeometry(outline, onLens) {
  const RINGS = 14; const positions = []; const index = [];
  positions.push(...onLens(0, 0).toArray());
  for (let r = 1; r <= RINGS; r += 1) for (const [x, y] of outline) positions.push(...onLens((x * r) / RINGS, (y * r) / RINGS).toArray());
  const n = outline.length; const at = (r, i) => 1 + (r - 1) * n + (i % n);
  for (let i = 0; i < n; i += 1) index.push(0, at(1, i), at(1, i + 1));
  for (let r = 1; r < RINGS; r += 1) for (let i = 0; i < n; i += 1) index.push(at(r, i), at(r + 1, i), at(r + 1, i + 1), at(r, i), at(r + 1, i + 1), at(r, i + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setIndex(index); g.computeVertexNormals();
  return g;
}

// One big lens: dark glass in a thick black frame, with a glint that sweeps across it.
function sunglasses(gold) {
  const group = new THREE.Group(); group.position.copy(EYE);
  const SCALE = new V(2.3, 2.3, 1.15); // a touch smaller than the eye ring, so his face shows round it
  const onLens = (x, y, out = 0) => new V(x * SCALE.x, y * SCALE.y, Math.sqrt(Math.max(0, 1 - x * x - y * y)) * SCALE.z + out);
  const glass = new THREE.MeshPhysicalMaterial({ color: '#09080a', roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, side: THREE.DoubleSide });
  const glint = { value: -2 };
  glass.onBeforeCompile = (shader) => {
    shader.uniforms.uGlint = glint;
    shader.vertexShader = `varying vec3 vLens;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLens = position;');
    shader.fragmentShader = `uniform float uGlint;\nvarying vec3 vLens;\n${shader.fragmentShader}`.replace('#include <dithering_fragment>', `#include <dithering_fragment>
float across = (vLens.x + vLens.y) * .7071 / ${(LENS_A * SCALE.x).toFixed(3)};
gl_FragColor.rgb += vec3(1., .96, .9) * (smoothstep(.09, .0, abs(across - uGlint)) * .85 + smoothstep(.03, .0, abs(across - uGlint - .2)) * .5);`);
  };
  glass.customProgramCacheKey = () => 'aura-lens-cateye';
  const acetate = new THREE.MeshPhysicalMaterial({ color: '#030303', roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.15, envMapIntensity: 0.15 });
  const outline = lensOutline();
  const lens = new THREE.Mesh(lensGeometry(outline, onLens), glass);
  const ring = new THREE.CatmullRomCurve3(outline.map(([x, y]) => onLens(x, y, 0.05)), true);
  const frame = new THREE.Mesh(new THREE.TubeGeometry(ring, 256, 0.15, 12, true), acetate);
  // the heavier top bar, thickest at the swept-up corners
  const brow = outline.filter(([, y]) => y > 0.1).sort((p, q) => p[0] - q[0]).map(([x, y]) => onLens(x, y + 0.03, 0.09));
  const bar = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(brow), 96, 0.15, 10), acetate);
  group.add(lens, frame, bar);
  // temples from the outer corners back into the bob, each with a small gold hinge
  for (const side of [-1, 1]) {
    const at = onLens(side * LENS_A * 1.02, 0.3, 0.02);
    const end = new V(side * 2.35, 0.4, -0.9); const mid = new V(side * 2.2, 0.36, (at.z + end.z) / 2 + 0.1);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at, mid, end]), 24, 0.09, 8), acetate));
    const hinge = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), gold); hinge.position.copy(at); group.add(hinge);
  }
  return { group, glint };
}

// -- worn on the neck --------------------------------------------------------------------------

export function makeLooks(neck, gold) {
  let built = null;
  const spring = { y: 0, z: 0, vy: 0, vz: 0, last: null };
  function build() {
    const mask = sleepMask(gold); const z = snores(gold);
    const wig = bob(); const shades = sunglasses(gold);
    const midnight = new THREE.Group(); midnight.add(mask.whole, z.group);
    const fashion = new THREE.Group(); fashion.add(wig.group, shades.group);
    midnight.visible = false; fashion.visible = false; neck.add(midnight, fashion);
    return { midnight, fashion, mask, z, wig, shades };
  }

  // Called after the pose is on the model; returns what the face under the look should do.
  return function wear(look, p, parts) {
    if (!look && !built) return;
    built ||= build();
    const { midnight, fashion } = built;
    midnight.visible = look === 'midnight'; fashion.visible = look === 'fashion';
    parts.brow.visible = look !== 'fashion'; // the fringe covers it
    if (parts.ring) parts.ring.visible = look !== 'fashion'; // the lens frame takes the eye ring's place
    const t = p.time; const calm = p.calm;
    if (look === 'midnight') {
      // a slow breath, a droop, and every nine seconds he nods off and jerks back up
      const cycle = t % 9; const nod = cycle > 7.6 ? Math.sin(Math.PI * clamp01((cycle - 7.6) / 1.1)) : 0;
      const jerk = cycle > 8.7 ? Math.sin(Math.PI * clamp01((cycle - 8.7) / 0.3)) : 0;
      neck.rotation.x += calm ? 0.16 : 0.15 + 0.035 * Math.sin(t * 1.3) + 0.2 * ease(nod) - 0.08 * jerk;
      neck.rotation.z += calm ? 0.06 : 0.06 + 0.02 * Math.sin(t * 0.65);
      built.mask.pad.scale.z = 0.98 + (calm ? 0 : 0.025 * Math.sin(t * 1.3));
      built.z.update(t, calm);
    }
    if (look === 'fashion') {
      // chin up, a slow disdainful look round the room
      neck.rotation.x -= 0.13;
      neck.rotation.y += calm ? 0 : 0.1 * Math.sin(t * 0.33);
      // the hem swishes behind every turn of his head
      const dt = Math.min(p.dt || 0, 0.05);
      if (spring.last !== null && dt > 0) {
        const turnSpeed = (neck.rotation.y - spring.last.y) / dt; const tipSpeed = (neck.rotation.z - spring.last.z) / dt;
        spring.vy += (-turnSpeed * 0.06 - spring.y * 60) * dt; spring.vy *= Math.exp(-dt * 7); spring.y += spring.vy * dt;
        spring.vz += (-tipSpeed * 0.05 - spring.z * 60) * dt; spring.vz *= Math.exp(-dt * 7); spring.z += spring.vz * dt;
      }
      spring.last = { y: neck.rotation.y, z: neck.rotation.z };
      built.wig.swish.rotation.set(0, calm ? 0 : spring.y, calm ? 0 : spring.z);
      // the glint crosses every five seconds; every twelve the glasses slide down for a look over them
      built.shades.glint.value = calm ? -2 : -1.6 + 3.6 * clamp01((t % 5) / 0.9);
      const peek = calm ? 0 : (() => { const c = t % 12; return c < 2.6 ? Math.sin(Math.PI * clamp01(c / 2.6)) : 0; })();
      built.shades.group.position.set(EYE.x, EYE.y - 1.25 * ease(Math.min(1, peek * 1.6)), EYE.z + 0.18 * peek); // far enough down that the eye clears the top bar
      built.shades.group.rotation.x = 0.18 * peek;
      if (parts.ring) parts.ring.visible = peek > 0.05; // looking over the glasses, his whole eye shows
      return { peek };
    }
    return null;
  };
}
