// WebGL player for C.L.O.S.E.T.'s 15-second Wardrobe idle loop (Pick, Judge, Put Back).
// Uses the real C.L.O.S.E.T. shading (dress), articulated golden tentacle arms (tentacle),
// and warm boutique lighting/environment (room) from closetGlb.js.
// Supports smooth `called="1|0"` transitions: hoists the clothes rack smoothly upward out of
// frame while gliding C.L.O.S.E.T. into his called dock pose (and reverses on dismiss).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { dress, room, tentacle } from './closetGlb.js';

const GLB_URL = '/closet3d/closet_wardrobe_idle.glb';
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const CLOSET_MATS = new Set(['Burgundy', 'Collar', 'Glint', 'Gold', 'Gold.001', 'GoldSeam', 'Iris', 'Porcelain', 'Pupil', 'Satin', 'Sclera', 'Stitch']);
const WARM_GRADE = new THREE.Color('#edd6c0');

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

let gltfPromise = null;
function loadIdleScene() {
  if (!gltfPromise) {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    loader.setDRACOLoader(draco);
    gltfPromise = loader.loadAsync(GLB_URL).catch((err) => {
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
    this._root.innerHTML = `<style>:host{display:block;width:100%;height:100%;position:relative}canvas{display:block;width:100%;height:100%}slot.ready{display:none}</style><slot></slot><canvas aria-hidden="true"></canvas>`;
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

    const canvas = this._root.querySelector('canvas');
    const slot = this._root.querySelector('slot');

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      return;
    }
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

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    camera.position.set(-0.10, 1.32, 2.62);
    camera.lookAt(-0.08, 1.24, 0.0);

    const resize = () => {
      const w = Math.max(120, this.clientWidth || 390);
      const h = Math.max(120, this.clientHeight || 280);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    this._ro = new ResizeObserver(resize);
    this._ro.observe(this);

    loadIdleScene().then((gltf) => {
      if (!this._alive) return;
      const root = gltf.scene;
      scene.add(root);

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
      const seen = new Set();
      let goldMat = null;
      let seamMat = null;
      root.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        node.frustumCulled = false; // Never cull animated fingers, cuffs, or hands
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (!seen.has(m)) {
            seen.add(m);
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

      const mixer = new THREE.AnimationMixer(root);
      for (const clip of gltf.animations || []) {
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      this._mixer = mixer;

      const callPos = new THREE.Vector3(0.32, 1.24, 0.72);
      const callQuat = new THREE.Quaternion(); // Facing straight toward camera

      const applyHoist = (h) => {
        const e = easeInOutCubic(h);
        // Smoothly pull the clothes rack upward out of frame (theater fly-bar hoist)
        rackGroup.position.y = e * 1.48;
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

      const clock = new THREE.Clock();
      const HOIST_DURATION = 0.52; // seconds to hoist rack up / lower back down
      const loop = () => {
        if (!this._alive) return;
        this._raf = requestAnimationFrame(loop);
        if (document.hidden) return;
        const dt = Math.min(clock.getDelta(), 0.05);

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
      console.warn('[closet-rack-idle] load failed:', err);
    });
  }

  disconnectedCallback() {
    this._alive = false;
    cancelAnimationFrame(this._raf);
    this._ro?.disconnect();
    this._mixer?.stopAllAction();
    this._env?.dispose();
    this._renderer?.dispose();
    this._mounted = false;
  }
}

if (!customElements.get('closet-rack-idle')) {
  customElements.define('closet-rack-idle', ClosetRackIdle);
}
