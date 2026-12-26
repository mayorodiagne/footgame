// Public : spectateurs instanciés et animés entièrement dans le shader, drapeaux,
// écharpes, tifos, flashs et ola. Aucun calcul par spectateur sur le processeur.
import * as THREE from '../../vendor/three.module.js';
import { HALF_W } from '../sim/constants.js';
import { TIERS, ringPoint, isNearSide } from './stadium.js';
import { flagCanvas, canvasTexture, tifoTexture } from './textures.js';
import { mergeGeometries } from './players.js';
import { Rng } from '../core/rng.js';
import { Public, chargerPublic, SPECTATEURS, POSE } from './public.js';

const glsl = (rvb) => `vec3(${rvb.map((v) => v.toFixed(3)).join(', ')})`;
// Silhouettes : `echarpes`, une couleur par camp.
const VERT = (echarpes) => `
  attribute float part;
  attribute vec4 iData;    // phase, camp, écharpe, angle autour du stade
  attribute vec3 iColor;
  attribute vec3 iSkin;
  uniform float time, ex0, ex1, olaPos, olaAmp, ambient, sun;
  varying vec3 vColor;
  void main() {
    float phase = iData.x;
    float ex = iData.y < 0.5 ? ex0 : ex1;
    float da = abs(mod(iData.w - olaPos + 3.14159, 6.28318) - 3.14159);
    float wave = max(0.0, 1.0 - da * 3.2) * olaAmp;
    float stand = max(clamp(ex * 1.8 - fract(phase * 7.31) * 0.9, 0.0, 1.0), wave);
    float raise = max(clamp(ex * 2.1 - fract(phase * 3.17) * 1.2, 0.0, 1.0), wave);
    float clap = step(0.22, ex) * (1.0 - raise) * step(0.55, fract(phase * 5.13));
    vec3 p = position;
    if (part > 1.5 && part < 3.5) {
      float a = raise * (2.75 + 0.3 * sin(time * 9.0 + phase * 40.0)) + clap * (1.25 + 0.35 * sin(time * 13.0 + phase * 20.0));
      float dy = p.y - 0.84;
      float c = cos(a), s = sin(a);
      p.y = 0.84 + dy * c - p.z * s * 0.3;
      p.z = p.z * c - dy * s;
    }
    if (part > 3.5) {
      float show = step(0.5, iData.z) * step(0.35, raise);
      p *= show;
      p.y += show * 0.04 * sin(time * 5.0 + phase * 6.28);
    }
    float jump = stand * step(0.5, ex) * max(0.0, sin(time * (7.0 + phase * 3.0) + phase * 6.28)) * 0.24;
    p.y += stand * 0.34 + jump + 0.012 * sin(time * 1.7 + phase * 30.0);
    vec3 col = iColor;
    if (part > 0.5 && part < 1.5) col = iSkin;
    if (part > 3.5) col = iData.y < 0.5 ? ${glsl(echarpes[0])} : ${glsl(echarpes[1])};
    vec3 n = normalize(mat3(instanceMatrix) * normal);
    float light = ambient + sun * max(0.0, dot(n, normalize(vec3(0.25, 0.85, 0.35))));
    vColor = col * light;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  }
`;
const FRAG = `
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 1.0);
    #include <colorspace_fragment>
  }
`;

const RANGS_3D = 4, SECTEURS = 20, PRES = 46;       // premiers rangs en 3D à moins de 46 m de la caméra
const VILLE = [0x2b2f38, 0x3c4d70, 0x243049, 0x6b4a34, 0x5c2f33, 0x39563a, 0x8a94a8, 0xd8d6d0];
// Photographes et stadiers : de nulle part en particulier, deux clairs pour un foncé.
const PEAUX = [[0x3b2115, 0x4a2c1d, 0x5b3722, 0x6b4128, 0x8a5a3b], [0xe8b995, 0xd9a47e, 0xc08a63, 0x8a5a3b, 0x5b3722]];

function personGeometry(detail) {
  const tag = (g, id) => {
    const n = g.attributes.position.count;
    g.userData.part = new Float32Array(n).fill(id);
    return g;
  };
  const torso = new THREE.BoxGeometry(0.44, 0.58, 0.24);
  torso.translate(0, 0.6, 0);
  const head = new THREE.OctahedronGeometry(0.17, detail ? 1 : 0);
  head.translate(0, 1.07, 0);
  const list = [tag(torso.toNonIndexed(), 0), tag(head.index ? head.toNonIndexed() : head, 1)];
  if (detail) {
    for (const [side, id] of [[-1, 2], [1, 3]]) {
      const arm = new THREE.BoxGeometry(0.1, 0.46, 0.1);
      arm.translate(side * 0.28, 0.63, 0);
      list.push(tag(arm.toNonIndexed(), id));
    }
    const scarf = new THREE.BoxGeometry(0.72, 0.13, 0.04);
    scarf.translate(0, 1.42, 0.04);
    list.push(tag(scarf.toNonIndexed(), 4));
  }
  const geo = mergeGeometries(list);
  const part = new Float32Array(geo.attributes.position.count);
  let o = 0;
  for (const g of list) { part.set(g.userData.part, o); o += g.userData.part.length; }
  geo.setAttribute('part', new THREE.BufferAttribute(part, 1));
  return geo;
}

export class Crowd {
  constructor(scene, renderer, stadium, equipes) {
    Object.assign(this, { scene, renderer, stadium });
    this.group = new THREE.Group();
    scene.add(this.group);
    this.uniforms = {
      time: { value: 0 }, ex0: { value: 0.15 }, ex1: { value: 0.15 }, olaPos: { value: 0 }, olaAmp: { value: 0 },
      ambient: { value: 0.62 }, sun: { value: 0.55 },
    };
    this.quality = '';
    this.habiller(equipes);
  }

  habiller(equipes) {
    this.equipes = equipes;
    this.tribunes = equipes.map((e) => e.tribunes);
    this.material?.dispose();
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT(this.tribunes.map((t) => t.echarpe)), fragmentShader: FRAG, uniforms: this.uniforms });
    this.tifoTarget = [0, 0];
    this.tifoShow = [0, 0];
  }

  // Une nouvelle affiche : les mêmes places, d'autres maillots, drapeaux et bâches.
  equiper(equipes) {
    this.habiller(equipes);
    const q = this.quality;
    this.quality = '';
    this.build(q);
    if (this.gens) this.auBord();
  }

  // Rend à la carte graphique tout ce que porte un groupe ; les matières communes au public restent.
  vider(groupe) {
    for (const child of [...groupe.children]) {
      groupe.remove(child);
      child.traverse((o) => {
        o.geometry?.dispose();
        if (o.isInstancedMesh) o.dispose();
        const m = o.material;
        if (!m || m === this.material || m === this.gens?.matImage || this.gens?.mats.includes(m)) return;
        (m.map ?? m.uniforms?.map?.value)?.dispose();
        m.dispose();
      });
    }
  }

  // Les vrais personnages arrivent après le premier affichage ; d'ici là, et sans eux, des silhouettes.
  async charger() {
    const donnees = await chargerPublic();
    this.gens = new Public(this.renderer, donnees, this.uniforms);
    const q = this.quality;
    this.quality = '';
    this.build(q);
    this.auBord();
  }

  // Autour de la pelouse : photographes, stadiers, remplaçants (qui se lèvent aux buts) et entraîneurs.
  auBord() {
    const rng = new Rng(9), col = new THREE.Color(), rgb = (h, k = 1) => { col.set(h).multiplyScalar(k); return [col.r, col.g, col.b]; }, p = {}, liste = [];
    const ajouter = (x, z, nx, nz, genre, sorte, ton, camp, peaux) => liste.push({ x, y: 0, z, nx, nz, genre, sorte, camp, angle: 0, hasard: rng.next(), taille: rng.range(0.97, 1.05), ton: rgb(ton), peau: rgb(peaux[rng.int(peaux.length)]) });
    // Photographes : jamais deux fois la même personne à moins de quatre places, ni deux fois la même veste de suite.
    const QUI = [15, 6, 3, 10, 5, 1, 8, 11, 9, 14], VESTES = [0x33373f, 0x2c62a8, 0x6b4a34, 0x1d2126, 0x4d5a3a, 0x8a2f33, 0x5f6672];
    this.stadium.photographers.forEach((f, i) => ajouter(f.x, f.z, -Math.sign(f.x), 0, QUI[i % QUI.length], 2 + POSE.PHOTO, VESTES[(i * 3) % VESTES.length], 0, PEAUX[i % 3 ? 1 : 0]));
    const photographes = liste.filter((q) => q.genre !== 15);
    for (let i = 0; i < 44; i++) {
      ringPoint(-1.25, (i + 0.5) / 44, p);
      if (!isNearSide(p) && Math.abs(p.x) > 19) ajouter(p.x, p.z, -p.nx, -p.nz, 12 + (i % 2), 2 + POSE.DEBOUT, 0xd9ea2c, 0, PEAUX[i % 3 ? 1 : 0]);
    }
    const BANC = [4, 9, 7, 10, 6, 8, 11];
    for (let i = 0; i < 16; i++) {
      const camp = i < 8 ? 0 : 1, k = i % 8, cote = camp ? 1 : -1, z = -HALF_W - 6.4, { banc, peaux } = this.tribunes[camp];
      if (k === 7) ajouter(cote * 6.6, z + 1.6, 0, 1, 14, 2 + POSE.DEBOUT, 0x24272e, camp, peaux);
      else ajouter(cote * 12 - 3.6 + k * 1.1, z - 0.42, 0, 1, BANC[(k + camp * 3) % 7], 0, banc.haut, camp, peaux);
    }
    if (this.bord) { this.vider(this.bord); this.bord.removeFromParent(); }
    this.bord = this.gens.corps(liste);
    this.bord.add(this.gens.materiel(photographes));
    this.scene.add(this.bord);
    this.stadium.figurants.forEach((o) => { o.visible = false; });
  }

  // Pose les vraies personnes sur leurs sièges : images par secteur, premiers rangs aussi en 3D.
  asseoir(sieges, rng) {
    const col = new THREE.Color(), rgb = (h, k = 1) => { col.set(h).multiplyScalar(k); return [col.r, col.g, col.b]; };
    this.secteurs = [];
    const cases = Array.from({ length: SECTEURS }, () => [[[], []], [[], []]]);        // secteur → proche/loin de la caméra → bord/reste
    // Jamais la même personne à moins de trois places, ni juste devant ou derrière.
    const grille = new Map(), cle = (x, z) => Math.floor(x / 2.1) * 1000 + Math.floor(z / 2.1);
    const choisir = (s) => {
      const pris = new Set();
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const v of grille.get(cle(s.x + a * 2.1, s.z + b * 2.1)) ?? []) {
        const ecart = Math.abs(v.rang - s.rang);
        if (ecart < 2 && Math.hypot(v.x - s.x, v.z - s.z) < (ecart ? 1.3 : 2.05)) pris.add(v.genre);
      }
      let g = rng.int(SPECTATEURS);
      for (let n = 0; pris.has(g) && n < SPECTATEURS; n++) g = (g + 5) % SPECTATEURS;
      const k = cle(s.x, s.z);
      if (!grille.has(k)) grille.set(k, []);
      grille.get(k).push({ x: s.x, z: s.z, rang: s.rang, genre: g });
      return g;
    };
    for (const s of sieges) {
      const virage = Math.abs(s.nx) > 0.9 && s.rang < 13;
      const supporter = rng.chance(virage ? 0.94 : 0.78), { peaux, hauts: tons } = this.tribunes[s.side];
      const personne = {
        x: s.x, y: s.y + 0.18, z: s.z, nx: s.nx, nz: s.nz, angle: s.angle, camp: s.side, sorte: virage && supporter ? 1 : 0, hasard: rng.next(),
        genre: choisir(s), taille: rng.range(0.93, 1.05),
        ton: rgb(supporter ? tons[rng.int(tons.length)] : VILLE[rng.int(VILLE.length)], rng.range(0.75, 1)), peau: rgb(peaux[rng.int(peaux.length)], rng.range(0.85, 1.15)),
      };
      cases[Math.floor(((s.angle + Math.PI) / (Math.PI * 2)) * SECTEURS) % SECTEURS][s.pres ? 0 : 1][s.rang < RANGS_3D ? 0 : 1].push(personne);
    }
    let total = 0;
    for (const secteur of cases) {
      secteur.forEach(([bord, reste], k) => {
        if (reste.length) { const m = this.gens.images(reste); m.userData.near = k === 0; this.group.add(m); this.meshes.push(m); }
        if (bord.length) {
          const m = this.gens.images(bord), pres = this.quality === 'low' ? null : this.gens.corps(bord);
          m.userData.near = k === 0;
          this.group.add(m); this.meshes.push(m);
          if (pres) { pres.visible = false; this.group.add(pres); this.secteurs.push({ m, pres, near: k === 0, points: bord.filter((_, i) => i % 12 === 0) }); }
        }
        total += bord.length + reste.length;
      });
    }
    return total;
  }

  build(quality) {
    if (quality === this.quality) return;
    this.quality = quality;
    this.secteurs = [];
    this.vider(this.group);
    const rng = new Rng(2024);
    const spacing = quality === 'low' ? 1.15 : quality === 'medium' ? 0.78 : 0.64;
    const SECTORS = 12;
    const buckets = [], sieges = [];
    for (let i = 0; i < SECTORS; i++) buckets.push({ near: [], far: [] });
    const p = {};
    for (const tier of TIERS) {
      for (let r = 0; r < tier.rows; r++) {
        const off = tier.offset + r * tier.depth + tier.depth * 0.45;
        const y = tier.y + r * tier.rise - 0.18;
        ringPoint(off, 0, p);
        const count = Math.floor(p.len / spacing);
        for (let i = 0; i < count; i++) {
          const s = (i + rng.range(-0.15, 0.15)) / count;
          ringPoint(off, s, p);
          // Allées d'accès et quelques sièges vides.
          if ((s * 24) % 1 < 0.035 || rng.chance(0.035)) continue;
          const angle = Math.atan2(p.z, p.x);
          const sector = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * SECTORS) % SECTORS;
          const side = p.x < rng.range(-7, 7) ? 0 : 1;
          const siege = { x: p.x, y, z: p.z, nx: p.nx, nz: p.nz, side, angle, rang: tier === TIERS[0] ? r : 13 + r, pres: isNearSide(p) };
          buckets[sector][siege.pres ? 'near' : 'far'].push(siege); sieges.push(siege);
        }
      }
    }
    const geo = personGeometry(quality !== 'low');
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    this.seats = [[], []];
    this.meshes = [];
    let total = 0;
    if (this.gens) {
      total = this.asseoir(sieges, new Rng(77));
      for (const s of sieges) if (!s.pres && rng.chance(0.011)) this.seats[s.side].push(s);
    }
    for (const bucket of this.gens ? [] : buckets) {
      for (const where of ['far', 'near']) {
        const list = bucket[where];
        if (!list.length) continue;
        const g = geo.clone();
        const data = new Float32Array(list.length * 4);
        const color = new Float32Array(list.length * 3);
        const skin = new Float32Array(list.length * 3);
        const mesh = new THREE.InstancedMesh(g, this.material, list.length);
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          q.setFromAxisAngle(up, Math.atan2(s.nx, s.nz));
          v.set(s.x, s.y, s.z);
          const h = rng.range(0.9, 1.08);
          sc.set(h, h, h);
          mesh.setMatrixAt(i, m.compose(v, q, sc));
          data[i * 4] = rng.next(); data[i * 4 + 1] = s.side; data[i * 4 + 2] = rng.chance(0.22) ? 1 : 0; data[i * 4 + 3] = s.angle;
          const { hauts: palette, peaux: skins } = this.tribunes[s.side];
          col.set(palette[rng.int(palette.length)]).multiplyScalar(rng.range(0.8, 1.05));
          color.set([col.r, col.g, col.b], i * 3);
          col.set(skins[rng.int(skins.length)]);
          skin.set([col.r, col.g, col.b], i * 3);
          if (where === 'far' && rng.chance(0.011)) this.seats[s.side].push(s);
        }
        g.setAttribute('iData', new THREE.InstancedBufferAttribute(data, 4));
        g.setAttribute('iColor', new THREE.InstancedBufferAttribute(color, 3));
        g.setAttribute('iSkin', new THREE.InstancedBufferAttribute(skin, 3));
        mesh.computeBoundingSphere();
        mesh.userData.near = where === 'near';
        this.group.add(mesh);
        this.meshes.push(mesh);
        total += list.length;
      }
    }
    this.count = total;
    this.buildFlags(rng);
    this.buildTifos();
    this.buildFlashes(rng);
  }

  buildFlags(rng) {
    const geo = new THREE.PlaneGeometry(1.5, 1, 10, 4);
    geo.translate(0.75, 2.2, 0);
    const pole = new THREE.BoxGeometry(0.05, 1.9, 0.05);
    pole.translate(0, 1.75, 0);
    this.flagMeshes = [];
    for (let side = 0; side < 2; side++) {
      const list = this.seats[side];
      const tex = canvasTexture(flagCanvas(this.equipes[side].drapeau), 4);
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: tex }, time: this.uniforms.time, ex: side === 0 ? this.uniforms.ex0 : this.uniforms.ex1, ambient: this.uniforms.ambient },
        side: THREE.DoubleSide,
        vertexShader: `
          uniform float time, ex;
          varying vec2 vUv;
          varying float vShade;
          void main() {
            vUv = uv;
            float phase = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 1.3;
            vec3 p = position;
            float w = p.x / 1.5;
            float wave = sin(p.x * 4.2 - time * (5.0 + ex * 5.0) + phase);
            p.z += wave * 0.22 * w;
            p.y += sin(time * (1.5 + ex * 3.0) + phase) * (0.1 + ex * 0.35) + ex * 0.5;
            p.x += sin(time * 2.0 + phase) * ex * 0.35;
            vShade = 0.85 + 0.25 * cos(p.x * 4.2 - time * (5.0 + ex * 5.0) + phase) * w;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D map;
          uniform float ambient;
          varying vec2 vUv;
          varying float vShade;
          void main() {
            vec4 c = texture2D(map, vUv);
            gl_FragColor = vec4(c.rgb * vShade * (0.55 + ambient * 0.7), 1.0);
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const poles = new THREE.InstancedMesh(pole, new THREE.MeshBasicMaterial({ color: 0x8a8f99 }), list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
      const up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < list.length; i++) {
        const seat = list[i];
        q.setFromAxisAngle(up, Math.atan2(seat.nx, seat.nz) + rng.range(-0.3, 0.3));
        v.set(seat.x, seat.y, seat.z);
        const k = rng.range(0.85, 1.35);
        s.set(k, k, k);
        m.compose(v, q, s);
        mesh.setMatrixAt(i, m);
        poles.setMatrixAt(i, m);
      }
      mesh.frustumCulled = false; poles.frustumCulled = false;
      this.group.add(mesh, poles);
    }
  }

  buildTifos() {
    const tier = TIERS[1];
    const lower = tier.offset + 1, upper = tier.offset + tier.rows * tier.depth - 1;
    const slope = Math.atan2(tier.rows * tier.rise, tier.rows * tier.depth);
    const height = Math.hypot(upper - lower, (tier.rows - 2) * tier.rise);
    const p = {};
    this.tifos = [];
    // Deux grandes bâches sur la tribune d'en face, une par camp.
    for (let side = 0; side < 2; side++) {
      const tex = tifoTexture(this.equipes[side]);
      const geo = new THREE.PlaneGeometry(30, height);
      geo.translate(0, height / 2, 0);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0 }));
      ringPoint(lower, 0, p);
      mesh.position.set(side === 0 ? -20 : 20, tier.y + 2.7, p.z + 0.2);   // au-dessus des têtes
      mesh.rotation.x = -(Math.PI / 2 - slope);
      mesh.visible = false;
      this.group.add(mesh);
      this.tifos.push(mesh);
    }
  }

  buildFlashes(rng) {
    const n = 700;
    const pos = new Float32Array(n * 3), phase = new Float32Array(n);
    const p = {};
    for (let i = 0; i < n; i++) {
      const tier = TIERS[rng.int(2)];
      const r = rng.int(tier.rows);
      do { ringPoint(tier.offset + r * tier.depth + 0.3, rng.next(), p); } while (isNearSide(p));
      pos.set([p.x, tier.y + r * tier.rise + 1.1, p.z], i * 3);
      phase[i] = rng.next();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    this.flashUniforms = { time: this.uniforms.time, rate: { value: 0.01 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.flashUniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float phase;
        uniform float time, rate;
        varying float vOn;
        void main() {
          float cycle = floor(time * 11.0 + phase * 97.0);
          float h = fract(sin(cycle * 12.9898 + phase * 78.233) * 43758.5453);
          vOn = step(1.0 - rate, h);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = vOn * 420.0 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vOn;
        void main() {
          if (vOn < 0.5) discard;
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(1.0, 1.0, 0.97, max(0.0, 1.0 - d));
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.group.add(pts);
  }

  setLight(night, wet) {
    this.uniforms.ambient.value = night ? 0.27 : wet ? 0.55 : 0.68;
    this.uniforms.sun.value = night ? 0.34 : wet ? 0.35 : 0.55;
  }

  showTifo(side, seconds) { this.tifoTarget[side] = seconds; }

  update(dt, mood, camera) {
    const u = this.uniforms;
    u.time.value = (u.time.value + dt) % 3600;
    u.ex0.value += (mood.ex0 - u.ex0.value) * Math.min(1, dt * 4);
    u.ex1.value += (mood.ex1 - u.ex1.value) * Math.min(1, dt * 4);
    if (u.chant) {                                   // le virage suit le chant qu'on entend, au temps près
      for (let s = 0; s < 2; s++) {
        const c = this.chants?.[s], k = s ? 'y' : 'x';
        u.chant.value[k] = c?.force > 0 ? 1 : 0;
        if (c) u.temps.value[k] = c.mesure;
      }
    }
    u.olaAmp.value += ((mood.ola ? 1 : 0) - u.olaAmp.value) * Math.min(1, dt * 2);
    u.olaPos.value = (u.olaPos.value + dt * 1.25) % (Math.PI * 2);
    if (this.flashUniforms) this.flashUniforms.rate.value = mood.flash;
    const nearVisible = camera.position.z < HALF_W + 9;
    for (let i = 0; i < this.meshes.length; i++) if (this.meshes[i].userData.near) this.meshes[i].visible = nearVisible;
    for (const s of this.secteurs) {
      const c = camera.position, seuil = s.pres.visible ? PRES + 4 : PRES;
      const proche = (!s.near || nearVisible) && s.points.some((p) => Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) < seuil);
      s.pres.visible = proche;
      s.m.visible = !proche && (!s.near || nearVisible);
    }
    for (let side = 0; side < 2; side++) {
      const mesh = this.tifos[side];
      if (this.tifoTarget[side] > 0) this.tifoTarget[side] -= dt;
      const goal = this.tifoTarget[side] > 0 ? 1 : 0;
      this.tifoShow[side] += (goal - this.tifoShow[side]) * Math.min(1, dt * 2.5);
      mesh.visible = this.tifoShow[side] > 0.02;
      mesh.material.opacity = this.tifoShow[side];
      mesh.scale.y = 0.15 + 0.85 * this.tifoShow[side];
    }
  }
}
