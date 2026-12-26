// WebGL player for C.L.O.S.E.T.'s 15-second Wardrobe idle loop (Pick, Judge, Put Back).
// Uses the real C.L.O.S.E.T. shading (dress), articulated golden tentacle arms (tentacle),
// and warm boutique lighting/environment (room) from closetGlb.js.
// Each mount plays its own clone of the cached scene: the cached glTF is never changed, so
// leaving and coming back (a tab, a sheet) never stacks a second pair of arms or a second rack.
// The camera is fitted to everything the 15-second loop sweeps through, so he never leaves the frame.
// Supports smooth `called="1|0"` transitions: hoists the clothes rack smoothly upward out of
// frame while gliding C.L.O.S.E.T. into his called dock pose (and reverses on dismiss).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dress, room, tentacle } from './closetGlb.js';

const GLB_URL = '/closet3d/closet_wardrobe_idle.glb';
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const CLOSET_MATS = new Set(['Burgundy', 'Collar', 'Glint', 'Gold', 'Gold.001', 'GoldSeam', 'Iris', 'Porcelain', 'Pupil', 'Satin', 'Sclera', 'Stitch']);
const WARM_GRADE = new THREE.Color('#edd6c0');

const FIT_MARGIN = 0.06; // share of the frame kept clear around the fitted loop
const VIEW_DIR = new THREE.Vector3(-0.02, -0.08, -2.62).normalize(); // straight on, a touch from above
const ARM_RING = 0.31; // the widest arm ring's radius, in his own units (THICK[0] in closetGlb.js)

// Grade a shared material once, however many times the player mounts.
function gradeOnce(m) {
  if (m.userData.rackIdleGraded) return;
  m.userData.rackIdleGraded = true;
  if (CLOSET_MATS.has(m.name)) {
    dress(m);
  } else if (m.name === 'Mat_Chrome') {
    m.color.set('#e0c392');
    m.metalness = 0.92;
    m.roughness = 0.16;
    m.envMapIntensity = 0.95;
  } else if (m.name === 'Mat_HangerWood') {
    m.color.set('#b87c4b');
    m.roughness = 0.44;
    m.envMapIntensity = 0.55;
  } else if (m.name === 'Mat_BlackRubber') {
    m.color.set('#1f1514');
    m.roughness = 0.72;
    m.envMapIntensity = 0.35;
  } else {
    m.color.multiply(WARM_GRADE);
    m.envMapIntensity = 0.42;
  }
}

// Place the camera as close as it can be with every point of `pts` (flat x, y, z) inside the
// frame, keeping the view direction. With the direction fixed this is exact: a point at screen
// offset a and depth f from the aim needs distance |a| / (limit * tan) - f, so the distance is a max
// over the points, and centring them is a convex search along each screen axis.
export function fitCamera(camera, pts, margin = FIT_MARGIN) {
  const n = pts.length / 3;
  if (!n) return;
  const F = VIEW_DIR;
  const R = new THREE.Vector3().crossVectors(F, camera.up).normalize(); // screen right
  const U = new THREE.Vector3().crossVectors(R, F); // screen up
  const a = new Float32Array(n); const b = new Float32Array(n); const f = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = pts[i * 3]; const y = pts[i * 3 + 1]; const z = pts[i * 3 + 2];
    a[i] = x * R.x + y * R.y + z * R.z;
    b[i] = x * U.x + y * U.y + z * U.z;
    f[i] = x * F.x + y * F.y + z * F.z;
  }
  const ty = (1 - margin) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom;
  const tx = ty * camera.aspect;
  const need = (c, k, s) => { let d = -Infinity; for (let i = 0; i < n; i += 1) d = Math.max(d, Math.abs(c[i] - s) / k - f[i]); return d; };
  const centre = (c, k) => {
    let lo = Infinity; let hi = -Infinity;
    for (let i = 0; i < n; i += 1) { lo = Math.min(lo, c[i]); hi = Math.max(hi, c[i]); }
    for (let i = 0; i < 40; i += 1) {
      const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3;
      if (need(c, k, m1) <= need(c, k, m2)) hi = m2; else lo = m1;
    }
    return (lo + hi) / 2;
  };
  const sx = centre(a, tx); const sy = centre(b, ty);
  let d = Math.max(need(a, tx, sx), need(b, ty, sy));
  let deepest = 0;
  for (let i = 0; i < n; i += 1) d = Math.max(d, camera.near * 2 - f[i]); // nothing behind the lens
  for (let i = 0; i < n; i += 1) deepest = Math.max(deepest, f[i] + d);
  const aim = new THREE.Vector3().addScaledVector(R, sx).addScaledVector(U, sy);
  camera.position.copy(aim).addScaledVector(F, -d);
  camera.lookAt(aim);
  camera.far = Math.max(camera.far, deepest + 1);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

let gltfPromise = null;
function loadIdleScene() {
  if (!gltfPromise) {
    gltfPromise = new GLTFLoader().loadAsync(GLB_URL).catch((err) => {
      gltfPromise = null;
      throw err;
    });
  }
  return gltfPromise;
}

class ClosetRackIdle extends HTMLElement {
  static get observedAttributes() {
    return ['called'];
  }

  constructor() {
    super();
    this._root = this.attachShadow({ mode: 'open' });
    this._root.innerHTML = `<style>:host{display:block;width:100%;height:100%;position:relative}canvas{display:block;width:100%;height:100%}slot.ready{display:none}</style><slot></slot>`;
    this._called = false;
    this._hoist = 0; // 0 = rack down & idling, 1 = rack hoisted up & C.L.O.S.E.T. called
  }

  attributeChangedCallback(name, _oldVal, newVal) {
    if (name === 'called') {
      this._called = newVal === '1';
      if (reduced()) this._hoist = this._called ? 1 : 0;
    }
  }

  connectedCallback() {
    if (this._mounted) return;
    this._mounted = true;
    this._alive = true;
    this._raf = 0;
    this._called = this.getAttribute('called') === '1';
    this._hoist = this._called ? 1 : 0;
    const mount = {};
    this._mount = mount;
    const live = () => this._alive && this._mount === mount; // a stale load never starts a second loop

    // A fresh canvas per mount: the last one's context was released on disconnect.
    this._root.querySelector('canvas')?.remove();
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    this._root.append(canvas);
    const slot = this._root.querySelector('slot');
    slot.classList.remove('ready');

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      return;
    }
    this._onContextLost = (event) => {
      if (!live()) return;
      event.preventDefault();
      slot.classList.remove('ready');
      this._cleanup(false);
      this._retries = (this._retries || 0) + 1;
      if (this._retries > 5) return;
      const delay = 1500 * (2 ** (this._retries - 1));
      const retry = () => {
        clearTimeout(this._retryTimer);
        this._retryTimer = 0;
        if (!this.isConnected || this._mounted) return;
        if (document.hidden) {
          this._onVisible = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', this._onVisible); this._onVisible = null; retry(); } };
          document.addEventListener('visibilitychange', this._onVisible);
          return;
        }
        this.connectedCallback();
      };
      this._retryTimer = setTimeout(retry, delay);
    };
    canvas.addEventListener('webglcontextlost', this._onContextLost);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    this._renderer = renderer;

    const scene = new THREE.Scene();
    const envTex = room(renderer);
    scene.environment = envTex;
    this._env = envTex;

    for (const [colour, power, where] of [
      ['#fff1e0', 1.25, [-6, 8, 9]],
      ['#ffe6d2', 0.35, [9, 0, 8]],
      ['#ffcf98', 1.35, [7, 5, -4]],
    ]) {
      const light = new THREE.DirectionalLight(colour, power);
      light.position.set(...where);
      scene.add(light);
    }
    scene.add(new THREE.HemisphereLight(0xfff0dc, 0x4e211b, 0.42));

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    camera.position.set(-0.10, 1.32, 2.62);
    camera.lookAt(-0.08, 1.24, 0.0);
    let loopPts = null; // everything the idle loop sweeps through, once loaded

    const resize = () => {
      const w = Math.max(120, this.clientWidth || 390);
      const h = Math.max(120, this.clientHeight || 280);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (loopPts) fitCamera(camera, loopPts);
    };
    resize();
    this._ro = new ResizeObserver(resize);
    this._ro.observe(this);

    loadIdleScene().then((gltf) => {
      if (!live()) return;
      const root = gltf.scene.clone(true); // never change the cached scene
      scene.add(root);
      this._scene = scene;
      this._model = root;

      // Separate rack + hangers + cap into a hoistable group so calling C.L.O.S.E.T.
      // pulls the rack smoothly up out of frame without affecting C.L.O.S.E.T.
      const rackGroup = new THREE.Group();
      rackGroup.name = 'RackHoistGroup';
      root.add(rackGroup);
      const closetNode = root.getObjectByName('Closet');
      for (const child of [...root.children]) {
        if (child !== rackGroup && child !== closetNode) {
          rackGroup.attach(child);
        }
      }

      // 1) Dress real C.L.O.S.E.T. materials, disable frustum culling on animated hands/meshes,
      //    and warm-grade the rack + clothes to match the web palette
      let goldMat = null;
      let seamMat = null;
      root.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        node.frustumCulled = false; // Never cull animated fingers, cuffs, or hands
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          gradeOnce(m);
          if (m.name === 'Gold' || (!goldMat && m.name?.startsWith('Gold') && m.name !== 'GoldSeam')) goldMat = m;
          if (m.name === 'GoldSeam' || (!seamMat && m.name === 'Satin')) seamMat = m;
        }
      });

      // 2) Attach C.L.O.S.E.T.'s real articulated golden tentacle arms (L & R)
      const arms = [];
      if (closetNode && goldMat) {
        // Clone without vertexColors so the instanced tentacle rings always render solid brushed gold
        const armGold = goldMat.clone();
        armGold.vertexColors = false;
        const armSeam = (seamMat || goldMat).clone();
        armSeam.vertexColors = false;
        this._armMats = [armGold, armSeam];
        for (const side of ['L', 'R']) {
          const shoulder = closetNode.getObjectByName(`Shoulder${side}`);
          const elbow = closetNode.getObjectByName(`Elbow${side}`);
          const wrist = closetNode.getObjectByName(`Wrist${side}`);
          if (shoulder && elbow && wrist) {
            arms.push({
              shoulder,
              elbow,
              wrist,
              tube: tentacle(closetNode, armGold, armSeam),
            });
          }
        }
      }
      this._armCount = arms.length;

      const vS = new THREE.Vector3();
      const vE = new THREE.Vector3();
      const vW = new THREE.Vector3();
      const vC1 = new THREE.Vector3();
      const vC2 = new THREE.Vector3();
      const updateArms = () => {
        if (!arms.length) return;
        closetNode.updateWorldMatrix(true, true);
        for (const arm of arms) {
          arm.shoulder.getWorldPosition(vS); closetNode.worldToLocal(vS);
          arm.elbow.getWorldPosition(vE); closetNode.worldToLocal(vE);
          arm.wrist.getWorldPosition(vW); closetNode.worldToLocal(vW);
          vC1.copy(vS).lerp(vE, 1.12);
          vC2.copy(vW).lerp(vE, 0.55);
          arm.tube.lay(vS, vC1, vC2, vW);
        }
      };

      slot.classList.add('ready');
      this._ready = true;
      const okAt = this._retries || 0;
      setTimeout(() => { if (live() && (this._retries || 0) === okAt) this._retries = 0; }, 10000);

      const mixer = new THREE.AnimationMixer(root);
      for (const clip of gltf.animations || []) {
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      this._mixer = mixer;

      // Fit the camera to the whole loop: his head, hands and the swung hanger at every moment,
      // plus the rack down to its casters. Each mesh adds the corners of its own box as it moves
      // (one big world box would frame its empty corners too), and each arm adds points along
      // its curve, padded by the widest ring.
      const span = Math.max(0, ...(gltf.animations || []).map((clip) => clip.duration));
      const pts = [];
      const pt = new THREE.Vector3();
      const seen = new Map(); // a mesh that has not moved since the last sample adds nothing new
      for (let t = 0; t <= span; t += 0.2) {
        mixer.setTime(t);
        root.updateMatrixWorld(true);
        root.traverse((node) => {
          if (!node.isMesh || node.isInstancedMesh) return;
          const last = seen.get(node);
          if (last?.equals(node.matrixWorld)) return;
          seen.set(node, node.matrixWorld.clone());
          if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
          const { min, max } = node.geometry.boundingBox;
          for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
            pt.set(x, y, z).applyMatrix4(node.matrixWorld);
            pts.push(pt.x, pt.y, pt.z);
          }
        });
        if (arms.length) {
          updateArms();
          for (const arm of arms) {
            for (let i = 0; i <= 12; i += 1) {
              const at = arm.tube.curve.getPoint(i / 12);
              for (const x of [-ARM_RING, ARM_RING]) for (const y of [-ARM_RING, ARM_RING]) for (const z of [-ARM_RING, ARM_RING]) {
                closetNode.localToWorld(pt.set(at.x + x, at.y + y, at.z + z));
                pts.push(pt.x, pt.y, pt.z);
              }
            }
          }
        }
      }
      mixer.setTime(0);
      loopPts = Float32Array.from(pts);
      fitCamera(camera, loopPts);
      let low = Infinity; let high = -Infinity;
      for (let i = 1; i < loopPts.length; i += 3) { low = Math.min(low, loopPts[i]); high = Math.max(high, loopPts[i]); }
      const rackLift = high - low + 0.3; // far enough to clear the top of the frame

      const callPos = new THREE.Vector3(0.32, 1.24, 0.72);
      const callQuat = new THREE.Quaternion(); // Facing straight toward camera

      const applyHoist = (h) => {
        const e = easeInOutCubic(h);
        // Smoothly pull the clothes rack upward out of frame (theater fly-bar hoist)
        rackGroup.position.y = e * rackLift;
        rackGroup.visible = h < 0.995;
        // Smoothly glide & turn C.L.O.S.E.T. toward his called bottom-right dock pose
        if (closetNode && e > 0.001) {
          closetNode.position.lerp(callPos, e);
          closetNode.quaternion.slerp(callQuat, e);
        }
      };

      if (reduced()) {
        mixer.setTime(7.4);
        applyHoist(this._hoist);
        updateArms();
        renderer.render(scene, camera);
        return;
      }

      let lastTick = performance.now();
      const HOIST_DURATION = 0.52; // seconds to hoist rack up / lower back down
      const loop = (now = performance.now()) => {
        if (!live()) return;
        this._raf = requestAnimationFrame(loop);
        if (document.hidden) { lastTick = now; return; }
        const elapsed = now - lastTick;
        if (elapsed < 32 && this._hoist === ((this._called || this.parentElement?.classList.contains('is-called')) ? 1 : 0)) return;
        const dt = Math.min(elapsed / 1000, 0.05);
        lastTick = now;

        const target = (this._called || this.parentElement?.classList.contains('is-called')) ? 1 : 0;
        if (this._hoist !== target) {
          const step = dt / HOIST_DURATION;
          this._hoist = target > this._hoist
            ? Math.min(1, this._hoist + step)
            : Math.max(0, this._hoist - step);
        }

        // Only advance the idle rack loop while rack is down (or transitioning)
        if (this._hoist < 0.995) {
          mixer.update(dt * (1 - this._hoist * 0.75));
          applyHoist(this._hoist);
          updateArms();
          renderer.render(scene, camera);
        }
      };
      loop();
    }).catch((err) => {
      if (live()) console.warn('[closet-rack-idle] load failed:', err);
    });
  }

  _cleanup(forceLoss = true) {
    this._alive = false;
    this._mount = null;
    cancelAnimationFrame(this._raf);
    this._ro?.disconnect();
    this._mixer?.stopAllAction();
    if (this._model) {
      // The clone shares the cached geometry and materials: free only what this mount made.
      this._model.traverse((node) => { if (node.isInstancedMesh) { node.geometry.dispose(); node.dispose(); } });
      this._scene?.remove(this._model);
    }
    for (const m of this._armMats || []) m.dispose();
    this._env?.dispose();
    this._renderer?.dispose();
    if (forceLoss) this._renderer?.forceContextLoss(); // browsers cap live WebGL contexts; give this one back
    this._model = this._scene = this._mixer = this._renderer = this._env = null;
    this._armMats = null;
    this._mounted = false;
  }

  disconnectedCallback() {
    clearTimeout(this._retryTimer);
    this._retryTimer = 0;
    if (this._onVisible) {
      document.removeEventListener('visibilitychange', this._onVisible);
      this._onVisible = null;
    }
    this._retries = 0;
    this._cleanup(true);
  }
}

if (!customElements.get('closet-rack-idle')) {
  customElements.define('closet-rack-idle', ClosetRackIdle);
}
