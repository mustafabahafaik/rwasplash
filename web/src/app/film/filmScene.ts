// The landing scene (components/saturn/scene.ts) staged for the demo video. Same shaders, its own timeline:
// every value is a function of the film time only, so the recorder can ask for any frame in any order.
//   0-3 s   the sheet is calm, the planet a blur far behind it
//   3-7 s   four pushes, each harder than the last; the wrinkles grow
//   7-9 s   the hardest push, a burst of light on the ring's edge; the sheet thins over the planet, it never tears
//   9-12 s  fast zoom into the planet, ending in plain cream
// The landing itself does not import this file.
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
} from "@/components/saturn/shaders";

export const FILM_SECONDS = 12;

const RING_IN = 1.35; // in planet radii, as on the landing
const RING_OUT = 2.3;
const FOV = 32;
const CAM_Z = 12;
const TAN_HALF_FOV = Math.tan(((FOV / 2) * Math.PI) / 180);

export type FilmScene = {
  resize(width: number, height: number, dpr: number): void;
  draw(t: number): void;
  dispose(): void;
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** A shader edit that must match: a silent no-op would show up only in the finished video. */
const edit = (src: string, from: string, to: string) => {
  if (!src.includes(from)) throw new Error(`film: shader text not found: ${from}`);
  return src.replace(from, to);
};

// Two extra dials on the landing's sheet: how deep the wrinkles are, and how thin it gets over the planet.
const withWrinkles = (src: string) =>
  edit(
    edit(src, "uniform float uPx;", "uniform float uWrinkle;\nuniform float uPx;"),
    "h += (wd * winD * 0.012 * uAd + wr * winR * 0.009 * uAr);",
    // deeper wrinkles would show where the angle wraps from -pi to pi: let them fade out there
    `float seamD = smoothstep(0.02, 0.5, 3.14159 - abs(phi));
  float seamR = smoothstep(0.02, 0.5, 3.14159 - abs(th));
  h += (wd * winD * seamD * 0.012 * uAd + wr * winR * seamR * 0.009 * uAr) * uWrinkle;`,
  );
const filmMembraneVertex = withWrinkles(membraneVertex);
const filmMembraneFragment = edit(
  edit(
    edit(withWrinkles(membraneFragment), "uniform float uFar; ", "uniform float uClear;\nuniform float uFar; "),
    "vec4 behind = sampleScene(uv - bend, lod);",
    `float nearPlanet = 1.0 - smoothstep(0.9, 2.6, length(q - uPlanet) / uRs);
  float clear = uClear * nearPlanet;
  lod *= 1.0 - clear;
  vec4 behind = sampleScene(uv - bend, lod);`,
  ),
  "vec3 col = mix(sheet, iri, iriAmt);",
  "opacity *= 1.0 - 0.72 * clear;\n  vec3 col = mix(sheet, iri, iriAmt);",
);

// Last pass: the burst of light and the fade to cream, straight over the finished picture (premultiplied).
const lightVertex = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const lightFragment = /* glsl */ `
uniform vec2 uRes;
uniform vec2 uAt;      // where the light breaks out, px
uniform vec2 uAlong;   // direction of the ring's edge there
uniform float uBurst;  // 0..1
uniform float uWash;   // 0..1, how much of the picture is cream
uniform float uShade;  // a soft darkening before the burst, so the light has something to outshine
const vec3 PINK = vec3(0.945, 0.651, 0.839);
const vec3 BUTTER = vec3(0.988, 0.933, 0.659);
const vec3 CREAM = vec3(0.980, 0.969, 0.949);
void main() {
  vec2 d = (gl_FragCoord.xy - uAt) / uRes.y;
  float r = length(d);
  float along = dot(d, uAlong);
  float across = dot(d, vec2(-uAlong.y, uAlong.x));
  float core = exp(-r * r / (0.0011 + 0.016 * uBurst));
  float halo = exp(-r / (0.05 + 0.2 * uBurst));
  float streak = exp(-abs(across) / 0.0045) * exp(-abs(along) / (0.10 + 0.42 * uBurst));
  float flare = exp(-abs(d.y) / 0.003) * exp(-abs(d.x) / (0.12 + 0.55 * uBurst));
  float ray = pow(0.5 + 0.5 * cos(atan(d.y, d.x) * 8.0 + 0.6), 22.0) * exp(-r / (0.04 + 0.16 * uBurst));
  float light = clamp((core * 1.3 + halo * 0.75 + streak * 0.8 + flare * 0.6 + ray * 0.4) * uBurst, 0.0, 1.0);
  vec3 tint = mix(mix(PINK, vec3(1.0), 0.25), mix(BUTTER, vec3(1.0), 0.45), smoothstep(0.1, 0.55, halo + core));
  tint = mix(tint, vec3(1.0), smoothstep(0.3, 0.8, core + halo * 0.4 + streak * 0.7 + flare * 0.5));
  vec4 px = vec4(tint * light, light);
  vec2 uv = gl_FragCoord.xy / uRes - 0.5;
  float dusk = uShade * (0.10 + 0.5 * dot(uv, uv));
  px += vec4(vec3(0.36, 0.28, 0.44) * dusk, dusk) * (1.0 - px.a);
  px = mix(px, vec4(CREAM, 1.0), uWash);
  gl_FragColor = px;
}
`;

// ---------------------------------------------------------------- the timeline

/** Peaks of the four pushes and how far each one lifts the sheet. */
const PUSHES: ReadonlyArray<readonly [number, number]> = [
  [3.55, 0.42],
  [4.55, 0.66],
  [5.55, 0.92],
  [6.5, 1.2],
];
const BURST_AT = 7.55;

/** One push: 0.45 s in, then back with a few soft overshoots, like the landing's spring. */
const pushShape = (dt: number) => {
  if (dt < -0.5) return 0;
  if (dt < 0) return smooth(-0.5, 0, dt);
  return Math.exp(-dt * 2.6) * (0.72 + 0.28 * Math.cos(dt * 9));
};

const timeline = (t: number) => {
  let push = 0;
  for (const [at, gain] of PUSHES) push = Math.max(push, gain * pushShape(t - at));
  // between two pushes the sheet never falls back to calm: the planet keeps gaining
  const creep = 0.42 * smooth(3, 7, t);
  const last = smooth(6.95, BURST_AT, t);
  const peak = 1.46 + 0.05 * Math.sin((t - BURST_AT) * 8) * Math.exp(-Math.max(0, t - BURST_AT) * 2.2);
  const dome = lerp(0.1 * smooth(1.2, 3, t) + Math.max(creep, push), peak, last);
  const burst = t < BURST_AT ? smooth(7.1, BURST_AT, t) : Math.max(0.1, Math.exp(-(t - BURST_AT) * 1.7));
  const zoomK = clamp01((t - 9) / 2.9);
  return {
    dome,
    ring: lerp(Math.max(0, dome - 0.06) * 0.95, 1.5, last),
    wrinkle: 1 + 1.6 * smooth(3, 6.6, t) + 0.6 * last,
    shake: 0.5 * smooth(4.2, 6.8, t) * (1 - smooth(8, 9, t)) + 0.5 * last * (1 - smooth(7.7, 8.4, t)),
    far: 0.97 - 0.2 * smooth(0, 3, t) - 0.77 * smooth(3.05, 6.2, t),
    depth: -9 * (1 - smooth(0.4, 6.4, t)) + 1.1 * last,
    open: smooth(2.8, 6.5, t),
    clear: smooth(6.9, 7.7, t),
    burst: burst * (1 - smooth(9, 10, t)),
    shade: smooth(6.4, 7.4, t) * (1 - smooth(8.2, 10, t)),
    zoom: 1 + 0.06 * smooth(3, 8.8, t) + 0.12 * last + 5.4 * zoomK ** 3,
    wash: smooth(10.75, 11.8, t),
  };
};

// ---------------------------------------------------------------- the scene

export async function createFilmScene(canvas: HTMLCanvasElement): Promise<FilmScene> {
  ColorManagement.enabled = false;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;

  const defines = { OCTAVES: 6, OCTAVES3: 5 };
  const uDark = { value: 0 }; // the video is in the light theme
  const back = new Scene();
  const front = new Scene();
  const top = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAM_Z);

  const rig = new Group();
  const tilt = new Group();
  tilt.rotation.set(0.36, 0.26, (22 * Math.PI) / 180, "ZYX");
  rig.add(tilt);
  back.add(rig);

  const shared = {
    uLight: { value: new Vector3(0.9, 0.8, 0.6).normalize() },
    uCenter: { value: new Vector3() },
    uRingNormal: { value: new Vector3(0, 1, 0) },
    uScale: { value: 1 },
    uRingIn: { value: RING_IN },
    uRingOut: { value: RING_OUT },
    uFade: { value: 1 },
  };
  const planetMat = new ShaderMaterial({
    defines,
    uniforms: { ...shared, uTime: { value: 0 }, uDark },
    vertexShader: planetVertex,
    fragmentShader: planetFragment,
  });
  const planet = new Mesh(new SphereGeometry(1, 192, 128), planetMat);
  tilt.add(planet);

  const ringMat = new ShaderMaterial({
    uniforms: { ...shared, uFlareAngle: { value: 0 }, uFlareAmt: { value: 0 }, uDark },
    vertexShader: ringVertex,
    fragmentShader: ringFragment,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const ring = new Mesh(new RingGeometry(RING_IN, RING_OUT, 384, 1), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 1;
  tilt.add(ring);

  const blend = { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

  const count = 520;
  const seeds = new Float32Array(count * 4);
  let seed = 7; // a fixed sequence: the same sparks on every run
  for (let i = 0; i < seeds.length; i++) {
    seed = (seed * 16807) % 2147483647;
    seeds[i] = seed / 2147483647;
  }
  const sparkGeo = new BufferGeometry();
  sparkGeo.setAttribute("aSeed", new BufferAttribute(seeds, 4));
  sparkGeo.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  const sparkMat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBox: { value: new Vector2(1, 1) },
      uOrigin: { value: new Vector3() },
      uPixel: { value: 100 },
      uFade: { value: 1 },
      uDark,
    },
    vertexShader: sparkVertex,
    fragmentShader: sparkFragment,
    transparent: true,
    depthWrite: false,
    ...blend,
  });
  const sparks = new Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 20;
  back.add(sparks);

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
    ...blend,
  });
  const fog = new Mesh(new PlaneGeometry(2, 2), fogMat);
  fog.frustumCulled = false;
  fog.renderOrder = 10;
  back.add(fog);

  const rt = new WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    samples: 4,
  });
  const ringInv = new Float32Array(4);
  const mu = {
    uScene: { value: rt.texture },
    uRes: { value: new Vector2(1, 1) },
    uSceneTexel: { value: new Vector2(1, 1) },
    uMaxLod: { value: 5 },
    uFar: { value: 1 },
    uClear: { value: 0 },
    uWrinkle: { value: 1 },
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
    uCalm: { value: new Vector4(0, 0, -2, -1) }, // no copy on this page: nothing to keep flat
  };
  const membrane = new Mesh(
    new PlaneGeometry(2, 2, 384, 216),
    new ShaderMaterial({
      defines,
      uniforms: mu,
      vertexShader: filmMembraneVertex,
      fragmentShader: filmMembraneFragment,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    }),
  );
  membrane.frustumCulled = false;
  front.add(membrane);

  const lu = {
    uRes: { value: new Vector2(1, 1) },
    uAt: { value: new Vector2() },
    uAlong: { value: new Vector2(1, 0) },
    uBurst: { value: 0 },
    uWash: { value: 0 },
    uShade: { value: 0 },
  };
  const light = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: lu,
      vertexShader: lightVertex,
      fragmentShader: lightFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      ...blend,
    }),
  );
  light.frustumCulled = false;
  top.add(light);

  await Promise.all([back, front, top].map((s) => renderer.compileAsync(s, camera, s)));

  const res = new Vector2();
  const half = { h: CAM_Z * TAN_HALF_FOV, w: 1 };
  let radius = 1;
  const resize = (w: number, h: number, dpr: number) => {
    renderer.setPixelRatio(Math.min(dpr, 2));
    renderer.setSize(Math.max(1, w), Math.max(1, h), false);
    renderer.getDrawingBufferSize(res);
    camera.aspect = res.x / res.y;
    half.w = half.h * camera.aspect;
    // planet and ring fill about 62% of the width, or of the height on narrow screens
    radius = Math.min((half.w * 0.62) / RING_OUT, half.h * 0.56);
    rt.setSize(res.x, res.y); // full resolution: the zoom looks at it closely
    mu.uRes.value.copy(res);
    fogMat.uniforms.uRes.value.copy(res);
    lu.uRes.value.copy(res);
    mu.uSceneTexel.value.set(1 / res.x, 1 / res.y);
    mu.uMaxLod.value = Math.min(6, Math.max(3, Math.log2(res.y / 34)));
    mu.uHalf.value.set(half.w, half.h);
    membrane.scale.set(half.w * 1.04, half.h * 1.04, 1);
    sparkMat.uniforms.uBox.value.set(half.w * 1.05, half.h * 1.05);
  };

  const center = new Vector3();
  const axisX = new Vector3();
  const axisZ = new Vector3();
  const v = new Vector3();
  const q = new Quaternion();
  const onSheet = (p: Vector3, out: Vector2) => out.set(p.x, p.y).multiplyScalar(CAM_Z / (CAM_Z - p.z));
  const toPx = (p: Vector3, out: Vector2) => {
    v.copy(p).project(camera);
    return out.set(((v.x + 1) / 2) * res.x, ((v.y + 1) / 2) * res.y);
  };
  const pC = new Vector2();
  const pA = new Vector2();
  const pB = new Vector2();
  const px = new Vector2();

  const draw = (time: number) => {
    const t = Math.min(FILM_SECONDS, Math.max(0, time));
    const k = timeline(t);
    const tShader = 20 + t; // the landing's shaders are past their own intro by then

    camera.zoom = k.zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // a small tremor while the planet strains against the sheet
    const sh = k.shake * 0.022 * radius;
    rig.position.set(Math.sin(t * 37) * sh, Math.sin(t * 43 + 1) * sh, k.depth);
    rig.rotation.set(0.03 * Math.sin(t * 0.5), 0.05 * Math.sin(t * 0.37), 0);
    tilt.scale.setScalar(radius);
    planet.rotation.y = 0.4 + t * 0.06;
    back.updateMatrixWorld();

    tilt.getWorldPosition(center);
    tilt.getWorldQuaternion(q);
    shared.uCenter.value.copy(center);
    shared.uRingNormal.value.set(0, 1, 0).applyQuaternion(q);
    shared.uScale.value = radius;
    axisX.set(1, 0, 0).applyQuaternion(q).multiplyScalar(RING_OUT * radius).add(center);
    axisZ.set(0, 0, 1).applyQuaternion(q).multiplyScalar(RING_OUT * radius).add(center);

    // haze and halo, in pixels
    const fu = fogMat.uniforms;
    toPx(center, pC);
    fu.uCenter.value.copy(pC);
    fu.uRingA.value.copy(toPx(axisX, px)).sub(pC);
    fu.uRingB.value.copy(toPx(axisZ, px)).sub(pC);
    fu.uRadius.value = ((radius * k.zoom) / ((CAM_Z - center.z) * TAN_HALF_FOV)) * (res.y / 2);
    fu.uTime.value = tShader;
    fu.uOpen.value = k.open;
    fu.uRingOpen.value = k.open;
    fu.uFlareAmt.value = k.burst;

    // planet disc and ring ellipse on the sheet
    onSheet(center, pC);
    onSheet(axisX, pA).sub(pC);
    onSheet(axisZ, pB).sub(pC);
    const det = pA.x * pB.y - pA.y * pB.x || 1e-6;
    ringInv[0] = pB.y / det;
    ringInv[1] = -pA.y / det;
    ringInv[2] = -pB.x / det;
    ringInv[3] = pA.x / det;
    const zx = axisX.z - center.z;
    const zz = axisZ.z - center.z;
    const zl = Math.hypot(zx, zz) || 1;
    mu.uRingZ.value.set(zx / zl, zz / zl);
    mu.uPlanet.value.copy(pC);
    mu.uPeak.value.copy(pC);
    mu.uRs.value = (radius * CAM_Z) / (CAM_Z - center.z);
    mu.uAd.value = k.dome;
    mu.uAr.value = k.ring;
    mu.uWrinkle.value = k.wrinkle;
    mu.uFar.value = k.far;
    mu.uClear.value = k.clear;
    mu.uPx.value = (2 * half.h) / res.y / k.zoom;
    mu.uTime.value = tShader;

    // the burst breaks out on the near edge of the ring, to the right
    const angle = -0.62;
    ringMat.uniforms.uFlareAngle.value = angle;
    ringMat.uniforms.uFlareAmt.value = k.burst * 1.4;
    const edge = (a: number, out: Vector2) => {
      v.set(Math.cos(a), 0, -Math.sin(a)).applyQuaternion(q).multiplyScalar(RING_OUT * 0.985 * radius).add(center);
      return toPx(axisX.copy(v), out);
    };
    edge(angle, lu.uAt.value);
    edge(angle + 0.05, lu.uAlong.value).sub(lu.uAt.value).normalize();
    lu.uBurst.value = k.burst;
    lu.uWash.value = k.wash;
    lu.uShade.value = k.shade;

    planetMat.uniforms.uTime.value = tShader;
    sparkMat.uniforms.uTime.value = tShader;
    sparkMat.uniforms.uPixel.value = (res.y / (2 * half.h)) * k.zoom;

    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(back, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(front, camera);
    renderer.render(top, camera);
  };

  return { resize, draw, dispose: () => renderer.dispose() };
}
