// The landing Saturn scene in vanilla three.js. It runs in a Web Worker on an OffscreenCanvas
// (saturn.worker.ts) so WebGL setup, shader compiles and frames stay off the main thread; on
// browsers without OffscreenCanvas it runs on the main thread with the same code.
// No DOM access here: sizes, input and visibility arrive through the controller.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  ColorManagement,
  CustomBlending,
  DoubleSide,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Quaternion,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  fogFragment,
  fogVertex,
  planetFragment,
  planetVertex,
  ringFragment,
  ringVertex,
  sparkFragment,
  sparkVertex,
} from "./shaders";

const INTRO = 3.5; // seconds
const RING_IN = 1.35; // in planet radii
const RING_OUT = 2.3;
const FOV = 32;
const CAM_Z = 12;
const MAX_DPR = 1.5;
const PARALLAX = 0.06; // rad, about 3.4 degrees
const TAN_HALF_FOV = Math.tan(((FOV / 2) * Math.PI) / 180);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x: number) => {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};

export type SceneOptions = {
  width: number; // CSS px
  height: number;
  dpr: number;
  lite: boolean; // phones: half the sparks and noise octaves
  reduced: boolean; // prefers-reduced-motion: one still frame, no intro, no parallax
};

export type SaturnController = {
  resize(width: number, height: number): void;
  pointer(x: number, y: number): void; // -1..1
  scroll(y: number): void; // CSS px
  setRunning(run: boolean): void; // tab visible and canvas on screen
  setReduced(reduced: boolean): void;
  dispose(): void;
};

type Raf = (cb: (t: number) => void) => number;

export function createSaturnScene(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  opts: SceneOptions,
  onFirstFrame: () => void,
): SaturnController {
  const raf: Raf =
    typeof self.requestAnimationFrame === "function"
      ? self.requestAnimationFrame.bind(self)
      : (cb) => self.setTimeout(() => cb(performance.now()), 16) as unknown as number;
  const cancelRaf: (id: number) => void =
    typeof self.cancelAnimationFrame === "function" ? self.cancelAnimationFrame.bind(self) : self.clearTimeout.bind(self);

  const { lite } = opts;
  let reduced = opts.reduced;

  ColorManagement.enabled = false; // colors in the shaders are sRGB already
  // throws when WebGL is unavailable; the caller shows the static fallback
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0x0e0b14, 1);
  renderer.setPixelRatio(Math.min(opts.dpr || 1, MAX_DPR));

  const defines = { OCTAVES: lite ? 3 : 6, OCTAVES3: lite ? 2 : 4 };
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAM_Z);

  // ---- planet + ring
  const rig = new Group(); // position + parallax
  const tilt = new Group(); // axial tilt, scale, breathing
  // open the ring toward the camera, turn it slightly sideways, then tilt it 22 degrees on screen
  // (right side up: the same look as the logo's -20 degree CSS rotation)
  tilt.rotation.set(0.36, 0.26, (22 * Math.PI) / 180, "ZYX");
  rig.add(tilt);
  scene.add(rig);

  const shared = {
    uLight: { value: new Vector3(0.9, 0.8, 0.6).normalize() },
    uCenter: { value: new Vector3() },
    uRingNormal: { value: new Vector3(0, 1, 0) },
    uScale: { value: 1 },
    uRingIn: { value: RING_IN },
    uRingOut: { value: RING_OUT },
    uFade: { value: 0 },
  };

  const planetGeo = new SphereGeometry(1, lite ? 64 : 128, lite ? 48 : 96);
  const planetMat = new ShaderMaterial({
    defines,
    uniforms: { ...shared, uTime: { value: 0 } },
    vertexShader: planetVertex,
    fragmentShader: planetFragment,
  });
  const planet = new Mesh(planetGeo, planetMat);
  tilt.add(planet);

  const ringGeo = new RingGeometry(RING_IN, RING_OUT, lite ? 160 : 256, 1);
  const ringMat = new ShaderMaterial({
    uniforms: { ...shared, uFlareAngle: { value: 0 }, uFlareAmt: { value: 0 } },
    vertexShader: ringVertex,
    fragmentShader: ringFragment,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const ring = new Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2; // equatorial plane (local XZ)
  ring.renderOrder = 1;
  tilt.add(ring);

  // ---- sparks
  const count = lite ? 260 : 520;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const sparkGeo = new BufferGeometry();
  sparkGeo.setAttribute("aSeed", new BufferAttribute(seeds, 4));
  sparkGeo.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  const sparkMat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBox: { value: new Vector2(1, 1) },
      uOrigin: { value: new Vector3() },
      uPixel: { value: 100 },
      uFade: { value: 0 },
    },
    vertexShader: sparkVertex,
    fragmentShader: sparkFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const sparks = new Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 20;
  scene.add(sparks);

  // ---- haze curtain, full screen, in front of the planet
  const fogGeo = new PlaneGeometry(2, 2);
  const fogMat = new ShaderMaterial({
    defines,
    uniforms: {
      uRes: { value: new Vector2(1, 1) },
      uTime: { value: 0 },
      uCenter: { value: new Vector2() },
      uRadius: { value: 1 },
      uRingA: { value: new Vector2() },
      uRingB: { value: new Vector2() },
      uRingInner: { value: RING_IN / RING_OUT },
      uOpen: { value: 0 },
      uRingOpen: { value: 0 },
      uFlareAmt: { value: 0 },
      uWide: { value: 1 },
    },
    vertexShader: fogVertex,
    fragmentShader: fogFragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const fog = new Mesh(fogGeo, fogMat);
  fog.frustumCulled = false;
  fog.renderOrder = 10;
  scene.add(fog);

  // ---- layout
  const res = fogMat.uniforms.uRes.value as Vector2;
  const layout = { base: new Vector3(), radius: 1, halfH: 1, pxPerUnit: 1, wide: true };

  // Screen-space box (0..1, y down) of planet + ring for a planet radius R at `base`, at rest (no parallax).
  const fitQ = new Quaternion();
  const fitV = new Vector3();
  const measure = (base: Vector3, R: number) => {
    tilt.updateMatrix();
    fitQ.copy(tilt.quaternion);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const add = (v: Vector3) => {
      v.project(camera);
      const x = (v.x + 1) / 2, y = (1 - v.y) / 2;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    };
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      add(fitV.set(Math.cos(a) * RING_OUT, 0, Math.sin(a) * RING_OUT).applyQuaternion(fitQ).multiplyScalar(R).add(base));
      add(fitV.set(Math.cos(a), Math.sin(a), 0).multiplyScalar(R).add(base)); // planet silhouette
    }
    return { x0, x1, y0, y1 };
  };
  /** Largest radius that meets the target width (fraction of the screen) and stays inside the limits. */
  const fitRadius = (
    base: Vector3,
    lim: { width: number; right: number; top: number; bottom?: number; height?: number },
  ) => {
    // the box scales about the planet's own screen position
    fitV.copy(base).project(camera);
    const cx = (fitV.x + 1) / 2;
    const cy = (1 - fitV.y) / 2;
    let R = 1;
    for (let i = 0; i < 4; i++) {
      const b = measure(base, R);
      let k = lim.width / (b.x1 - b.x0);
      k = Math.min(k, (lim.right - cx) / (b.x1 - cx), (cx - (1 - lim.right)) / (cx - b.x0));
      k = Math.min(k, (cy - (1 - lim.top)) / (cy - b.y0));
      if (lim.bottom) k = Math.min(k, (lim.bottom - cy) / (b.y1 - cy));
      if (lim.height) k = Math.min(k, lim.height / (b.y1 - b.y0));
      R *= k;
    }
    return R;
  };
  const resize = (w: number, h: number) => {
    w = Math.max(1, w);
    h = Math.max(1, h);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const halfH = CAM_Z * TAN_HALF_FOV;
    const halfW = halfH * camera.aspect;
    layout.halfH = halfH;
    const wide = w >= 768 && camera.aspect >= 0.9; // same rule as the `wide` CSS variant
    layout.wide = wide;
    fogMat.uniforms.uWide.value = wide ? 1 : 0;
    camera.updateMatrixWorld();
    if (wide) {
      // planet centered at 68% / 50%; planet + ring about 57% of the width, never cut at the edges
      layout.base.set(halfW * 0.36, 0, 0);
      layout.radius = fitRadius(layout.base, { width: 0.58, right: 0.975, top: 0.9, bottom: 0.9 });
    } else {
      // phones and portrait tablets: planet on top, behind the copy
      layout.base.set(0, halfH * 0.4, 0);
      layout.radius = fitRadius(layout.base, { width: 0.88, right: 0.97, top: 0.97, height: 0.42 });
    }
    renderer.getDrawingBufferSize(res);
    layout.pxPerUnit = res.y / (2 * halfH);
    sparkMat.uniforms.uBox.value.set(halfW * 1.05, halfH * 1.05);
    sparkMat.uniforms.uPixel.value = layout.pxPerUnit;
  };

  // ---- per-frame state
  const input = { x: 0, y: 0, sx: 0, sy: 0, scroll: 0 };
  const tmpQ = new Quaternion();
  const tmpV = new Vector3();
  const toPx = (v: Vector3, out: Vector2) => {
    tmpV.copy(v).project(camera);
    return out.set(((tmpV.x + 1) / 2) * res.x, ((tmpV.y + 1) / 2) * res.y);
  };
  const cPx = new Vector2();
  const aPx = new Vector2();
  const bPx = new Vector2();
  const axisX = new Vector3();
  const axisZ = new Vector3();
  const center = new Vector3();

  const SETTLED = INTRO + 4;
  let time = reduced ? SETTLED : 0;

  const update = (dt: number) => {
    time += dt;
    const t = time;
    const k = easeOutCubic(t / INTRO);
    const still = reduced;

    // parallax (smoothed); none when motion is reduced
    const follow = still ? 1 : Math.min(1, dt * 3);
    input.sx += ((still ? 0 : input.x) - input.sx) * follow;
    input.sy += ((still ? 0 : input.y) - input.sy) * follow;

    const R = layout.radius;
    const breath = still ? 1 : 1 + 0.015 * Math.sin(t * 0.7);
    const scroll = still ? 0 : Math.min(input.scroll, 600);
    rig.position.set(
      layout.base.x,
      layout.base.y + (1 - k) * -0.18 * layout.halfH + ((scroll * renderer.getPixelRatio()) / layout.pxPerUnit) * 0.35,
      (1 - k) * -26,
    );
    rig.rotation.set(-input.sy * PARALLAX * 0.8, input.sx * PARALLAX, 0);
    tilt.scale.setScalar(R * breath);
    planet.rotation.y = 0.4 + t * 0.045;
    sparks.position.set(input.sx * 0.12, -input.sy * 0.08, 0);

    scene.updateMatrixWorld();
    tilt.getWorldPosition(center);
    tilt.getWorldQuaternion(tmpQ);
    const s = R * breath;
    shared.uCenter.value.copy(center);
    shared.uRingNormal.value.set(0, 1, 0).applyQuaternion(tmpQ);
    shared.uScale.value = s;
    shared.uFade.value = easeOutCubic(t / 0.9);

    // screen-space planet disc and ring ellipse, for the haze
    toPx(center, cPx);
    axisX.set(1, 0, 0).applyQuaternion(tmpQ).multiplyScalar(RING_OUT * s).add(center);
    axisZ.set(0, 0, 1).applyQuaternion(tmpQ).multiplyScalar(RING_OUT * s).add(center);
    toPx(axisX, aPx).sub(cPx);
    toPx(axisZ, bPx).sub(cPx);
    const dist = camera.position.distanceTo(center);
    const rPx = (s / (dist * TAN_HALF_FOV)) * (res.y / 2);

    const fu = fogMat.uniforms;
    fu.uTime.value = t;
    fu.uCenter.value.copy(cPx);
    fu.uRadius.value = rPx;
    fu.uRingA.value.copy(aPx);
    fu.uRingB.value.copy(bPx);
    fu.uOpen.value = easeOutCubic((t - 0.8) / 2.7);
    fu.uRingOpen.value = easeOutCubic((t - 0.35) / 2.6);

    // flare along the front edge of the ring, late in the intro
    const f = clamp01((t - 2.0) / 1.5);
    const flare = still ? 0 : Math.sin(Math.PI * f);
    ringMat.uniforms.uFlareAmt.value = flare;
    ringMat.uniforms.uFlareAngle.value = -Math.PI + 0.25 + easeInOut(f) * (Math.PI - 0.3);
    fu.uFlareAmt.value = flare;

    planetMat.uniforms.uTime.value = t;
    sparkMat.uniforms.uTime.value = t;
    sparkMat.uniforms.uFade.value = easeOutCubic((t - 0.5) / 2.5);
  };

  // ---- loop
  let handle = 0;
  let last = 0;
  let running = false;
  let shown = false;
  let ready = false; // shaders compiled
  const draw = () => {
    renderer.render(scene, camera);
    if (!shown) {
      shown = true;
      onFirstFrame();
    }
  };
  const frame = (now: number) => {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now;
    update(dt);
    draw();
    handle = raf(frame);
  };
  const renderStill = () => {
    if (!ready) return;
    update(0);
    draw();
  };
  const sync = () => {
    const run = ready && running && !reduced;
    if (run && !handle) {
      last = 0;
      handle = raf(frame);
    } else if (!run && handle) {
      cancelRaf(handle);
      handle = 0;
    }
  };

  resize(opts.width, opts.height);
  update(0);
  // compile every program up front (in parallel where KHR_parallel_shader_compile exists),
  // so the intro does not stall on its first frames
  renderer
    .compileAsync(scene, camera)
    .catch(() => undefined)
    .then(() => {
      ready = true;
      if (reduced) renderStill();
      sync();
    });

  return {
    resize(w, h) {
      resize(w, h);
      if (reduced) renderStill();
    },
    pointer(x, y) {
      input.x = x;
      input.y = y;
    },
    scroll(y) {
      input.scroll = y;
    },
    setRunning(run) {
      running = run;
      sync();
    },
    setReduced(r) {
      reduced = r;
      if (reduced) {
        time = SETTLED;
        renderStill();
      }
      sync();
    },
    dispose() {
      if (handle) cancelRaf(handle);
      handle = 0;
      for (const o of [planetGeo, planetMat, ringGeo, ringMat, sparkGeo, sparkMat, fogGeo, fogMat]) o.dispose();
      renderer.dispose();
    },
  };
}
