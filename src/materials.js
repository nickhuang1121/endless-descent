// Shaders. There are no real-time lights in the scene: torch light is baked per
// vertex as one vector (direction * strength), which keeps the cost flat no matter
// how many torches a floor has. That matters on phones.
import * as THREE from './three.js';
import { TILE_METERS } from './textures.js';

// Environment for B1-B5. Later floor ranges only need a different theme object.
export const THEME_ORANGE = {
  light: new THREE.Color(1.0, 0.55, 0.2).multiplyScalar(4.5),
  ambient: new THREE.Color(0.01, 0.011, 0.016),
  flameCore: new THREE.Color(1.0, 0.8, 0.38),
  flameMid: new THREE.Color(1.0, 0.5, 0.08),
  flameEdge: new THREE.Color(0.9, 0.12, 0.0),
  glow: new THREE.Color(1.0, 0.42, 0.1),
  fogColor: new THREE.Color(0, 0, 0),
  fogDensity: 0.03,
};

// Shared by walls and flames so a wall pulses together with the torch lighting it.
const FLICKER = /* glsl */`
float flicker(float t, float ph) {
  return 1.0 + 0.11 * (0.5 * sin(t * 11.0 + ph) + 0.3 * sin(t * 17.3 + ph * 1.7) + 0.2 * sin(t * 5.1 + ph * 0.6));
}`;

export function createShared(theme) {
  return {
    uTime: { value: 0 },
    uFogDensity: { value: theme.fogDensity },
    uFogColor: { value: theme.fogColor },
  };
}

export function createStoneMaterial(shared, theme, tex, { spec, shininess }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uMap: { value: tex.map },
      uNormalMap: { value: tex.normal },
      uTexScale: { value: 1 / TILE_METERS },
      uLightColor: { value: theme.light },
      uAmbient: { value: theme.ambient },
      uSpec: { value: spec },
      uShininess: { value: shininess },
    },
    vertexShader: /* glsl */`
      attribute vec3 lightVec;
      attribute float phase;
      uniform float uTime;
      varying vec3 vPos;
      varying vec3 vNrm;
      varying vec3 vLight;
      varying vec3 vWorld;
      varying float vDist;
      ${FLICKER}
      void main() {
        vPos = position;
        vNrm = normal;
        vLight = lightVec * flicker(uTime, phase);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mv = viewMatrix * w;
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap;
      uniform sampler2D uNormalMap;
      uniform float uTexScale;
      uniform vec3 uLightColor;
      uniform vec3 uAmbient;
      uniform float uSpec;
      uniform float uShininess;
      uniform float uFogDensity;
      uniform vec3 uFogColor;
      varying vec3 vPos;
      varying vec3 vNrm;
      varying vec3 vLight;
      varying vec3 vWorld;
      varying float vDist;
      void main() {
        vec3 N = normalize(vNrm);

        // triplanar mapping in object space (the duplicated entry chunk must look identical)
        vec3 bw = pow(abs(N), vec3(6.0));
        bw /= (bw.x + bw.y + bw.z);
        vec2 ux = vPos.zy * uTexScale;
        vec2 uy = vPos.xz * uTexScale;
        vec2 uz = vPos.xy * uTexScale;

        vec3 albedo = texture2D(uMap, ux).rgb * bw.x + texture2D(uMap, uy).rgb * bw.y + texture2D(uMap, uz).rgb * bw.z;

        vec4 sx = texture2D(uNormalMap, ux);
        vec4 sy = texture2D(uNormalMap, uy);
        vec4 sz = texture2D(uNormalMap, uz);
        vec3 tx = sx.xyz * 2.0 - 1.0;
        vec3 ty = sy.xyz * 2.0 - 1.0;
        vec3 tz = sz.xyz * 2.0 - 1.0;
        tx = vec3(tx.xy + N.zy, abs(tx.z) * N.x);
        ty = vec3(ty.xy + N.xz, abs(ty.z) * N.y);
        tz = vec3(tz.xy + N.xy, abs(tz.z) * N.z);
        vec3 Np = normalize(tx.zyx * bw.x + ty.xzy * bw.y + tz.xyz * bw.z);
        float height = sx.a * bw.x + sy.a * bw.y + sz.a * bw.z;

        // baked torch light: one vector = direction * strength
        float lum = length(vLight);
        vec3 L = vLight / max(lum, 1e-5);
        float ndl = max(dot(Np, L), 0.0);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(Np, H), 0.0), uShininess) * uSpec * height * step(1e-4, ndl);

        vec3 col = albedo * (uLightColor * lum * ndl + uAmbient) + uLightColor * lum * spec;

        float fog = 1.0 - exp(-pow(vDist * uFogDensity, 2.0));
        col = mix(col, uFogColor, fog);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function createFlameMaterial(shared, theme) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uCore: { value: theme.flameCore },
      uMid: { value: theme.flameMid },
      uEdge: { value: theme.flameEdge },
      uGlow: { value: theme.glow },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 iPos;
      attribute float iPhase;
      uniform float uTime;
      varying vec2 vP;
      varying float vPhase;
      varying float vFlick;
      varying float vDist;
      ${FLICKER}
      const float R = 1.3;
      void main() {
        vP = position.xy * R;
        vPhase = iPhase;
        vFlick = flicker(uTime, iPhase);
        // billboard around the vertical axis
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        vec3 world = iPos + vec3(0.0, 0.25, 0.0) + right * vP.x + vec3(0.0, vP.y, 0.0);
        vec4 mv = viewMatrix * vec4(world, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uCore;
      uniform vec3 uMid;
      uniform vec3 uEdge;
      uniform vec3 uGlow;
      uniform float uFogDensity;
      varying vec2 vP;
      varying float vPhase;
      varying float vFlick;
      varying float vDist;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      void main() {
        vec3 col = vec3(0.0);

        // soft halo standing in for bloom
        float r = length(vP - vec2(0.0, 0.05));
        float halo = (exp(-r * r * 5.0) * 0.2 + exp(-r * r * 1.2) * 0.045) * smoothstep(1.3, 0.7, r);
        col += uGlow * halo * vFlick;

        // the flame itself: 0.7 m tall, rooted at y = -0.25
        float fy = (vP.y + 0.25) / (0.7 * (0.9 + 0.2 * (vFlick - 1.0) * 6.0));
        if (fy > -0.05 && fy < 1.1 && abs(vP.x) < 0.45) {
          float t = uTime;
          vec2 seed = vec2(vPhase * 3.7, vPhase * 1.3);
          float n1 = noise(vec2(vP.x * 7.0, vP.y * 5.0 - t * 3.2) + seed);
          float n2 = noise(vec2(vP.x * 15.0, vP.y * 10.0 - t * 5.5) + seed.yx);
          float fx = vP.x / 0.2 + (n1 - 0.5) * 1.3 * fy;
          float width = pow(max(1.0 - fy, 0.0), 0.65) * (0.55 + 0.45 * smoothstep(0.0, 0.18, fy));
          float d = abs(fx) / max(width, 1e-3);
          float body = smoothstep(1.0, 0.2, d) * smoothstep(-0.02, 0.07, fy);
          body *= 1.0 - smoothstep(0.55, 1.0, fy + (n2 - 0.5) * 0.6);
          body *= 0.65 + 0.7 * n2;
          float heat = body * (1.0 - fy * 0.55);
          vec3 fc = mix(uEdge, uMid, smoothstep(0.08, 0.45, heat));
          fc = mix(fc, uCore, smoothstep(0.45, 0.95, heat));
          col += fc * body * 1.5;
        }

        // thinner fog than the walls, so distant torches still read as points of light
        col *= exp(-pow(vDist * uFogDensity * 0.75, 2.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function createEmberMaterial(shared, theme, pixelScale) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uColor: { value: theme.flameMid },
      uPx: { value: pixelScale },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float seed;
      uniform float uTime;
      uniform float uPx;
      varying float vA;
      void main() {
        float life = fract(uTime * (0.16 + 0.14 * fract(seed * 7.3)) + seed);
        float sway = 0.1 + 0.25 * life;
        vec3 p = position + vec3(
          sin(seed * 40.0 + life * 6.0) * sway,
          0.2 + life * (1.2 + fract(seed * 3.1)),
          cos(seed * 23.0 + life * 5.0) * sway);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = length(mv.xyz);
        vA = (1.0 - life) * smoothstep(0.0, 0.08, life) * exp(-pow(dist * 0.03, 2.0));
        gl_PointSize = clamp(uPx * (0.012 + 0.014 * fract(seed * 5.7)) / max(-mv.z, 0.1), 1.0, 6.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(uColor * 2.5 * vA * smoothstep(0.5, 0.1, d), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
