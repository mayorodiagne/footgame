// La pelouse : lignes calculées pour chaque pixel (nettes de près comme de loin), bandes de tonte,
// brins d'herbe en relief, usure, reflets quand elle est mouillée. Et le filet, en vraies mailles.
import * as THREE from '../../vendor/three.module.js';
import { HALF_L, HALF_W, BOX_DEPTH, BOX_HALF_W, SIX_DEPTH, SIX_HALF_W, SPOT_DIST, CIRCLE_R, GOAL_HALF_W, GOAL_H, GOAL_DEPTH, POST_R } from '../sim/constants.js';
import { grassTexture } from './textures.js';

const f = (x) => x.toFixed(4);
const HERBE = `
  uniform sampler2D herbe;
  uniform float mouille, lampes;
  uniform vec3 versSoleil, ciel;
  varying vec3 vSol;
  // Trait de demi-largeur l autour de d = 0, lissé sur un pixel ; plus fin qu'un pixel, il pâlit au lieu de clignoter.
  float trait(float d, float l) { float w = max(fwidth(d), 0.0001); return clamp((l + 0.5 * w - abs(d)) / w, 0.0, 1.0) * min(1.0, 2.0 * l / w); }
  float cadre(vec2 p, vec2 h) { vec2 q = abs(p) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
  float lignes(vec2 p) {
    const float L = 0.06; vec2 a = abs(p);
    float dedans = step(a.x, ${f(HALF_L + 0.06)}) * step(a.y, ${f(HALF_W + 0.06)});
    float n = trait(cadre(p, vec2(${f(HALF_L)}, ${f(HALF_W)})), L);
    n = max(n, trait(p.x, L) * step(a.y, ${f(HALF_W)}));
    n = max(n, trait(length(p) - ${f(CIRCLE_R)}, L));
    n = max(n, trait(length(p), 0.13));
    vec2 b = vec2(a.x - ${f(HALF_L)}, p.y);
    n = max(n, trait(cadre(b + vec2(${f(BOX_DEPTH / 2)}, 0.0), vec2(${f(BOX_DEPTH / 2)}, ${f(BOX_HALF_W)})), L));
    n = max(n, trait(cadre(b + vec2(${f(SIX_DEPTH / 2)}, 0.0), vec2(${f(SIX_DEPTH / 2)}, ${f(SIX_HALF_W)})), L));
    float pt = length(b + vec2(${f(SPOT_DIST)}, 0.0));
    n = max(n, trait(pt, 0.13));
    n = max(n, trait(pt - ${f(CIRCLE_R)}, L) * step(b.x, ${f(-BOX_DEPTH)}));
    n = max(n, trait(length(a - vec2(${f(HALF_L)}, ${f(HALF_W)})) - 1.0, L));
    return n * dedans;
  }
  vec3 pelouse() {
    vec2 p = vSol.xz, a = abs(p);
    float pres = 1.0 - smoothstep(14.0, 60.0, distance(cameraPosition, vSol));
    vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
    float h = texture2D(herbe, p / 2.2).r, gros = texture2D(herbe, q / 9.7).r, tache = texture2D(herbe, q.yx / 61.0).r;
    // Relief : un brin s'éclaire du côté du soleil et ombre son voisin.
    float relief = (h - texture2D(herbe, (p + versSoleil.xz * 0.02) / 2.2).r) * pres;
    float bande = sin((a.x < ${f(HALF_L)} ? p.x : 0.0) * ${f(Math.PI * 9 / HALF_L)} + (gros - 0.45) * 0.5);
    float w = clamp(0.12 / max(fwidth(p.x) * 0.4, 0.01), 1.0, 9.0);
    // Le rouleau couche l'herbe : les bandes changent un peu de ton selon l'angle de vue.
    float vue = dot(normalize(cameraPosition.xz - p), vec2(1.0, 0.0));
    float ton = clamp(bande * w, -1.0, 1.0) * (0.085 + 0.035 * vue);
    vec3 c = mix(vec3(0.030, 0.185, 0.030), vec3(0.055, 0.265, 0.045), 0.5 + ton * 4.0);
    c *= 1.0 + (h - 0.47) * (0.5 + 1.1 * pres) + relief * 1.5 + (gros - 0.47) * 0.35 + (tache - 0.47) * 0.3;
    // Usure devant les buts, au centre et sur la ligne des assistants.
    float usure = exp(-dot((a - vec2(${f(HALF_L - 2)}, 0.0)) / vec2(3.4, 4.4), (a - vec2(${f(HALF_L - 2)}, 0.0)) / vec2(3.4, 4.4))) * 0.34
      + exp(-dot(p / 4.5, p / 4.5)) * 0.07 + exp(-pow((a.y - ${f(HALF_W + 0.9)}) / 0.5, 2.0)) * 0.14 * step(a.x, ${f(HALF_L)});
    c = mix(c, vec3(0.20, 0.165, 0.075) * (0.7 + h * 0.7), clamp(usure * (0.45 + 1.4 * gros), 0.0, 0.55));
    // Au-delà de la zone de touche : un tapis synthétique plus sombre.
    float dehors = max(a.x - ${f(HALF_L)}, a.y - ${f(HALF_W)});
    c = mix(c, vec3(0.020, 0.085, 0.035) * (0.8 + h * 0.4), smoothstep(3.55, 3.65, dehors));
    c = mix(c, vec3(0.80, 0.84, 0.80) * (0.82 + h * 0.36), lignes(p) * 0.94);
    return c * mix(1.0, 0.72, mouille);
  }`;

export function materiauPelouse() {
  const u = { herbe: { value: grassTexture() }, mouille: { value: 0 }, lampes: { value: 0 }, versSoleil: { value: new THREE.Vector3(0.45, 0.8, 0.35) }, ciel: { value: new THREE.Color(0x8fc0ee) } };
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSol;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSol = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${HERBE}`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = pelouse();')
      // Mouillée, elle renvoie le ciel en lumière rasante ; de nuit, l'éclat des projecteurs.
      .replace('#include <opaque_fragment>', `
        vec3 versOeil = normalize(cameraPosition - vSol);
        // L'eau brille par plaques, pas en voile uniforme.
        float plaque = smoothstep(0.38, 0.62, texture2D(herbe, vSol.xz / 23.0).r * 0.6 + texture2D(herbe, vSol.xz / 5.3).r * 0.4);
        float rasant = pow(1.0 - max(versOeil.y, 0.0), 5.0) * mouille * (0.25 + 0.75 * plaque);
        outgoingLight += ciel * rasant * mix(0.2, 0.07, lampes);
        #include <opaque_fragment>`);
  };
  m.userData.uniformes = u;
  return m;
}

// Le filet : quatre toiles qui pendent un peu, mailles de 12 cm dessinées par le matériau.
const PAS = 0.28;
export function toileFilet(side) {
  const W = GOAL_HALF_W + POST_R, H = GOAL_H + POST_R, pos = [], uv = [], idx = [];
  const gx = side * HALF_L, bx = gx + side * GOAL_DEPTH;
  const face = (o, u, v, mou) => {
    const lu = Math.hypot(...u), lv = Math.hypot(...v), nu = Math.ceil(lu / PAS), nv = Math.ceil(lv / PAS), base = pos.length / 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const s = i / nu, t = j / nv, k = Math.sin(Math.PI * s) * Math.sin(Math.PI * t);
      for (let d = 0; d < 3; d++) pos.push(o[d] + u[d] * s + v[d] * t + mou[d] * k);
      uv.push(s * lu, t * lv);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = base + i * (nv + 1) + j; idx.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1); }
  };
  face([bx, 0, -W], [0, 0, 2 * W], [0, H, 0], [side * 0.14, 0, 0]);
  face([gx, H, -W], [side * GOAL_DEPTH, 0, 0], [0, 0, 2 * W], [0, -0.13, 0]);
  face([gx, 0, -W], [side * GOAL_DEPTH, 0, 0], [0, H, 0], [0, 0, 0.06]);
  face([gx, 0, W], [side * GOAL_DEPTH, 0, 0], [0, H, 0], [0, 0, -0.06]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.attributes.position.setUsage(THREE.DynamicDrawUsage);
  return g;
}

export function materiauFilet() {
  return new THREE.ShaderMaterial({
    uniforms: { jour: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float jour; varying vec2 vUv;
      void main() {
        vec2 g = abs(fract(vUv / 0.12) - 0.5) * 0.12, w = max(fwidth(vUv), 0.0001);
        vec2 fil = clamp((0.0045 + 0.5 * w - (0.06 - g)) / w, 0.0, 1.0) * min(vec2(1.0), 0.009 / w * 1.5);
        float a = 1.0 - (1.0 - fil.x) * (1.0 - fil.y);
        gl_FragColor = vec4(vec3(0.86, 0.89, 0.93) * jour, a * 0.85);
        #include <colorspace_fragment>
      }`,
  });
}
