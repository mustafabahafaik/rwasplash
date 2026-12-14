// GLSL for the landing Saturn. Colors are sRGB values written straight to the canvas
// (color management is off for this scene), so they match the CSS tokens.

export const NOISE_2D = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < OCTAVES; i++) {
    v += a * vnoise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}
`;

const NOISE_3D = /* glsl */ `
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x);
  float b = mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x);
  float c = mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x);
  float d = mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}
float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < OCTAVES3; i++) {
    v += a * vnoise3(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return v;
}
`;

/** Radial density of the ring at x in [0,1] (inner edge to outer edge): fine lines, a Cassini-like gap. */
const RING_DENSITY = /* glsl */ `
float ringNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  float a = fract(sin(i * 127.1) * 43758.5453);
  float b = fract(sin((i + 1.0) * 127.1) * 43758.5453);
  return mix(a, b, f * f * (3.0 - 2.0 * f));
}
float ringDensity(float x) {
  if (x < 0.0 || x > 1.0) return 0.0;
  float lines = 0.55 * ringNoise(x * 90.0) + 0.3 * ringNoise(x * 260.0) + 0.15 * ringNoise(x * 23.0);
  float d = 0.25 + 0.85 * lines;
  d *= mix(0.35, 1.0, smoothstep(0.0, 0.22, x));                        // faint inner (C-like) ring
  d *= 1.0 - 0.92 * smoothstep(0.55, 0.57, x) * (1.0 - smoothstep(0.62, 0.64, x)); // Cassini-like gap
  d *= 1.0 - 0.75 * smoothstep(0.875, 0.88, x) * (1.0 - smoothstep(0.892, 0.897, x)); // thin outer gap
  d *= smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.975, 1.0, x));
  return clamp(d, 0.0, 1.0);
}
`;

const COLORS = /* glsl */ `
const vec3 INK = vec3(0.055, 0.043, 0.078);
const vec3 PINK = vec3(0.945, 0.651, 0.839);
const vec3 BUTTER = vec3(0.988, 0.933, 0.659);
const vec3 LAVENDER = vec3(0.725, 0.706, 0.902);
const vec3 HAZE = vec3(0.961, 0.604, 0.478);
const vec3 CREAM_PINK = vec3(0.969, 0.812, 0.859);
const vec3 PALE_LAV = vec3(0.835, 0.815, 0.945);
`;

// ---------------------------------------------------------------- planet

export const planetVertex = /* glsl */ `
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const planetFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uLight;      // world, normalized
uniform vec3 uCenter;     // planet center, world
uniform vec3 uRingNormal; // world
uniform float uScale;     // planet radius in world units
uniform float uRingIn;
uniform float uRingOut;
uniform float uFade;      // 0..1, intro brightness
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vWorld;
${COLORS}
${NOISE_3D}
${RING_DENSITY}
void main() {
  vec3 n = normalize(vObj);
  float lat = n.y;
  float warp = fbm3(n * 2.6 + vec3(uTime * 0.012, 0.0, 0.0));
  float b = lat * 6.5 + (warp - 0.5) * 1.1 + 0.16 * sin(lat * 37.0 + warp * 4.0);
  float band = 0.5 + 0.5 * sin(b * 3.14159);
  float band2 = 0.5 + 0.5 * sin(b * 1.73 + 1.3);
  vec3 col = mix(BUTTER, CREAM_PINK, band);
  col = mix(col, PALE_LAV, smoothstep(0.55, 0.98, band2) * 0.65);
  col = mix(col, PINK, smoothstep(0.82, 1.0, band) * 0.35);
  col *= mix(1.0, 0.78, smoothstep(0.55, 1.0, abs(lat)));   // darker poles

  vec3 N = normalize(vNormalW);
  float ndl = dot(N, uLight);
  float diff = clamp((ndl + 0.12) / 1.12, 0.0, 1.0);
  diff = pow(diff, 1.25);

  // shadow of the ring on the planet: march toward the light to the ring plane
  float ringShadow = 0.0;
  float den = dot(uLight, uRingNormal);
  if (abs(den) > 1e-3) {
    float t = dot(uCenter - vWorld, uRingNormal) / den;
    if (t > 0.0) {
      float r = length(vWorld + uLight * t - uCenter) / uScale;
      ringShadow = ringDensity((r - uRingIn) / (uRingOut - uRingIn));
    }
  }

  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  float darkSide = 1.0 - smoothstep(-0.35, 0.25, ndl);
  vec3 rim = PINK * fres * darkSide * 0.9;          // thin pink rim on the night side only

  float lightAmt = diff * (1.0 - 0.72 * ringShadow);
  vec3 ambient = vec3(0.075, 0.045, 0.11);           // violet night side instead of olive mid-tones
  vec3 lit = col * (0.03 + 1.05 * lightAmt) + ambient * (1.0 - lightAmt) + rim;
  lit += BUTTER * pow(max(ndl, 0.0), 14.0) * 0.06;  // soft sheen
  gl_FragColor = vec4(mix(INK, lit, uFade), 1.0);
}
`;

// ---------------------------------------------------------------- ring

export const ringVertex = /* glsl */ `
varying vec2 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const ringFragment = /* glsl */ `
uniform vec3 uLight;
uniform vec3 uCenter;
uniform vec3 uRingNormal;
uniform float uScale;
uniform float uRingIn;
uniform float uRingOut;
uniform float uFlareAngle;
uniform float uFlareAmt;
uniform float uFade;
varying vec2 vLocal;
varying vec3 vWorld;
${COLORS}
${RING_DENSITY}
void main() {
  float r = length(vLocal);
  float x = (r - uRingIn) / (uRingOut - uRingIn);
  float dens = ringDensity(x);

  // planet shadow on the ring: does the ray toward the light hit the sphere?
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, uLight);
  float c = dot(oc, oc) - uScale * uScale;
  float h = b * b - c;
  float shadow = (b < 0.0) ? smoothstep(0.0, 0.08 * uScale * uScale, h) : 0.0;

  vec3 col = mix(BUTTER, PINK, smoothstep(0.1, 1.0, x) * 0.75);
  float light = 0.5 + 0.6 * abs(dot(uRingNormal, uLight));
  col *= light * (1.0 - 0.88 * shadow);

  // flare sweeping along the bright outer edge
  float ang = atan(vLocal.y, vLocal.x);
  float dAng = abs(mod(ang - uFlareAngle + 3.14159265, 6.2831853) - 3.14159265);
  float flare = exp(-dAng * dAng * 14.0) * smoothstep(0.55, 0.98, x) * uFlareAmt;
  col += vec3(1.0, 0.97, 0.88) * flare * 1.6;

  float a = clamp(dens * 0.9 + flare * 0.6 * step(0.0, x) * step(x, 1.0), 0.0, 1.0) * uFade;
  gl_FragColor = vec4(col, a);
}
`;

// ---------------------------------------------------------------- haze curtain (full screen, in front)

export const fogVertex = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const fogFragment = /* glsl */ `
uniform vec2 uRes;        // drawing buffer, px
uniform float uTime;
uniform vec2 uCenter;     // planet center, px (GL, origin bottom-left)
uniform float uRadius;    // planet radius, px
uniform vec2 uRingA;      // ring outer ellipse, conjugate semi-axes, px
uniform vec2 uRingB;
uniform float uRingInner; // inner / outer radius
uniform float uOpen;      // 0 closed .. 1 parted around the planet
uniform float uRingOpen;  // leads uOpen: the ring edge comes out first
uniform float uFlareAmt;
uniform float uWide;      // 1 on wide screens: the haze fills the right half
${COLORS}
${NOISE_2D}
void main() {
  float s = min(uRes.x, uRes.y);
  vec2 p = gl_FragCoord.xy / s;
  vec2 c = uCenter / s;
  float R = max(uRadius / s, 1e-3);
  vec2 dv = p - c;
  float dist = length(dv);
  float d = dist / R;                  // 1.0 at the limb
  vec2 dir = dv / max(dist, 1e-4);

  // the planet pushes the haze outward: sample the noise field closer to the center
  float push = uOpen * R * 0.85 * exp(-max(d - 1.0, 0.0) * 1.1);
  vec2 q = p - dir * push;

  float t = uTime * 0.035;
  vec2 w = vec2(fbm(q * 1.9 + vec2(t, -t * 0.6)), fbm(q * 1.9 + vec2(-t * 0.7, t) + 5.2));
  float n = fbm(q * 2.3 + w * 1.7 + vec2(0.0, -t * 1.6));
  float n2 = fbm(q * 4.6 - w * 1.2 + vec2(t * 2.2, 0.3));

  float dens = smoothstep(0.3, 0.78, n) * 0.85 + n2 * 0.22;

  // where the haze lives: around the planet and low on the screen
  float near = exp(-max(d - 1.0, 0.0) * 0.38);
  float floorMist = smoothstep(0.55, 0.0, gl_FragCoord.y / uRes.y);
  vec2 uv = gl_FragCoord.xy / uRes;
  float strength = 0.22 + 0.62 * near + 0.3 * floorMist + uWide * 0.32 * smoothstep(0.3, 0.68, uv.x);
  // piled up where it is pushed: a thick rim just outside the limb
  strength *= 1.0 + 0.45 * exp(-pow((d - 1.3) * 2.2, 2.0)) * uOpen;
  strength = mix(1.15, strength, uOpen);

  // clearing: the planet disc and the ring band
  float hole = 1.0 - smoothstep(0.9, 1.1, d);
  vec2 ab = vec2(dot(uRingA, uRingA), dot(uRingB, uRingB));
  float det = uRingA.x * uRingB.y - uRingA.y * uRingB.x;
  vec2 dpx = gl_FragCoord.xy - uCenter;
  float e = 2.0;
  if (abs(det) > 1e-3) {
    vec2 st = vec2(dpx.x * uRingB.y - dpx.y * uRingB.x, uRingA.x * dpx.y - uRingA.y * dpx.x) / det;
    e = length(st);
  }
  float band = smoothstep(uRingInner - 0.06, uRingInner + 0.02, e) * (1.0 - smoothstep(0.95, 1.05, e));
  float clear = max(hole * uOpen, band * uRingOpen * 0.5);

  float alpha = clamp(dens * strength * (1.0 - 0.94 * clear), 0.0, 1.0) * 0.72;
  // at the start of the intro a thick bank hides the far planet, thinning as the ring breaks through
  alpha = max(alpha, (1.0 - uRingOpen) * (0.55 + 0.35 * dens) * smoothstep(3.2, 0.4, d));
  // fade softly into ink toward the screen edges
  float edge = smoothstep(0.0, 0.16, uv.y) * smoothstep(1.0, 0.84, uv.y) * smoothstep(1.0, 0.88, uv.x);
  alpha *= mix(0.3, 1.0, edge);

  float warmth = clamp(near * 0.9 + (w.x - 0.5) * 0.7 + floorMist * 0.3, 0.0, 1.0);
  vec3 warm = mix(HAZE, PINK, smoothstep(0.3, 0.75, n2));
  vec3 col = mix(LAVENDER, warm, warmth);
  col *= 0.42 + 0.5 * exp(-max(d - 1.0, 0.0) * 0.9) * mix(0.4, 1.0, uOpen);

  vec3 outc = col * alpha;

  // bright halo where the planet tears through
  float halo = exp(-pow((d - 1.13) * 4.0, 2.0)) * (0.45 + 0.9 * smoothstep(0.3, 0.75, n2)) * uOpen;
  vec3 haloCol = mix(PINK, BUTTER, clamp(0.5 + dir.y * 0.6 + dir.x * 0.2, 0.0, 1.0));
  outc += haloCol * halo * (0.2 + 0.3 * uFlareAmt);
  alpha = clamp(alpha + halo * 0.12, 0.0, 1.0);

  // faint beam from below toward the planet
  vec2 base = vec2(c.x - R * 0.7, -0.05);
  float along = (p.y - base.y) / max(c.y - base.y, 1e-3);
  float lx = mix(base.x, c.x, clamp(along, 0.0, 1.0));
  float wdt = mix(R * 0.22, R * 1.05, clamp(along, 0.0, 1.0));
  float beam = exp(-pow((p.x - lx) / wdt, 2.0) * 1.6) * smoothstep(0.0, 0.35, along) * (1.0 - smoothstep(0.72, 1.0, along));
  outc += mix(BUTTER, PINK, 0.45) * beam * (0.35 + 0.9 * n) * 0.11 * uOpen;

  gl_FragColor = vec4(min(outc, vec3(1.0)), alpha);
}
`;

// ---------------------------------------------------------------- sparks

export const sparkVertex = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec2 uBox;        // half width / height of the field, world
uniform vec3 uOrigin;     // field center, world
uniform float uPixel;     // drawing-buffer px per world unit at z = 0
uniform float uFade;
varying float vAlpha;
varying float vTint;
void main() {
  float speed = 0.05 + 0.12 * aSeed.z;
  float h = uBox.y * 2.0;
  float y = mod(aSeed.y * h + uTime * speed, h) - uBox.y;
  float x = (aSeed.x - 0.5) * 2.0 * uBox.x + sin(uTime * 0.25 + aSeed.w * 6.2831) * 0.12;
  float z = (aSeed.w - 0.5) * 4.0;
  vec4 mv = modelViewMatrix * vec4(uOrigin + vec3(x, y, z), 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.55 + 0.45 * sin(uTime * (0.8 + aSeed.z * 2.0) + aSeed.x * 40.0);
  float edge = smoothstep(uBox.y, uBox.y * 0.7, abs(y));
  vAlpha = tw * edge * uFade * (0.25 + 0.75 * aSeed.z);
  vTint = aSeed.w;
  gl_PointSize = (1.2 + 2.2 * aSeed.z * aSeed.z) * uPixel * 0.012 * (12.0 / -mv.z);
}
`;

export const sparkFragment = /* glsl */ `
varying float vAlpha;
varying float vTint;
${COLORS}
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(c));
  a *= a;
  vec3 col = mix(BUTTER, PINK, vTint);
  gl_FragColor = vec4(col * a * vAlpha * 0.85, 1.0);
}
`;
