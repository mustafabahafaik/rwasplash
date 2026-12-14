// GLSL for the landing Saturn. Colors are sRGB values written straight to the canvas
// (color management is off for this scene), so they match the CSS tokens.
// Two passes: planet, ring, haze and sparks go to a half-resolution render target (the world behind
// the membrane); the membrane is a full-screen sheet in front that shows that target refracted and
// blurred. Everything is premultiplied alpha over the page background. uDark: 0 light theme, 1 dark.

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
const vec3 PEARL_BG = vec3(0.980, 0.969, 0.949);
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
uniform float uDark;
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
  // violet night side instead of olive mid-tones; lighter on the light theme
  vec3 ambient = mix(vec3(0.52, 0.45, 0.55), vec3(0.075, 0.045, 0.11), uDark);
  vec3 lit = col * (0.03 + 1.05 * lightAmt) + ambient * (1.0 - lightAmt) + rim;
  lit += BUTTER * pow(max(ndl, 0.0), 14.0) * 0.06;  // soft sheen
  gl_FragColor = vec4(mix(mix(PEARL_BG, INK, uDark), lit, uFade), 1.0);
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
uniform float uDark;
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
  col *= light * (1.0 - mix(0.45, 0.88, uDark) * shadow);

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
uniform float uDark;      // dark theme: smoky haze and beam; light theme: only a pink-butter halo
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
  // (even, not clumpy: behind the membrane's blur a bright clump reads as a stray blob)
  float halo = exp(-pow((d - 1.13) * 4.0, 2.0)) * (0.55 + 0.25 * smoothstep(0.3, 0.75, n2)) * uOpen;
  vec3 haloCol = mix(PINK, BUTTER, clamp(0.5 + dir.y * 0.6 + dir.x * 0.2, 0.0, 1.0));
  outc += haloCol * halo * (0.1 + 0.3 * uFlareAmt);
  alpha = clamp(alpha + halo * 0.08, 0.0, 1.0);

  // light theme: no curtain, only a soft pink-butter halo around the planet
  float glow = exp(-pow(max(d - 0.96, 0.0) * 1.5, 1.25)) * smoothstep(0.9, 1.03, d) * (0.6 + 0.4 * dens);
  vec3 glowCol = mix(PINK, BUTTER, clamp(0.45 + dir.y * 0.5 + dir.x * 0.15, 0.0, 1.0));
  float glowA = glow * 0.42 * smoothstep(0.0, 1.0, uOpen + uRingOpen * 0.4);
  vec4 lightOut = vec4(glowCol * glowA, glowA);

  // faint beam from below toward the planet (dark theme only)
  vec2 base = vec2(c.x - R * 0.7, -0.05);
  float along = (p.y - base.y) / max(c.y - base.y, 1e-3);
  float lx = mix(base.x, c.x, clamp(along, 0.0, 1.0));
  float wdt = mix(R * 0.22, R * 1.05, clamp(along, 0.0, 1.0));
  float beam = exp(-pow((p.x - lx) / wdt, 2.0) * 1.6) * smoothstep(0.0, 0.35, along) * (1.0 - smoothstep(0.72, 1.0, along));
  outc += mix(BUTTER, PINK, 0.45) * beam * (0.35 + 0.9 * n) * 0.11 * uOpen;

  gl_FragColor = mix(lightOut, vec4(min(outc, vec3(1.0)), alpha), uDark);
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
uniform float uDark;
varying float vAlpha;
varying float vTint;
${COLORS}
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(c));
  a *= a;
  vec3 dark = mix(BUTTER, PINK, vTint) * a * vAlpha * 0.85;          // added light, alpha untouched
  float la = a * vAlpha * 0.3;
  vec3 light = mix(vec3(0.79, 0.63, 0.15), vec3(0.85, 0.33, 0.62), vTint) * la; // gold / pink dots
  gl_FragColor = mix(vec4(light, la), vec4(dark, 0.0), uDark);
}
`;

// ---------------------------------------------------------------- membrane (full screen, in front)

// Height field of the sheet in plane coordinates (world x/y at z = 0), shared by both stages.
// Returns (height, contact, ridge, height without wrinkles); contact is 1 where the sheet lies on the
// planet or the ring.
const MEMBRANE_FIELD = /* glsl */ `
#define PER_PIXEL (OCTAVES > 3)
uniform vec2 uPlanet;     // planet center on the plane
uniform vec2 uPeak;       // top of the dome (follows the pointer a little)
uniform float uRs;        // planet radius on the plane
uniform mat2 uRingInv;    // plane -> ring ellipse space (outer edge at r = 1)
uniform vec2 uRingZ;      // depth direction of the ring in ellipse space: +1 nearest the camera
uniform float uRingIn;    // inner / outer radius
uniform float uAd;        // dome push (intro x spring)
uniform float uAr;        // ring push
uniform float uTime;
uniform vec2 uHalf;       // half size of the view on the plane
uniform vec4 uCalm;       // (axis x, axis y, from, to): the sheet is flat over the copy
uniform float uPx;        // plane units per drawing-buffer px
${NOISE_2D}
float smax(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(b, a, h) + k * h * (1.0 - h);
}
vec4 membraneField(vec2 q) {
  float R = uRs;
  // dome: the planet's nearest point, a gaussian cap with a smoothstep skirt (surface tension)
  vec2 dv = q - uPeak;
  float d = length(dv) / R;
  float dome = 0.55 * exp(-d * d * 0.95) + 0.45 * pow(1.0 - smoothstep(0.0, 2.5, d), 2.0);
  float domeCore = 1.0 - smoothstep(0.4, 0.92, d);   // clear over the planet face, blurred past its limb

  // ring: a sharp ridge along the outer edge, strongest on the side nearest the camera
  vec2 e = uRingInv * (q - uPlanet);
  float r = length(e);
  vec2 en = e / max(r, 1e-4);
  vec2 gr = (en * uRingInv);               // gradient of r, plane units
  float sd = (r - 0.985) / max(length(gr), 1e-4) / R;   // signed distance to the edge, planet radii
  float front = pow(smoothstep(0.05, 0.95, dot(uRingZ, en)), 1.3);   // the back half never touches the sheet
#if PER_PIXEL
  float core = exp(-sd * sd / 0.0021);     // about 0.045 R wide
#else
  float core = exp(-sd * sd / 0.0035);     // a little wider: small screens, 2 x 2 px slopes
#endif
  float shoulder = exp(-sd * sd / 0.09);
  float band = smoothstep(uRingIn - 0.02, uRingIn + 0.08, r) * (1.0 - smoothstep(0.95, 1.0, r));
  float ring = front * (0.75 * core + 0.32 * shoulder + 0.2 * band);

  float hd = dome * 0.8 * uAd;
  float hr = ring * 0.34 * uAr;
  float h = smax(hd, hr, 0.06);

  // the sheet sags a little between the ridge and the dome: tension lines
  float between = smoothstep(0.55, 1.15, d) * (1.0 - smoothstep(1.3, 2.3, d));
  h -= 0.045 * between * shoulder * front * (1.0 - core) * min(uAd, uAr);

  float hs = h;
  // stretch wrinkles: fine, directional, only where the sheet is pulled
  float phi = atan(dv.y, dv.x);
  float wd = vnoise(vec2(phi * 6.0 + 3.1, d * 0.7 - uTime * 0.03)) - 0.5;
#if OCTAVES > 3
  wd += 0.35 * (vnoise(vec2(phi * 13.0 - 1.7, d * 1.4 + uTime * 0.02)) - 0.5);
#endif
  float winD = smoothstep(0.78, 1.05, d) * (1.0 - smoothstep(1.2, 1.95, d));
  float th = atan(e.y, e.x);
  float wr = vnoise(vec2(th * 24.0, sd * 1.4 + 7.0)) - 0.5;
  float winR = front * shoulder * (1.0 - core) * smoothstep(0.02, 0.09, abs(sd));
  h += (wd * winD * 0.012 * uAd + wr * winR * 0.009 * uAr);

  // flat and calm over the copy
  vec2 uv = 0.5 + 0.5 * q / uHalf;
  float calm = smoothstep(uCalm.z, uCalm.w, dot(uCalm.xy, uv));
  h *= calm;
  hs *= calm;

  float contact = max(domeCore * clamp(uAd, 0.0, 1.0), core * front * clamp(uAr, 0.0, 1.0)) * calm;
  // where the sheet bends hardest: the ring edge and the line where it leaves the planet
  float lines = max(core * front * clamp(uAr, 0.0, 1.0), exp(-pow((d - 1.0) / 0.07, 2.0)) * 0.7 * clamp(uAd, 0.0, 1.0));
  return vec4(h * R, contact, lines * calm, hs * R);
}
`;

// Normals: desktop takes finite differences of the field per pixel (three evaluations); phones
// (fewer octaves) evaluate it once per pixel and take the slope from screen-space derivatives.

export const membraneVertex = /* glsl */ `
${MEMBRANE_FIELD}
varying vec2 vQ;
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 q = w.xy;
  float h = membraneField(q).x;
  // displace toward the camera along the view ray: the sheet bulges forward without sliding on screen
  vec3 ray = cameraPosition - w.xyz;
  w.xyz += ray / max(ray.z, 1e-3) * h;
  vQ = q;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const membraneFragment = /* glsl */ `
uniform sampler2D uScene;   // the world behind the sheet, premultiplied, with mipmaps
uniform vec2 uRes;          // drawing buffer, px
uniform vec2 uSceneTexel;   // 1 / render target size
uniform float uMaxLod;
uniform float uFar;         // intro: the planet is far behind, everything is blurred
uniform float uDark;
uniform vec3 uLight;
${COLORS}
${MEMBRANE_FIELD}
varying vec2 vQ;
varying vec3 vWorld;

vec4 sampleScene(vec2 uv, float lod) {
  // mip level plus a small rotated tap pattern: cheap, and no blocky mip edges
  float rad = exp2(lod) * 0.75;
  vec2 t = uSceneTexel * rad;
  vec4 c = textureLod(uScene, uv, lod) * 0.36;
  c += textureLod(uScene, uv + vec2( 0.80,  0.35) * t, lod) * 0.16;
  c += textureLod(uScene, uv + vec2(-0.35,  0.80) * t, lod) * 0.16;
  c += textureLod(uScene, uv + vec2(-0.80, -0.35) * t, lod) * 0.16;
  c += textureLod(uScene, uv + vec2( 0.35, -0.80) * t, lod) * 0.16;
  return c;
}

void main() {
  vec2 q = vQ;
#if PER_PIXEL
  float eps = uPx * 1.5;
  vec4 f = membraneField(q);
  vec2 grad = vec2(0.0);   // with the wrinkles: shading, refraction
  vec2 gradS = vec2(0.0);  // without: highlights and the milky outline
  // the slope is practically zero past about 3 planet radii: skip the two extra evaluations there
  if (length(q - uPlanet) < 3.25 * uRs) {
    vec4 fx = membraneField(q + vec2(eps, 0.0));
    vec4 fy = membraneField(q + vec2(0.0, eps));
    grad = vec2(fx.x - f.x, fy.x - f.x) / eps;
    gradS = vec2(fx.w - f.w, fy.w - f.w) / eps;
  }
#else
  vec4 f = membraneField(q);
  vec2 grad = vec2(dFdx(f.x), dFdy(f.x)) / uPx;
  vec2 gradS = vec2(dFdx(f.w), dFdy(f.w)) / uPx;
#endif
  vec3 N = normalize(vec3(-grad, 1.0));
  vec3 NS = normalize(vec3(-gradS, 1.0));
  vec3 V = normalize(cameraPosition - vWorld);
  float slope = length(gradS);
  float contact = f.y;
  // stretch: steep or in contact; the sheet is thinner and clearer there
  float stretch = clamp(slope * 0.9 + contact * 0.75, 0.0, 1.0);

  // refraction and distance blur of the world behind
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 bend = mix(NS.xy, N.xy, 0.3) * (0.004 + 0.012 * stretch) * (1.0 - 0.7 * contact);
  float lod = mix(uMaxLod * pow(1.0 - contact, 1.6), uMaxLod + 0.6, uFar);
  vec4 behind = sampleScene(uv - bend, lod);

  // the sheet itself: satin pearl (light) or smoke (dark)
  float m = vnoise(q * 1.1 / uRs + vec2(uTime * 0.02, -uTime * 0.015));
  float smoke = vnoise(q * 0.55 / uRs + vec2(-uTime * 0.03, uTime * 0.02)) * 0.6 + m * 0.4;
  vec3 pearl = mix(vec3(1.0), vec3(0.965, 0.937, 0.961), m);
  vec3 smokeCol = mix(vec3(0.075, 0.058, 0.10), mix(LAVENDER, HAZE, smoke) * 0.24, smoke * 0.8);
  vec3 sheet = mix(pearl, smokeCol, uDark);

  float ndl = dot(N, uLight);
  // form: slopes facing away from the light go a little lavender-grey on light, darker on dark
  float shade = clamp(0.5 + (ndl - uLight.z) * 1.4, 0.0, 1.0);   // 0.5 where the sheet is flat
  sheet *= mix(min(1.0, 0.985 + (shade - 0.5) * 0.45), 1.0 + (shade - 0.5) * 0.8, uDark);
  sheet = mix(sheet, sheet * vec3(0.88, 0.85, 0.96), (1.0 - uDark) * smoothstep(0.1, 0.8, slope) * (1.0 - shade));

  float opacity = mix(0.62, 0.46, uDark) * (1.0 - 0.74 * stretch);
  float fres = pow(1.0 - clamp(dot(NS, V), 0.0, 1.0), 2.5);
  opacity += (1.0 - opacity) * fres * 0.55;     // milkier at grazing angles: the dome's outline

  // thin-film colors where the sheet is stretched: pink -> butter -> lavender, faint
  float film = fract(stretch * 1.4 + slope * 0.35 + m * 0.25 + NS.x * 0.3);
  vec3 iri = film < 0.33 ? mix(PINK, BUTTER, film * 3.0)
           : film < 0.66 ? mix(BUTTER, LAVENDER, film * 3.0 - 1.0)
           : mix(LAVENDER, PINK, film * 3.0 - 2.0);
  float iriAmt = smoothstep(0.15, 0.8, stretch) * mix(0.16, 0.12, uDark);

  vec3 H = normalize(uLight + V);
  // highlights only as thin lines: along the ring ridge and where the sheet leaves the planet
  float spec = pow(max(dot(NS, H), 0.0), 60.0) * smoothstep(0.03, 0.25, slope) * smoothstep(0.08, 0.6, f.z);
  float rim = fres * smoothstep(0.08, 0.6, slope) + f.z * 0.25;
  vec3 glint = mix(vec3(1.0), mix(BUTTER, PINK, 0.35), uDark) * (spec * mix(0.06, 0.45, uDark) + rim * mix(0.1, 0.45, uDark));

  vec3 col = mix(sheet, iri, iriAmt);
  vec3 rgb = col * opacity + behind.rgb * (1.0 - opacity) + glint;
  float a = opacity + behind.a * (1.0 - opacity);
  // light theme: glints are a touch of white on a near-white sheet, so add a faint shadow under the ridge too
  rgb -= (1.0 - uDark) * vec3(0.05, 0.06, 0.03) * smoothstep(0.2, 1.2, slope) * (1.0 - shade) * opacity;
  gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), clamp(a, 0.0, 1.0));
}
`;
