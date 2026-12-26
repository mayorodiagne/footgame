// Stade fermé : pelouse, buts et filets déformables, panneaux, bancs, photographes,
// tribunes à deux niveaux, toit, projecteurs et écrans géants.
import * as THREE from '../../vendor/three.module.js';
import { HALF_L, HALF_W, GOAL_HALF_W, GOAL_H, GOAL_DEPTH, POST_R } from '../sim/constants.js';
import { materiauPelouse, toileFilet, materiauFilet } from './pelouse.js';
import { adTexture, radialTexture, canvas, canvasTexture, drawFlag } from './textures.js';
import { mergeGeometries } from './players.js';

export const TIERS = [
  { offset: 0, y: 1.1, rows: 13, depth: 0.85, rise: 0.52 },
  { offset: 13.2, y: 11.6, rows: 13, depth: 0.82, rise: 0.74 },
];
const BASE_X = HALF_L + 8.5, BASE_Z = HALF_W + 8.5, CORNER = 11;

// Point sur le contour arrondi d'un anneau de tribune. s ∈ [0,1).
export function ringPoint(offset, s, out) {
  const hx = BASE_X + offset, hz = BASE_Z + offset, r = CORNER + offset;
  const sx = hx - r, sz = hz - r;
  const arc = (Math.PI / 2) * r;
  const seg = [2 * sx, arc, 2 * sz, arc, 2 * sx, arc, 2 * sz, arc];
  const total = 4 * sx + 4 * sz + 4 * arc;
  let d = (((s % 1) + 1) % 1) * total;
  let i = 0;
  while (d > seg[i]) { d -= seg[i]; i++; }
  const t = d / seg[i];
  const corner = (cx, cz, a0) => {
    const a = a0 + t * (Math.PI / 2);
    out.x = cx + Math.cos(a) * r; out.z = cz + Math.sin(a) * r;
    out.nx = -Math.cos(a); out.nz = -Math.sin(a);
  };
  // Départ : tribune du fond (z négatif), de gauche à droite.
  if (i === 0) { out.x = -sx + 2 * sx * t; out.z = -hz; out.nx = 0; out.nz = 1; }
  else if (i === 1) corner(sx, -sz, -Math.PI / 2);
  else if (i === 2) { out.x = hx; out.z = -sz + 2 * sz * t; out.nx = -1; out.nz = 0; }
  else if (i === 3) corner(sx, sz, 0);
  else if (i === 4) { out.x = sx - 2 * sx * t; out.z = hz; out.nx = 0; out.nz = -1; }
  else if (i === 5) corner(-sx, sz, Math.PI / 2);
  else if (i === 6) { out.x = -hx; out.z = sz - 2 * sz * t; out.nx = 1; out.nz = 0; }
  else corner(-sx, -sz, Math.PI);
  out.len = total;
  return out;
}

// Le côté proche de la caméra (z positif) est séparé pour pouvoir être masqué.
export const isNearSide = (p) => p.z > HALF_W + 6 && Math.abs(p.x) < BASE_X + 8;

function ringStrip(offsetA, yA, offsetB, yB, color, filter) {
  const N = 220;
  const pos = [], nor = [], col = [];
  const a = {}, b = {}, c = {}, d = {};
  const col3 = new THREE.Color(color);
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    ringPoint(offsetA, i / N, a); ringPoint(offsetA, (i + 1) / N, b);
    ringPoint(offsetB, i / N, c); ringPoint(offsetB, (i + 1) / N, d);
    if (filter && !filter(a)) continue;
    va.set(a.x, yA, a.z); vb.set(b.x, yA, b.z); vc.set(c.x, yB, c.z);
    n.subVectors(vb, va).cross(vc.sub(va)).normalize();
    if (n.y < 0) n.negate();
    if (yA === yB) n.set(0, 1, 0);
    else if (offsetA === offsetB) n.set(a.nx, 0, a.nz);
    const quad = [a, yA, b, yA, d, yB, a, yA, d, yB, c, yB];
    for (let k = 0; k < 6; k++) {
      pos.push(quad[k * 2].x, quad[k * 2 + 1], quad[k * 2].z);
      nor.push(n.x, n.y, n.z);
      col.push(col3.r, col3.g, col3.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function mergeColored(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o);
    nor.set(g.attributes.normal.array, o);
    col.set(g.attributes.color.array, o);
    o += g.attributes.position.array.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

export class Stadium {
  constructor(scene, equipes) {
    this.equipes = equipes;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.near = new THREE.Group();
    this.group.add(this.near);
    this.night = false;
    this.wet = false;
    this.buildGround();
    this.buildStands();
    this.buildGoals();
    this.buildBoards();
    this.buildBenches();
    this.buildPhotographers();
    this.buildScreens();
    this.buildLights();
  }

  buildGround() {
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(420, 340), new THREE.MeshLambertMaterial({ color: 0x23502a }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.03;
    this.group.add(apron);
    this.pitchMat = materiauPelouse();
    this.pitch = new THREE.Mesh(new THREE.PlaneGeometry((HALF_L + 8.4) * 2, (HALF_W + 8.4) * 2), this.pitchMat);
    this.pitch.rotation.x = -Math.PI / 2;
    this.pitch.receiveShadow = true;
    this.group.add(this.pitch);
    // Drapeaux de corner.
    const poles = [], flags = [];
    for (const x of [-HALF_L, HALF_L]) {
      for (const z of [-HALF_W, HALF_W]) {
        const pole = new THREE.CylinderGeometry(0.025, 0.025, 1.5, 6);
        pole.translate(x, 0.75, z);
        poles.push(pole);
        const fl = new THREE.PlaneGeometry(0.4, 0.28);
        fl.translate(x - Math.sign(x) * 0.2, 1.36, z);
        flags.push(fl);
      }
    }
    this.group.add(new THREE.Mesh(mergeGeometries(poles), new THREE.MeshLambertMaterial({ color: 0xeeeeee })));
    this.group.add(new THREE.Mesh(mergeGeometries(flags), new THREE.MeshBasicMaterial({ color: 0xff5a1f, side: THREE.DoubleSide })));
  }

  setWeather(wet, night) {
    this.wet = wet; this.night = night;
    const u = this.pitchMat.userData.uniformes;
    u.mouille.value = wet ? 1 : 0; u.lampes.value = night ? 1 : 0;
    u.versSoleil.value.set(night ? -30 : 30, night ? 45 : 60, night ? 30 : 25).normalize();
    u.ciel.value.set(night ? 0xdfe8ff : 0x9fb4c6);
    this.matFilet.uniforms.jour.value = night ? 0.85 : 1;
    this.glows.visible = night;
    this.standsMat.color.set(night ? 0x6d778f : 0xffffff);
    this.lampMat.color.set(night ? 0xfffbe8 : 0x9aa4ad);
  }

  buildStands() {
    const main = [], near = [], walls = [], nearWalls = [];
    const split = (ya, oa, yb, ob, color, mainList, nearList) => {
      mainList.push(ringStrip(oa, ya, ob, yb, color, (p) => !isNearSide(p)));
      nearList.push(ringStrip(oa, ya, ob, yb, color, isNearSide));
    };
    for (let t = 0; t < TIERS.length; t++) {
      const tier = TIERS[t];
      for (let r = 0; r < tier.rows; r++) {
        const o = tier.offset + r * tier.depth, y = tier.y + r * tier.rise;
        const tread = r % 2 ? 0x4a5160 : 0x434a59;
        split(y, o, y, o + tier.depth, tread, main, near);
        split(y, o + tier.depth, y + tier.rise, o + tier.depth, 0x2e3441, main, near);
      }
      // Mur d'enceinte sous le niveau, avec bandeau.
      const base = t === 0 ? 0 : 8.4;
      split(base, tier.offset - 0.05, tier.y, tier.offset - 0.05, t === 0 ? 0x27344f : 0x262d3b, walls, nearWalls);
      split(tier.y - 0.55, tier.offset - 0.12, tier.y - 0.2, tier.offset - 0.12, 0x2f7de1, walls, nearWalls);
    }
    const top = TIERS[1].offset + TIERS[1].rows * TIERS[1].depth;
    const topY = TIERS[1].y + TIERS[1].rows * TIERS[1].rise;
    split(0, top + 0.3, topY + 5, top + 0.3, 0x2a3140, walls, nearWalls);
    // Toit en porte-à-faux.
    split(topY + 5.6, top + 1, topY + 3.6, top - 9, 0x3a4252, walls, nearWalls);
    split(topY + 3.2, top - 9, topY + 3.7, top - 9, 0xd7dde8, walls, nearWalls);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.standsMat = mat;
    this.group.add(new THREE.Mesh(mergeColored([...main, ...walls]), mat));
    this.near.add(new THREE.Mesh(mergeColored([...near, ...nearWalls]), mat));
    this.roofY = topY + 3.4;
    this.roofOffset = top - 9;
  }

  buildGoals() {
    this.nets = [];
    this.matFilet = materiauFilet();
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x333333 });
    for (const side of [-1, 1]) {
      const gx = side * HALF_L;
      const parts = [];
      for (const z of [-GOAL_HALF_W - POST_R, GOAL_HALF_W + POST_R]) {
        const post = new THREE.CylinderGeometry(POST_R, POST_R, GOAL_H + POST_R, 10);
        post.translate(gx, (GOAL_H + POST_R) / 2, z);
        parts.push(post);
        const stay = new THREE.CylinderGeometry(0.02, 0.02, GOAL_DEPTH, 5);
        stay.rotateZ(Math.PI / 2);
        stay.translate(gx + side * GOAL_DEPTH / 2, GOAL_H + POST_R, z);
        parts.push(stay);
        const back = new THREE.CylinderGeometry(0.025, 0.025, GOAL_H + POST_R, 5);
        back.translate(gx + side * GOAL_DEPTH, (GOAL_H + POST_R) / 2, z);
        parts.push(back);
      }
      const bar = new THREE.CylinderGeometry(POST_R, POST_R, GOAL_HALF_W * 2 + POST_R * 4, 10);
      bar.rotateX(Math.PI / 2);
      bar.translate(gx, GOAL_H + POST_R, 0);
      parts.push(bar);
      this.group.add(new THREE.Mesh(mergeGeometries(parts), white));
      this.nets.push(this.buildNet(side));
    }
  }

  buildNet(side) {
    const geo = toileFilet(side), toile = new THREE.Mesh(geo, this.matFilet);
    toile.frustumCulled = false; toile.renderOrder = 2;
    this.group.add(toile);
    return { side, geo, rest: geo.attributes.position.array.slice(), t: 9, x: 0, y: 0, z: 0, power: 0, seq: 0, dirty: false };
  }

  netImpact(hit) {
    const net = this.nets[hit.side < 0 ? 0 : 1];
    net.t = 0; net.x = hit.x; net.y = hit.y; net.z = hit.z;
    net.power = Math.min(0.75, hit.power * 0.035);
  }

  updateNets(dt) {
    for (const net of this.nets) {
      if (net.t > 1.6) {
        if (net.dirty) { net.geo.attributes.position.array.set(net.rest); net.geo.attributes.position.needsUpdate = true; net.dirty = false; }
        continue;
      }
      net.t += dt;
      const a = net.geo.attributes.position.array, rest = net.rest;
      const amp = net.power * Math.exp(-net.t * 3) * Math.cos(net.t * 16);
      for (let i = 0; i < a.length; i += 3) {
        const x = rest[i], y = rest[i + 1], z = rest[i + 2];
        const d2 = (x - net.x) ** 2 + (y - net.y) ** 2 + (z - net.z) ** 2;
        const w = Math.abs(x - net.side * HALF_L) < 0.05 ? 0 : amp * Math.exp(-d2 / 1.6);
        a[i] = x + net.side * w;
        a[i + 1] = y + (Math.abs(y - (GOAL_H + POST_R)) < 0.05 ? w * 0.4 : 0);
        a[i + 2] = z + (Math.abs(Math.abs(z) - (GOAL_HALF_W + POST_R)) < 0.05 ? w * 0.4 * Math.sign(z) : 0);
      }
      net.geo.attributes.position.needsUpdate = true;
      net.dirty = true;
    }
  }

  buildBoards() {
    this.ads = [adTexture(0), adTexture(4)];
    const board = (len, h, tex, repeat) => {
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(repeat, 1);
      t.wrapS = THREE.RepeatWrapping;
      this.scrolling.push(t);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshBasicMaterial({ map: t }));
      m.position.y = h / 2;
      this.group.add(m);
      return m;
    };
    this.scrolling = [];
    const far = board(96, 1.05, this.ads[0], 1.5);
    far.position.z = -HALF_W - 4.4;
    for (const s of [-1, 1]) {
      for (const z of [-22, 22]) {
        const b = board(30, 1.0, this.ads[1], 0.5);
        b.position.x = s * (HALF_L + 5.4);
        b.position.z = z;
        b.rotation.y = -s * Math.PI / 2;
      }
    }
    const near = board(96, 0.55, this.ads[1], 1.5);
    near.position.z = HALF_W + 4.4;
    near.rotation.y = Math.PI;
  }

  buildBenches() {
    const shell = [], roof = [];
    const z = -HALF_W - 6.4;
    for (const x of [-12, 12]) {
      const back = new THREE.BoxGeometry(9, 1.7, 0.15);
      back.translate(x, 0.85, z - 0.8);
      shell.push(back);
      const seat = new THREE.BoxGeometry(8.6, 0.18, 0.6);
      seat.translate(x, 0.45, z - 0.4);
      shell.push(seat);
      const top = new THREE.BoxGeometry(9.2, 0.1, 1.9);
      top.translate(x, 1.85, z - 0.1);
      roof.push(top);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(shell), new THREE.MeshLambertMaterial({ color: 0x1d2b45 })));
    this.group.add(new THREE.Mesh(mergeGeometries(roof), new THREE.MeshLambertMaterial({ color: 0x9fc7ff, transparent: true, opacity: 0.4 })));
    // Remplaçants et staff.
    const body = new THREE.CapsuleGeometry(0.24, 0.5, 2, 6);
    body.translate(0, 0.9, 0);
    const head = new THREE.SphereGeometry(0.14, 8, 6);
    head.translate(0, 1.5, 0);
    const n = 16;
    const bodies = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial(), n);
    const heads = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial(), n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const camp = i < 8 ? 0 : 1;
      const coach = i % 8 === 7;
      const x = (camp ? 12 : -12) + (coach ? (camp ? -5.4 : 5.4) : -3.6 + (i % 8) * 1.1);
      m.makeTranslation(x, coach ? 0 : -0.3, coach ? z + 1.6 : z - 0.35);
      bodies.setMatrixAt(i, m); heads.setMatrixAt(i, m);
    }
    this.group.add(bodies, heads);
    this.figurants = [bodies, heads];               // remplacés par de vrais personnages dès qu'ils sont chargés
    this.vetirBancs();
  }

  vetirBancs() {
    const [bodies, heads] = this.figurants, c = new THREE.Color();
    for (let i = 0; i < 16; i++) {
      const { banc } = this.equipes[i < 8 ? 0 : 1].tribunes;
      bodies.setColorAt(i, c.set(i % 8 === 7 ? 0x20242c : banc.haut));
      heads.setColorAt(i, c.set(banc.peaux[(i % 8) % banc.peaux.length]));
    }
    bodies.instanceColor.needsUpdate = heads.instanceColor.needsUpdate = true;
  }

  equiper(equipes) { this.equipes = equipes; this.vetirBancs(); this.screenKey = ''; }

  buildPhotographers() {
    const vest = new THREE.BoxGeometry(0.45, 0.55, 0.4);
    vest.translate(0, 0.55, 0);
    const head = new THREE.SphereGeometry(0.14, 8, 6);
    head.translate(0, 1.0, 0);
    const cam = new THREE.BoxGeometry(0.4, 0.18, 0.18);
    cam.translate(0.3, 0.88, 0);
    const n = 24;
    const meshes = [
      new THREE.InstancedMesh(vest, new THREE.MeshLambertMaterial({ color: 0xc8e63c }), n),
      new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial({ color: 0xc99574 }), n),
      new THREE.InstancedMesh(cam, new THREE.MeshLambertMaterial({ color: 0x14161a }), n),
    ];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    this.photographers = [];
    for (let i = 0; i < n; i++) {
      const side = i < n / 2 ? -1 : 1;
      const k = i % (n / 2);
      const z = (k < 6 ? -1 : 1) * (6 + (k % 6) * 1.5);
      v.set(side * (HALF_L + 3.6), 0, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), side > 0 ? Math.PI : 0);
      m.compose(v, q, s);
      for (const mesh of meshes) mesh.setMatrixAt(i, m);
      this.photographers.push({ x: v.x + -side * 0.4, y: 0.9, z });
    }
    this.group.add(...meshes);
    this.figurants.push(...meshes);
  }

  buildScreens() {
    this.screenCanvas = canvas(512, 256);
    this.screenTex = canvasTexture(this.screenCanvas, 4);
    const mat = new THREE.MeshBasicMaterial({ map: this.screenTex });
    const frame = new THREE.MeshLambertMaterial({ color: 0x0a0d13 });
    for (const [x, z, ry] of [[-HALF_L - 22.4, -14, Math.PI / 2], [HALF_L + 22.4, -14, -Math.PI / 2]]) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(17, 8.5), mat);
      screen.position.set(x, 18.5, z);
      screen.rotation.y = ry;
      this.group.add(screen);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 9.3, 17.8), frame);
      back.position.set(x + Math.sign(x) * 0.35, 18.5, z);
      this.group.add(back);
    }
    this.screenKey = '';
  }

  updateScreen(info) {
    const key = `${info.s0}|${info.s1}|${info.clock}|${info.banner}`;
    if (key === this.screenKey) return;
    this.screenKey = key;
    const g = this.screenCanvas.getContext('2d');
    g.fillStyle = '#071022'; g.fillRect(0, 0, 512, 256);
    const [a, b] = this.equipes;
    drawFlag(g, a.drapeau, 30, 46, 96, 64);
    drawFlag(g, b.drapeau, 386, 46, 96, 64);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.font = 'bold 92px Arial, sans-serif';
    g.fillText(`${info.s0} - ${info.s1}`, 256, 82);
    g.font = 'bold 30px Arial, sans-serif';
    g.fillText(a.nom.toUpperCase(), 80, 142, 150);
    g.fillText(b.nom.toUpperCase(), 432, 142, 150);
    g.font = 'bold 56px Arial, sans-serif';
    g.fillStyle = info.banner ? '#ffd400' : '#7ee0ff';
    g.fillText(info.banner || info.clock, 256, 205, 480);
    this.screenTex.needsUpdate = true;
  }

  buildLights() {
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xfffbe8 });
    const lamps = [];
    const p = {};
    const y = this.roofY, off = this.roofOffset;
    for (let i = 0; i < 64; i++) {
      ringPoint(off - 0.1, i / 64, p);
      if (isNearSide(p)) continue;
      const lamp = new THREE.BoxGeometry(2.4, 0.5, 0.25);
      lamp.rotateY(Math.atan2(p.nx, p.nz));
      lamp.translate(p.x, y - 0.55, p.z);
      lamps.push(lamp);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(lamps), this.lampMat));
    this.glows = new THREE.Group();
    const tex = radialTexture('rgba(255,250,225,0.95)', 'rgba(255,250,225,0)', 128);
    const mat = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    for (let i = 0; i < 64; i += 4) {
      ringPoint(off - 0.6, i / 64, p);
      if (isNearSide(p)) continue;
      const s = new THREE.Sprite(mat);
      s.position.set(p.x, y - 0.55, p.z);
      s.scale.set(9, 6, 1);
      this.glows.add(s);
    }
    this.group.add(this.glows);
  }

  update(dt, camera) {
    this.near.visible = camera.position.z < HALF_W + 9;
    // Panneaux lumineux : chaque annonce reste entière 7 s, puis glisse d'un cran (un quart de la bande) en 0,9 s.
    this.tPub = (this.tPub ?? 0) + dt;
    const cran = Math.floor(this.tPub / 7.9), e = Math.max(0, Math.min(1, (this.tPub % 7.9 - 7) / 0.9));
    for (const t of this.scrolling) t.offset.x = ((cran + e * e * (3 - 2 * e)) % 4) / 4;
    this.updateNets(dt);
  }
}
