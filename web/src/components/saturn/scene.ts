// The landing Saturn scene in vanilla three.js: a planet pushing against a thin elastic membrane
// that covers the screen. It runs in a Web Worker on an OffscreenCanvas (saturn.worker.ts) so WebGL
// setup, shader compiles and frames stay off the main thread; on browsers without OffscreenCanvas
// it runs on the main thread with the same code.
// Pass 1: planet, ring, haze and sparks into a half-resolution render target with mipmaps.
// Pass 2: the membrane, a full-screen plane displaced by the planet and the ring, showing pass 1
// refracted and blurred by its distance to what is behind it. The canvas is transparent over the
// page background, which carries the theme colors.
// No DOM access here: sizes, input, theme and visibility arrive through the controller.
import {
  BufferAttribute,
  BufferGeometry,
  ColorManagement,
  CustomBlending,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NoBlending,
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
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import {
  fogFragment,
  fogVertex,
  membraneFragment,
  membraneVertex,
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
const RT_SCALE = 0.5; // the world behind the membrane renders at half resolution
const PUSH_START = INTRO + 1.5; // first hard push
const PUSH_PERIOD = 7; // seconds between hard pushes
const PUSH_GAIN = 0.15; // +15% displacement at the peak of a push
const HOVER_GAIN = 0.08; // pointer over the planet: a little more push toward it
const SPRING_K = (2 * Math.PI / 0.85) ** 2; // the membrane rings at about 1.2 Hz
const SPRING_C = 2 * 0.2 * Math.sqrt(SPRING_K); // damping ratio 0.2: a few soft overshoots
const REDUCED_PUSH = 1.07; // reduced motion: one frame, the sheet half-way into a push

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x: number) => {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};

export type Theme = "light" | "dark";

export type SceneOptions = {
  width: number; // CSS px
  height: number;
  dpr: number;
  lite: boolean; // phones: half the membrane segments, sparks and noise octaves
  reduced: boolean; // prefers-reduced-motion: one still frame, no intro, no parallax
  theme: Theme;
};

export type SaturnController = {
  resize(width: number, height: number): void;
  /** -1..1 over the viewport; active is false once a touch ends (the push toward it fades) */
  pointer(x: number, y: number, active: boolean): void;
  scroll(y: number): void; // CSS px
  setRunning(run: boolean): void; // tab visible and canvas on screen
  setReduced(reduced: boolean): void;
  setTheme(theme: Theme): void;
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
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0); // transparent: the page background shows through
  renderer.setPixelRatio(Math.min(opts.dpr || 1, MAX_DPR));

  const defines = { OCTAVES: lite ? 3 : 6, OCTAVES3: lite ? 2 : 4 };
  const scene = new Scene(); // pass 1: the world behind the membrane
  const front = new Scene(); // pass 2: the membrane
  const dark = { value: opts.theme === "dark" ? 1 : 0, target: opts.theme === "dark" ? 1 : 0 };
  const uDark = { value: dark.value };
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
    uniforms: { ...shared, uTime: { value: 0 }, uDark },
    vertexShader: planetVertex,
    fragmentShader: planetFragment,
  });
  const planet = new Mesh(planetGeo, planetMat);
  tilt.add(planet);

  const ringGeo = new RingGeometry(RING_IN, RING_OUT, lite ? 160 : 256, 1);
  const ringMat = new ShaderMaterial({
    uniforms: { ...shared, uFlareAngle: { value: 0 }, uFlareAmt: { value: 0 }, uDark },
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
      uDark,
    },
    vertexShader: sparkVertex,
    fragmentShader: sparkFragment,
    transparent: true,
    depthWrite: false,
    // premultiplied: added light on dark, faint dots on light
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const sparks = new Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 20;
  scene.add(sparks);

  // ---- haze, full screen, over the planet but behind the membrane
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
      uDark,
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

  // ---- membrane: a camera-facing plane at the planet's depth, displaced in the vertex shader
  // about square cells whatever the aspect ratio: 256 x 256 on desktop, 128 x 128 on phones (same count)
  const seg = lite ? 128 : 256;
  let membraneGeo = new PlaneGeometry(2, 2, seg, seg);
  let gridAspect = 1;
  const ringInv = new Float32Array(4); // mat2, column-major
  const rt = new WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    samples: lite ? 0 : 4,
  });
  const mu = {
    uScene: { value: rt.texture },
    uRes: { value: new Vector2(1, 1) },
    uSceneTexel: { value: new Vector2(1, 1) },
    uMaxLod: { value: 4 },
    uFar: { value: 1 },
    uPx: { value: 0.01 },
    uLight: shared.uLight,
    uDark,
    uPlanet: { value: new Vector2() },
    uPeak: { value: new Vector2() },
    uRs: { value: 1 },
    uRingInv: { value: ringInv },
    uRingZ: { value: new Vector2(0, 1) },
    uRingIn: { value: RING_IN / RING_OUT },
    uAd: { value: 0 },
    uAr: { value: 0 },
    uTime: { value: 0 },
    uHalf: { value: new Vector2(1, 1) },
    uCalm: { value: new Vector4(1, 0, 0.34, 0.5) },
  };
  const membraneMat = new ShaderMaterial({
    defines,
    uniforms: mu,
    vertexShader: membraneVertex,
    fragmentShader: membraneFragment,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending, // it writes the final premultiplied pixel
  });
  const membrane = new Mesh(membraneGeo, membraneMat);
  membrane.frustumCulled = false;
  front.add(membrane);

  // ---- layout
  const res = fogMat.uniforms.uRes.value as Vector2;
  const layout = { base: new Vector3(), radius: 1, halfH: 1, halfW: 1, pxPerUnit: 1, wide: true };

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
    layout.halfW = halfW;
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
    const rw = Math.max(1, Math.round(res.x * RT_SCALE));
    const rh = Math.max(1, Math.round(res.y * RT_SCALE));
    rt.setSize(rw, rh);
    mu.uRes.value.copy(res);
    mu.uSceneTexel.value.set(1 / rw, 1 / rh);
    mu.uMaxLod.value = Math.min(5, Math.max(2.5, Math.log2(rh / 34)));
    mu.uPx.value = (2 * halfH) / res.y;
    mu.uHalf.value.set(halfW, halfH);
    // the sheet covers the view at z = 0, with a margin
    membrane.scale.set(halfW * 1.04, halfH * 1.04, 1);
    const aspect = camera.aspect;
    if (Math.abs(Math.log(aspect / gridAspect)) > 0.25) {
      gridAspect = aspect;
      membraneGeo.dispose();
      const k = Math.sqrt(aspect);
      membraneGeo = new PlaneGeometry(2, 2, Math.max(16, Math.round(seg * k)), Math.max(16, Math.round(seg / k)));
      membrane.geometry = membraneGeo;
    }
    // flat over the copy: left 40% on wide screens, the bottom on phones
    if (wide) mu.uCalm.value.set(1, 0, 0.34, 0.5);
    else mu.uCalm.value.set(0, 1, 0.38, 0.55);
    sparkMat.uniforms.uBox.value.set(halfW * 1.05, halfH * 1.05);
    sparkMat.uniforms.uPixel.value = layout.pxPerUnit;
  };

  // ---- per-frame state
  const input = { x: 0, y: 0, sx: 0, sy: 0, scroll: 0, active: false };
  const hover = { amt: 0, x: 0, y: 0 };
  // the membrane follows the planet's push through damped springs (dome and ring)
  const spring = { d: 1, vd: 0, r: 1, vr: 0 };
  const stepSpring = (target: number, x: number, v: number, dt: number) => {
    const a = SPRING_K * (target - x) - SPRING_C * v;
    v += a * dt;
    return [x + v * dt, v] as const;
  };
  /** 0..1..0: ease in to the hard push, hold, ease out back */
  const pushEnvelope = (t: number) => {
    if (t < 0) return 0;
    const p = t % PUSH_PERIOD;
    if (p < 1.4) return easeInOut(p / 1.4);
    if (p < 2.0) return 1;
    if (p < 3.0) return 1 - easeInOut(p - 2.0);
    return 0;
  };
  const project = (v: Vector3, out: Vector2) => {
    // onto the plane z = 0 along the ray from the camera (camera on the z axis)
    const k = CAM_Z / (CAM_Z - v.z);
    return out.set(v.x * k, v.y * k);
  };
  const pPlanet = new Vector2();
  const pA = new Vector2();
  const pB = new Vector2();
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

    // theme cross-fade
    dark.value = still || dt === 0 ? dark.target : dark.value + (dark.target - dark.value) * Math.min(1, dt * 3);
    uDark.value = dark.value;

    // hard push every few seconds; the membrane follows through springs and rings a little
    const push = still ? 0 : pushEnvelope(t - PUSH_START);
    if (still) {
      spring.d = spring.r = REDUCED_PUSH;
      spring.vd = spring.vr = 0;
    } else {
      const td = 1 + PUSH_GAIN * push + HOVER_GAIN * hover.amt;
      const tr = 1 + PUSH_GAIN * pushEnvelope(t - PUSH_START + 0.15);
      for (let left = dt; left > 1e-6; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        [spring.d, spring.vd] = stepSpring(td, spring.d, spring.vd, h);
        [spring.r, spring.vr] = stepSpring(tr, spring.r, spring.vr, h);
      }
    }
    const scroll = still ? 0 : Math.min(input.scroll, 600);
    rig.position.set(
      layout.base.x,
      layout.base.y + (1 - k) * -0.18 * layout.halfH + ((scroll * renderer.getPixelRatio()) / layout.pxPerUnit) * 0.35,
      (1 - k) * -26 + push * PUSH_GAIN * 0.9 * R,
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

    // membrane: planet disc and ring ellipse on the sheet's plane
    project(center, pPlanet);
    project(axisX, pA).sub(pPlanet);
    project(axisZ, pB).sub(pPlanet);
    const det = pA.x * pB.y - pA.y * pB.x || 1e-6;
    ringInv[0] = pB.y / det;
    ringInv[1] = -pA.y / det;
    ringInv[2] = -pB.x / det;
    ringInv[3] = pA.x / det;
    const zx = axisX.z - center.z;
    const zz = axisZ.z - center.z;
    const zl = Math.hypot(zx, zz) || 1;
    mu.uRingZ.value.set(zx / zl, zz / zl);
    const Rs = (s * CAM_Z) / (CAM_Z - center.z);
    mu.uPlanet.value.copy(pPlanet);
    mu.uRs.value = Rs;

    // the pointer over the planet pulls the top of the dome toward it (mouse and touch)
    const hx = input.x * layout.halfW;
    const hy = -input.y * layout.halfH;
    const over = Math.hypot(hx - pPlanet.x, hy - pPlanet.y) / Rs;
    const hoverTarget = !still && input.active ? 1 - Math.min(1, Math.max(0, (over - 0.8) / 0.35)) : 0;
    hover.amt += (hoverTarget - hover.amt) * (still ? 1 : Math.min(1, dt * 3));
    if (hoverTarget > 0) {
      hover.x += (hx - hover.x) * Math.min(1, dt * 4);
      hover.y += (hy - hover.y) * Math.min(1, dt * 4);
    }
    const pull = 0.28 * hover.amt;
    mu.uPeak.value.set(pPlanet.x + (hover.x - pPlanet.x) * pull, pPlanet.y + (hover.y - pPlanet.y) * pull);

    // intro: the sheet starts flat with the planet a blur far behind; the ring edge touches first, then the dome
    const introR = still ? 1 : easeInOut((t - 1.0) / 1.5);
    const introD = still ? 1 : easeInOut((t - 1.7) / 1.8);
    mu.uAr.value = introR * spring.r;
    mu.uAd.value = introD * spring.d;
    mu.uFar.value = still ? 0 : 1 - easeOutCubic((t - 0.2) / 2.4);
    mu.uTime.value = t;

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
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(front, camera);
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
  Promise.all([renderer.compileAsync(scene, camera, scene), renderer.compileAsync(front, camera, front)])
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
    pointer(x, y, active) {
      input.x = x;
      input.y = y;
      input.active = active;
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
    setTheme(theme) {
      dark.target = theme === "dark" ? 1 : 0;
      if (!handle) renderStill(); // not animating: redraw once in the new colors
    },
    dispose() {
      if (handle) cancelRaf(handle);
      handle = 0;
      for (const o of [planetGeo, planetMat, ringGeo, ringMat, sparkGeo, sparkMat, fogGeo, fogMat, membraneGeo, membraneMat, rt])
        o.dispose();
      renderer.dispose();
    },
  };
}
