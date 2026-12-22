/** GLSL ES 3.00 sources. */
import type { BrushDirection, ToneMapping } from '../types'

/** `uToneMap` values understood by `toneMap()` in the badge shader. */
export const toneMappingCodes = { neutral: 0, aces: 1, agx: 2, none: 3 } as const satisfies Record<ToneMapping, number>

/** Brush direction codes in `uMatC[i].y`, decoded by the brushed-metal branch. */
export const brushDirectionCodes = { circular: 0, radial: 1, horizontal: 2, vertical: 3 } as const satisfies Record<BrushDirection, number>

const common = /* glsl */ `
const float PI = 3.14159265359;

// Equirectangular mapping. u = 0.5 looks along +z (towards the viewer), v = 0 is straight up.
vec2 dirToUv(vec3 d, float rotation) {
  float u = atan(d.x, d.z) * (0.5 / PI) + 0.5 + rotation;
  float v = acos(clamp(d.y, -1.0, 1.0)) / PI;
  return vec2(u, v);
}

vec3 uvToDir(vec2 uv) {
  float phi = (uv.x - 0.5) * 2.0 * PI;
  float theta = uv.y * PI;
  return vec3(sin(theta) * sin(phi), cos(theta), sin(theta) * cos(phi));
}
`

export const fullscreenVertex = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`

export const MAX_LIGHTS = 8

export const envGenerateFragment = /* glsl */ `#version 300 es
precision highp float;
${common}
uniform vec2 uSize;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform int uLightCount;
uniform vec3 uLightDir[${MAX_LIGHTS}];
uniform vec3 uLightColor[${MAX_LIGHTS}];
uniform vec4 uLightShape[${MAX_LIGHTS}]; // tan(half width), tan(half height), softness, circle?
uniform float uScale;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 d = uvToDir(uv);
  vec3 col = d.y > 0.0
    ? mix(uHorizon, uTop, pow(d.y, 0.55))
    : mix(uHorizon, uBottom, pow(-d.y, 0.4));
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec3 c = uLightDir[i];
    float cd = dot(d, c);
    if (cd <= 0.02) continue;
    vec3 up = abs(c.y) > 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(up, c));
    vec3 upv = cross(c, right);
    vec2 p = vec2(dot(d, right), dot(d, upv)) / cd;
    vec4 s = uLightShape[i];
    float soft = clamp(s.z, 0.02, 1.0);
    float e;
    if (s.w > 0.5) {
      e = length(p) / s.x;
    } else {
      vec2 q = abs(p) / s.xy;
      e = pow(pow(q.x, 8.0) + pow(q.y, 8.0), 0.125);
    }
    float m = 1.0 - smoothstep(1.0 - soft, 1.0, e);
    col += uLightColor[i] * m;
  }
  outColor = vec4(col * uScale, 1.0);
}
`

const sampling = /* glsl */ `
vec2 hammersley(int i, int n) {
  uint b = uint(i);
  b = (b << 16u) | (b >> 16u);
  b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u);
  b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u);
  return vec2(float(i) / float(n), float(b) * 2.3283064365386963e-10);
}

mat3 tangentFrame(vec3 n) {
  vec3 up = abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(up, n));
  return mat3(t, cross(n, t), n);
}
`

export const prefilterFragment = /* glsl */ `#version 300 es
precision highp float;
${common}
${sampling}
uniform sampler2D uSrc;
uniform vec2 uSize;
uniform float uRoughness;
uniform float uTexelSolidAngle;
out vec4 outColor;
const int SAMPLES = 256;

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  // The mirror level is a resample, not a convolution. Preserve crisp studio
  // cards and skip 256 identical GGX samples over the largest mip level.
  if (uRoughness <= 0.001) {
    outColor = vec4(textureLod(uSrc, uv, 0.0).rgb, 1.0);
    return;
  }
  vec3 N = uvToDir(uv);
  float a = max(uRoughness * uRoughness, 1e-4);
  float a2 = a * a;
  mat3 tbn = tangentFrame(N);
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    vec2 xi = hammersley(i, SAMPLES);
    float phi = 2.0 * PI * xi.x;
    float cosT = sqrt((1.0 - xi.y) / (1.0 + (a2 - 1.0) * xi.y));
    float sinT = sqrt(1.0 - cosT * cosT);
    vec3 H = tbn * vec3(cos(phi) * sinT, sin(phi) * sinT, cosT);
    float NdH = dot(N, H);
    vec3 L = 2.0 * NdH * H - N;
    float NdL = dot(N, L);
    if (NdL > 0.0) {
      float d = NdH * NdH * (a2 - 1.0) + 1.0;
      float D = a2 / (PI * d * d);
      float pdf = D * 0.25;
      float saSample = 1.0 / (float(SAMPLES) * pdf + 1e-5);
      float lod = max(0.5 * log2(saSample / uTexelSolidAngle) + 1.0, 0.0);
      sum += textureLod(uSrc, dirToUv(L, 0.0), lod).rgb * NdL;
      wsum += NdL;
    }
  }
  outColor = vec4(sum / max(wsum, 1e-4), 1.0);
}
`

export const irradianceFragment = /* glsl */ `#version 300 es
precision highp float;
${common}
${sampling}
uniform sampler2D uSrc;
uniform vec2 uSize;
uniform float uTexelSolidAngle;
out vec4 outColor;
const int SAMPLES = 512;

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 N = uvToDir(uv);
  mat3 tbn = tangentFrame(N);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < SAMPLES; i++) {
    vec2 xi = hammersley(i, SAMPLES);
    float phi = 2.0 * PI * xi.x;
    float cosT = sqrt(1.0 - xi.y);
    float sinT = sqrt(xi.y);
    vec3 L = tbn * vec3(cos(phi) * sinT, sin(phi) * sinT, cosT);
    float pdf = cosT / PI;
    float saSample = 1.0 / (float(SAMPLES) * pdf + 1e-5);
    float lod = max(0.5 * log2(saSample / uTexelSolidAngle) + 1.0, 0.0);
    sum += textureLod(uSrc, dirToUv(L, 0.0), lod).rgb;
  }
  outColor = vec4(sum / float(SAMPLES), 1.0);
}
`

export const badgeVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;
layout(location = 1) in float aLip;
uniform sampler2D uSurface;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform float uDepth;
uniform float uThickness;
uniform float uEdgeTexels;
uniform float uSide;
out vec2 vUv;
out vec3 vWorld;
out vec3 vLocal;

float roundProfile(float t) {
  float u = 1.0 - clamp(t, 0.0, 1.0);
  return sqrt(max(0.0, 1.0 - u * u));
}

void main() {
  vec4 s = textureLod(uSurface, aUv, 0.0);
  float side = uSide == 0.0 ? aLip : uSide;
  float z = side > 0.0 ? s.r * uDepth : -uThickness * roundProfile(max(s.a, 0.0) / uEdgeTexels);
  vec3 p = vec3(aUv.x - 0.5, 0.5 - aUv.y, z);
  vec4 w = uModel * vec4(p, 1.0);
  vUv = aUv;
  vWorld = w.xyz;
  vLocal = p;
  gl_Position = uViewProj * w;
}
`

export const badgeFragment = /* glsl */ `#version 300 es
precision highp float;
${common}
in vec2 vUv;
in vec3 vWorld;
in vec3 vLocal;

uniform sampler2D uSurface;
uniform sampler2D uAlbedo;
uniform sampler2D uWeights;
uniform sampler2D uEnvSpec;
uniform sampler2D uEnvIrr;
uniform float uEnvMaxLod;
uniform float uEnvRotation;
uniform float uEnvScale;

uniform vec4 uMatColor[4]; // linear rgb, useSvgColor
uniform vec4 uMatA[4];     // metalness, roughness, clearcoat, clearcoat roughness
uniform vec4 uMatB[4];     // dielectric f0, iridescence, film thickness (nm), flakes
uniform vec4 uMatC[4];     // brushed, brush direction, flake scale, emissive
uniform vec4 uTransmission;
uniform vec4 uIor;

uniform mat3 uNormalMatrix;
uniform vec3 uCamPos;
uniform float uMapSize;
uniform float uPixelScale;
uniform float uDepth;
uniform float uThickness;
uniform float uEdgeTexels;
uniform float uAo;
uniform float uExposure;
uniform float uSide;
uniform int uToneMap;
uniform float uLocked;
uniform vec3 uLockedColor;
uniform float uShine;

out vec4 outColor;

// Artistic choices for glass; the rest of its shading follows the ray.
const float GLASS_DOME = 1.3;     // curvature that sweeps highlights over flat panes
const float PAGE_LEVEL = 0.75;    // page brightness at which the composite is exact
const float PAGE_LINEAR = 0.5225; // PAGE_LEVEL without the sRGB curve
const float GLASS_GLOW = 0.9;     // light gathered inside coloured or curved glass
const float GLASS_GLOSS = 0.7;    // extra strength of surface reflections
const float DISPERSION = 0.35;    // how far red and blue part at the bevels
const float INK_LIGHT = 0.25;     // least light the strongest channel of an SVG colour passes
const float MILK = 0.7;           // how far white SVG artwork turns opaque
const float TINT_LEAK = 0.33;     // page light let through the absorbed channels

vec3 envSpec(vec3 dir, float roughness) {
  return textureLod(uEnvSpec, dirToUv(dir, uEnvRotation), roughness * uEnvMaxLod).rgb * uEnvScale;
}

vec3 envIrr(vec3 dir) {
  return textureLod(uEnvIrr, dirToUv(dir, uEnvRotation), 0.0).rgb * uEnvScale;
}

// Karis' analytic approximation of the split-sum BRDF integral.
vec2 envBRDF(float roughness, float NdV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NdV)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

float noise1(float x) {
  float i = floor(x);
  float f = fract(x);
  float a = hash12(vec2(i, 17.0));
  float b = hash12(vec2(i + 1.0, 17.0));
  return mix(a, b, f * f * (3.0 - 2.0 * f));
}

// Thin-film interference tint (cheap spectral approximation).
vec3 thinFilm(float cosTheta, float thicknessNm) {
  float n = 1.4;
  float cosT = sqrt(max(0.0, 1.0 - (1.0 - cosTheta * cosTheta) / (n * n)));
  float opd = 2.0 * n * thicknessNm * cosT;
  vec3 phase = 2.0 * PI * opd / vec3(650.0, 532.0, 450.0);
  return 0.5 + 0.5 * cos(phase);
}

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

// Khronos PBR Neutral: keeps base colours faithful, rolls off highlights.
vec3 toneNeutral(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  const float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

vec3 toneAces(vec3 x) {
  x *= 0.6;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 toneAgx(vec3 v) {
  const mat3 m = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                      0.0784335999999992, 0.878468636469772, 0.0784336,
                      0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 mi = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                       -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                       -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  v = m * v;
  v = clamp(log2(max(v, 1e-10)), minEv, maxEv);
  v = (v - minEv) / (maxEv - minEv);
  vec3 v2 = v * v;
  vec3 v4 = v2 * v2;
  v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
  v = mi * v;
  return pow(max(v, 0.0), vec3(2.2));
}

vec3 toneMap(vec3 c) {
  if (uToneMap == ${toneMappingCodes.neutral}) return toneNeutral(c);
  if (uToneMap == ${toneMappingCodes.aces}) return toneAces(c);
  if (uToneMap == ${toneMappingCodes.agx}) return toneAgx(c);
  return c;
}

// Outward object-space normal of the sculpted face, from its height gradient.
vec3 frontNormal(vec2 gradient) {
  float k = uDepth * uMapSize;
  return normalize(vec3(-gradient.x * k, gradient.y * k, 1.0));
}

// Distance change across two texels: points inward from the silhouette.
vec2 edgeGradient(vec2 uv) {
  float texel = 1.0 / uMapSize;
  return vec2(texture(uSurface, uv + vec2(texel, 0.0)).a - texture(uSurface, uv - vec2(texel, 0.0)).a,
              texture(uSurface, uv + vec2(0.0, texel)).a - texture(uSurface, uv - vec2(0.0, texel)).a);
}

// Outward normal of the flat back, with the same rounded edge as the front.
vec3 backNormal(vec2 slope, float sd) {
  float t = clamp(sd / uEdgeTexels, 0.0, 1.0);
  float u = 1.0 - t;
  float dp = t < 1.0 ? u / max(sqrt(max(1.0 - u * u, 1e-4)), 0.05) : 0.0;
  float k = uThickness * dp / uEdgeTexels * uMapSize * 0.5;
  return normalize(vec3(-k * slope.x, k * slope.y, -1.0));
}

// Artwork colours are inks: black would stop all light and leave a void. Read
// them as tints, keeping their hue but letting enough light through to glow.
vec3 inkToTint(vec3 ink) {
  float peak = max(ink.r, max(ink.g, ink.b));
  vec3 tint = ink + 0.004 * (1.0 - smoothstep(0.0, INK_LIGHT, peak));
  return tint * max(1.0, INK_LIGHT / max(tint.r, max(tint.g, tint.b)));
}

// Colour of the glass at another point in the badge. A different material there
// lies beside the ray, not in it, so it must not bleed into this one.
vec3 glassTint(vec2 uv, vec4 slots, vec3 tint) {
  vec4 w = textureLod(uWeights, uv, 0.0) * slots;
  vec3 svg = inkToTint(textureLod(uAlbedo, uv, 0.0).rgb);
  vec3 there = vec3(0.0);
  for (int i = 0; i < 4; i++) there += w[i] * mix(uMatColor[i].rgb, svg, uMatColor[i].a);
  return there + tint * max(0.0, 1.0 - dot(w, vec4(1.0)));
}

struct Glass {
  vec3 light; // environment light leaving the glass towards the viewer
  vec3 page;  // fraction of the page behind the canvas that shows through
};

// Follow the view ray through both surfaces of the badge. Rays that leave
// almost straight reveal the page. Bent rays and internal reflections see the
// lighting environment, which is what draws the bevels.
Glass traceGlass(vec3 V, vec3 N, vec3 pane, vec4 slots, vec3 tint, float ior, float f0, float roughness, float height, float footprint, vec3 irradiance) {
  vec3 inside = refract(-V, pane, 1.0 / ior);
  vec3 ray = transpose(uNormalMatrix) * inside;
  float path = (height * uDepth + uThickness) / max(abs(ray.z), 0.35);
  vec2 exitUv = vUv + ray.xy * vec2(1.0, -1.0) * path;
  // Measure the far slope across a whole output pixel. Refraction magnifies
  // detail, and point samples of a thin bevel would sparkle while spinning.
  vec2 span = vec2(footprint / uMapSize, 0.0);
  vec4 slopeX = textureLod(uSurface, exitUv + span.xy, 0.0) - textureLod(uSurface, exitUv - span.xy, 0.0);
  vec4 slopeY = textureLod(uSurface, exitUv + span.yx, 0.0) - textureLod(uSurface, exitUv - span.yx, 0.0);
  vec3 exitNormal = -(uNormalMatrix * (ray.z > 0.0
    ? frontNormal(vec2(slopeX.r, slopeY.r) * 0.5 / footprint)
    : backNormal(vec2(slopeX.a, slopeY.a) / footprint, textureLod(uSurface, exitUv, 0.0).a)));

  // refract() returns zero past the critical angle; Fresnel is then one.
  vec3 through = refract(inside, exitNormal, ior);
  float exitFresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(-dot(through, exitNormal), 0.0, 1.0), 5.0);
  // The far surface follows the near one's dome, so their highlights coincide.
  vec3 bounce = reflect(inside, normalize(exitNormal + N - pane));
  vec3 returned = refract(bounce, -N, ior);
  if (dot(returned, returned) == 0.0) returned = bounce;
  if (dot(through, through) == 0.0) through = bounce;

  // Beer-Lambert: the tint is the colour of light crossing the thickest part.
  // The ray crosses the artwork's colours, so they bend and shift with the view.
  tint = max(sqrt(tint * glassTint(exitUv, slots, tint)), vec3(0.002));
  vec3 absorbed = pow(tint, vec3(path / (uThickness + uDepth)));
  float straight = smoothstep(0.9, 0.985, dot(through, -V));
  float haze = smoothstep(0.1, 0.9, roughness);
  float enter = 1.0 - (f0 + (1.0 - f0) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0));
  float leave = 1.0 - exitFresnel;

  Glass g;
  g.page = absorbed * (enter * leave * straight * (1.0 - 0.7 * haze));
  // Frosted glass scatters light from both sides instead of a sharp image.
  vec3 scattered = 1.5 * mix(envIrr(-V), irradiance, 0.7);
  // A curved body gathers light on the side facing away from its source. Tinted
  // glass carries that light in its whole volume, clear glass only at its curves.
  float curve = 1.0 - clamp(abs(dot(N, uNormalMatrix[2])), 0.0, 1.0);
  float body = 1.0 - min(tint.r, min(tint.g, tint.b));
  vec3 gathered = envIrr(normalize(vec3(-N.xy, abs(N.z) + 0.3)));
  vec3 glow = sqrt(tint) * tint * gathered * GLASS_GLOW * (body * 0.45 + curve);
  // The softboxes face the badge from the front. Mirror them behind it so
  // bent rays find lights as well as darkness.
  through.z = abs(through.z);
  // Each colour bends by its own amount and picks up a different part of a light.
  vec3 fan = cross(cross(through, exitNormal), through) * DISPERSION;
  vec3 seen = vec3(envSpec(normalize(through - fan), roughness).r,
                   envSpec(through, roughness).g,
                   envSpec(normalize(through + fan), roughness).b);
  g.light = absorbed * enter * (
      leave * (1.0 - straight) * mix(seen, scattered, haze)
    + leave * straight * 0.7 * haze * scattered
    + exitFresnel * envSpec(returned, roughness) * absorbed) + enter * glow;
  return g;
}

void main() {
  vec4 s = texture(uSurface, vUv);
  float sd = s.a;
  // The contour mesh supplies silhouette coverage through MSAA. A second
  // distance-field alpha cut would expose cracks at the front/back seam.

  // One output pixel, in map texels.
  float footprint = max(1.0, uPixelScale * uMapSize * max(length(dFdx(vUv)), length(dFdy(vUv))));

  vec4 w = texture(uWeights, vUv);
  w /= max(w.r + w.g + w.b + w.a, 1e-4);

  if (uLocked > 0.5) {
    float line = clamp(w.r + w.a, 0.0, 1.0);
    if (line <= 0.001) discard;
    outColor = vec4(linearToSrgb(uLockedColor) * line, line);
    return;
  }

  vec3 nLocal;
  if (uSide > 0.0) {
    nLocal = frontNormal(s.gb);
  } else {
    vec2 slope = edgeGradient(vUv);
    nLocal = uSide == 0.0 ? normalize(vec3(-slope.x, slope.y, 0.0)) : backNormal(slope, sd);
    // Transmitting regions continue through the plate. Keep the original
    // turned metal backing on opaque regions and the rim on the side wall.
    vec4 backing = vec4(1.0, 0.0, 0.0, 0.0);
    vec4 glassSlots = smoothstep(vec4(0.0), vec4(0.12), uTransmission);
    vec4 retained = w * max(glassSlots, vec4(glassSlots.r));
    w = uSide == 0.0 ? backing : retained + backing * max(0.0, 1.0 - dot(retained, vec4(1.0)));
  }
  float transmission = clamp(dot(w, uTransmission), 0.0, 1.0);
  vec3 pane = uNormalMatrix * nLocal;
  // A slight dome keeps a flat pane from reflecting a single flat colour.
  nLocal.xy += vLocal.xy * (GLASS_DOME * transmission * abs(nLocal.z));
  vec3 N = normalize(uNormalMatrix * nLocal);
  vec3 V = normalize(uCamPos - vWorld);

  vec4 albedo = texture(uAlbedo, vUv);
  vec3 svg = albedo.rgb; // sRGB texture: already linear
  if (transmission > 0.0) {
    // White pigment scatters light: milk glass, not a clear hole in the artwork.
    float white = smoothstep(0.35, 1.0, min(svg.r, min(svg.g, svg.b)));
    vec4 inked = w * uTransmission * vec4(uMatColor[0].a, uMatColor[1].a, uMatColor[2].a, uMatColor[3].a);
    svg = mix(svg, inkToTint(svg), transmission);
    transmission -= MILK * white * dot(inked, vec4(1.0));
  }
  float cavity = uSide > 0.0 ? albedo.a : 0.0;

  vec3 baseColor = vec3(0.0);
  vec4 A = vec4(0.0);
  vec4 B = vec4(0.0);
  vec4 C = vec4(0.0);
  float brushDir = 0.0;
  float brushBest = -1.0;
  for (int i = 0; i < 4; i++) {
    float wi = w[i];
    baseColor += wi * mix(uMatColor[i].rgb, svg, uMatColor[i].a);
    A += wi * uMatA[i];
    B += wi * uMatB[i];
    C += wi * uMatC[i];
    float bw = wi * uMatC[i].x;
    if (bw > brushBest) {
      brushBest = bw;
      brushDir = uMatC[i].y;
    }
  }
  float metalness = clamp(A.x, 0.0, 1.0);
  float roughness = clamp(A.y, 0.02, 1.0);
  float clearcoat = clamp(A.z, 0.0, 1.0);
  float ccRoughness = clamp(A.w, 0.02, 1.0);
  float f0d = B.x;
  float irid = B.y;
  float filmNm = B.z;
  float flakes = B.w;
  float brushed = C.x;
  if (uSide < 0.0) {
    // The back plate gets a lathe-turned finish, which fades out in glass.
    brushed = max(brushed, 0.55 * (1.0 - transmission));
    if (transmission < 0.5) brushDir = 0.0;
  }
  float flakeScale = max(C.z, 1.0);
  float emissive = C.w;

  // Brushed metal: streaky normal perturbation along the brushing direction.
  vec3 Nb = N;
  if (brushed > 0.001) {
    vec2 p = vLocal.xy;
    float coord;
    vec2 across;
    if (brushDir < ${brushDirectionCodes.circular + 0.5}) { coord = length(p) * 700.0; across = normalize(p + 1e-5); }
    else if (brushDir < ${brushDirectionCodes.radial + 0.5}) { coord = atan(p.y, p.x) * 160.0; across = normalize(vec2(-p.y, p.x) + 1e-5); }
    else if (brushDir < ${brushDirectionCodes.horizontal + 0.5}) { coord = p.y * 700.0; across = vec2(0.0, 1.0); }
    else { coord = p.x * 700.0; across = vec2(1.0, 0.0); }
    // Streaks finer than a pixel would alias into moiré; fade them and let roughness carry the look.
    float footprint = fwidth(coord) * uPixelScale;
    float n = (noise1(coord) - 0.5) * clamp(1.4 - footprint * 0.9, 0.0, 1.0)
            + 0.5 * (noise1(coord * 3.7 + 11.0) - 0.5) * clamp(1.4 - footprint * 3.3, 0.0, 1.0);
    Nb = normalize(N + uNormalMatrix * vec3(across * n * 0.22 * brushed, 0.0));
    roughness = mix(roughness, min(1.0, roughness + 0.12), brushed);
  }

  float NdV = clamp(dot(Nb, V), 1e-4, 1.0);
  // Resolve normal detail below a pixel into roughness instead of sparkling
  // pinprick highlights. This uses derivatives, with no additional map reads.
  vec3 dx = dFdx(N) * uPixelScale;
  vec3 dy = dFdy(N) * uPixelScale;
  float variance = min(0.15 * (dot(dx, dx) + dot(dy, dy)), 0.025);
  roughness = sqrt(clamp(roughness * roughness + variance, 0.0004, 1.0));
  ccRoughness = sqrt(clamp(ccRoughness * ccRoughness + variance, 0.0004, 1.0));

  vec3 F0 = mix(vec3(f0d), baseColor, metalness);
  if (irid > 0.001) {
    vec3 film = thinFilm(NdV, filmNm);
    F0 = mix(F0, mix(film, film * baseColor * 1.6, metalness * 0.5), irid);
  }
  vec2 ab = envBRDF(roughness, NdV);
  vec3 FssEss = F0 * ab.x + ab.y;
  float Ems = 1.0 - (ab.x + ab.y);
  vec3 Favg = F0 + (1.0 - F0) / 21.0;
  vec3 Fms = FssEss * Favg / (1.0 - Ems * Favg);
  vec3 specWeight = FssEss + Fms * Ems;

  float ao = 1.0 - uAo * cavity;
  float specAo = mix(1.0, ao, 0.65);
  vec3 R = reflect(-V, Nb);
  vec3 irradiance = envIrr(Nb);
  vec3 diffuse = baseColor * (1.0 - metalness) * (1.0 - specWeight) * irradiance * ao;
  // Multiple scattering is broad, so it follows irradiance rather than the
  // sharp reflected softbox. Reuse the diffuse lookup already in this pass.
  vec3 reflection = envSpec(R, roughness);
  // Glass shows little but its highlights, so its lights read brighter.
  vec3 color = diffuse * (1.0 - transmission) + reflection * FssEss * specAo * (1.0 + GLASS_GLOSS * transmission)
             + irradiance * Fms * Ems * ao;

  vec3 page = vec3(0.0);
  if (transmission > 0.0) {
    Glass glass = traceGlass(V, Nb, pane, w, baseColor, max(1.0, dot(w, uIor)), f0d, roughness, s.r, footprint, irradiance);
    color += transmission * glass.light;
    page = transmission * glass.page;
  }

  // Metallic flakes: each cell reflects the environment at its own random angle.
  if (flakes > 0.001) {
    vec2 cuv = vUv * flakeScale;
    vec2 cell = floor(cuv);
    vec3 rnd = hash32(cell);
    vec2 f = fract(cuv) - 0.5 - (rnd.xy - 0.5) * 0.4;
    float footprint = max(fwidth(cuv.x), fwidth(cuv.y)) * uPixelScale;
    float edge = max(0.025, footprint * 0.35);
    float mask = (1.0 - smoothstep(0.23 - edge, 0.23 + edge, length(f))) * step(0.3, rnd.z);
    // Unresolved flakes become the average coverage, avoiding crawling pixels.
    float resolved = 1.0 - smoothstep(0.6, 1.8, footprint);
    mask = mix(0.116, mask, resolved);
    vec3 fn = normalize(Nb + uNormalMatrix * vec3((rnd.xy - 0.5) * 1.3 * resolved, 0.0));
    vec3 fr = reflect(-V, fn);
    vec3 flakeColor = envSpec(fr, mix(max(roughness, 0.25), 0.06, resolved)) * mix(vec3(0.85), baseColor, 0.55) * specAo;
    float covered = mask * clamp(flakes, 0.0, 1.0);
    color = mix(color, flakeColor, covered);
    page *= 1.0 - covered;
  }

  // Clear-coat layer (uses the unperturbed normal).
  if (clearcoat > 0.001) {
    float NdVc = clamp(dot(N, V), 1e-4, 1.0);
    float Fc = 0.04 + 0.96 * pow(1.0 - NdVc, 5.0);
    vec2 abc = envBRDF(ccRoughness, NdVc);
    vec3 cc = envSpec(reflect(-V, N), ccRoughness) * (0.04 * abc.x + abc.y);
    float coatTransmission = 1.0 - clearcoat * Fc;
    color = color * coatTransmission * coatTransmission + clearcoat * cc * specAo;
    page *= coatTransmission * coatTransmission;
  }

  color += baseColor * emissive;

  // Optional travelling glint across the face.
  if (uShine > 0.0) {
    float band = dot(vLocal.xy, normalize(vec2(1.0, 0.6))) - (uShine * 2.6 - 1.3);
    // Clear glass reflects too little on its own for the glint to register.
    color += exp(-band * band * 90.0) * 0.9 * max(specWeight, vec3(0.3 * transmission));
  }

  color = toneMap(color * uExposure);
  float alpha = 1.0;
  if (transmission > 0.0) {
    // The browser blends one alpha in sRGB, so a tint cannot filter each
    // channel. Shade the pixel over black and over a PAGE_LEVEL grey page, take
    // the alpha that explains the difference, and match the grey page exactly.
    vec3 overBlack = linearToSrgb(color);
    vec3 overPage = linearToSrgb(color + page * PAGE_LINEAR);
    vec3 shown = (overPage - overBlack) / PAGE_LEVEL;
    float through = mix(min(shown.r, min(shown.g, shown.b)), max(shown.r, max(shown.g, shown.b)), TINT_LEAK);
    color = clamp(overPage - PAGE_LEVEL * through, 0.0, 1.0);
    // Exports store straight colour: a premultiplied channel cannot exceed alpha.
    alpha = max(1.0 - through, max(color.r, max(color.g, color.b)));
  } else {
    color = linearToSrgb(color);
  }
  color += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(transmission > 0.0 ? clamp(color, 0.0, alpha) : color, alpha);
}
`

export const shadowVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform float uZ;
uniform float uOffset;
out vec2 vUv;

void main() {
  vec3 p = vec3(aUv.x - 0.5, 0.5 - aUv.y, uZ);
  vec4 w = uModel * vec4(p, 1.0);
  w.y -= uOffset;
  vUv = aUv;
  gl_Position = uViewProj * w;
}
`

export const shadowFragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSurface;
uniform sampler2D uWeights;
uniform vec4 uTransmission;
uniform float uOpacity;
uniform float uBlur;
uniform float uMapSize;
out vec4 outColor;

void main() {
  float sd = texture(uSurface, clamp(vUv, 0.0, 1.0)).a;
  float a = smoothstep(-uBlur, uBlur * 0.5, sd);
  a = a * a * uOpacity;
  if (any(greaterThan(uTransmission, vec4(0.0)))) {
    // The soft edge extends past the artwork: step inside to find its material.
    float texel = 1.0 / uMapSize;
    vec2 inward = vec2(textureLod(uSurface, vUv + vec2(texel, 0.0), 0.0).a - textureLod(uSurface, vUv - vec2(texel, 0.0), 0.0).a,
                       textureLod(uSurface, vUv + vec2(0.0, texel), 0.0).a - textureLod(uSurface, vUv - vec2(0.0, texel), 0.0).a);
    vec2 uv = vUv + inward / max(length(inward), 1e-4) * max(0.0, 2.0 - sd) * texel;
    a *= 1.0 - 0.85 * dot(textureLod(uWeights, uv, 0.0), uTransmission);
  }
  if (a <= 0.002) discard;
  outColor = vec4(0.0, 0.0, 0.0, a);
}
`
