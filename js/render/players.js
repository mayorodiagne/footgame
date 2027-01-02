// Joueurs articulés procéduraux : une géométrie instanciée par segment du corps
// (une quinzaine d'appels de dessin pour les 23 acteurs) et animations calculées.
import * as THREE from '../../vendor/three.module.js';
import { AnimationMachine } from './anim.js';
import { personne } from '../sim/banc.js';
import { buildSquad } from '../sim/teams.js';
import { tenueArbitre } from '../tenues.js';
import { numberTexture, radialTexture } from './textures.js';
import { BALL_AT, N_TOUS, QUATRIEME, SCENE_AT, SORTANT, STRIDE, placeDe } from './snapshot.js';
import { Effectif, chargerEffectif, oublierSauf } from './effectif.js';
import { Humain } from './humain.js';
import { GantsSimples } from './gants.js';

// Hauteur à l'écran (pixels) à partir de laquelle un personnage passe au niveau de détail supérieur.
const SEUILS = [420, 130];

function capsule(r, len, y) {
  const g = new THREE.CapsuleGeometry(r, len, 2, 7);
  g.translate(0, y, 0);
  return g;
}

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

export class PlayerRenderer {
  constructor(scene, equipes) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const mat = () => new THREE.MeshLambertMaterial();
    const torsoGeo = new THREE.CylinderGeometry(0.2, 0.15, 0.52, 9, 1);
    torsoGeo.scale(0.72, 1, 1.12);
    torsoGeo.translate(0, 0.28, 0);
    const shoulders = new THREE.SphereGeometry(0.2, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    shoulders.scale(0.72, 0.45, 1.12);
    shoulders.translate(0, 0.53, 0);
    const pelvis = new THREE.CylinderGeometry(0.15, 0.165, 0.2, 9);
    pelvis.scale(0.8, 1, 1.1);
    const head = new THREE.SphereGeometry(0.125, 12, 9);
    head.scale(1, 1.12, 0.95);
    const nose = box(0.04, 0.04, 0.035, 0.125, -0.005, 0);
    const afro = new THREE.SphereGeometry(0.17, 12, 9);
    afro.translate(-0.015, 0.07, 0);
    const cap0 = new THREE.SphereGeometry(0.129, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.42);
    cap0.scale(1, 1.14, 0.97);
    const cap1 = new THREE.SphereGeometry(0.14, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.46);
    cap1.scale(1.03, 1.16, 1); cap1.translate(-0.006, 0.004, 0);
    const locks = mergeGeometries([cap1.clone(), box(0.09, 0.2, 0.22, -0.1, -0.02, 0)]);
    const mid = mergeGeometries([cap1.clone(), box(0.1, 0.13, 0.25, -0.07, 0.01, 0)]);

    const make = (geo, count = N_TOUS) => {
      const im = new THREE.InstancedMesh(geo, mat(), count);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.group.add(im);
      return im;
    };
    this.parts = {
      pelvis: make(pelvis), torso: make(torsoGeo), yoke: make(shoulders),
      stripe: make(box(0.012, 0.055, 0.3, 0.138, 0.42, 0)),
      band: make(box(0.014, 0.4, 0.035, 0.132, 0.24, 0.13)),
      collar: make(box(0.11, 0.035, 0.14, 0, 0.575, 0)),
      head: make(head), nose: make(nose),
      upperL: make(capsule(0.058, 0.2, -0.13)), upperR: make(capsule(0.058, 0.2, -0.13)),
      foreL: make(capsule(0.042, 0.2, -0.13)), foreR: make(capsule(0.042, 0.2, -0.13)),
      handL: make(new THREE.SphereGeometry(0.05, 7, 5)), handR: make(new THREE.SphereGeometry(0.05, 7, 5)),
      shortL: make(capsule(0.09, 0.14, -0.12)), shortR: make(capsule(0.09, 0.14, -0.12)),
      thighL: make(capsule(0.066, 0.3, -0.24)), thighR: make(capsule(0.066, 0.3, -0.24)),
      shinL: make(capsule(0.056, 0.3, -0.22)), shinR: make(capsule(0.056, 0.3, -0.22)),
      cuffL: make(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 8)), cuffR: make(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 8)),
      bootL: make(box(0.24, 0.085, 0.11, 0.05, 0, 0)), bootR: make(box(0.24, 0.085, 0.11, 0.05, 0, 0)),
    };
    this.hair = [make(cap0), make(cap1), make(afro), make(locks), make(mid)];
    this.gants = new GantsSimples(this.group, mergeGeometries);
    this.hairStyle = new Int8Array(N_TOUS);
    this.height = new Float32Array(N_TOUS);

    this.numbers = [];
    const numGeo = new THREE.PlaneGeometry(0.22, 0.22);
    numGeo.rotateY(-Math.PI / 2);
    for (let i = 0; i < 23; i++) {      // ceux des 22 joueurs, puis celui du joueur qui sort
      const mesh = new THREE.Mesh(numGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.numbers.push(mesh);
    }
    this.card = new THREE.Mesh(box(0.012, 0.13, 0.09), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
    this.card.matrixAutoUpdate = false;
    this.card.visible = false;
    this.group.add(this.card);

    // Le panneau du quatrième arbitre : en rouge le numéro qui sort, en vert celui qui entre.
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    this.ardoise = { pinceau: c.getContext('2d'), image: new THREE.CanvasTexture(c), main: new THREE.Matrix4() };
    this.ardoise.image.colorSpace = THREE.SRGBColorSpace;
    const noir = new THREE.MeshLambertMaterial({ color: 0x15171c });
    this.panneau = new THREE.Mesh(box(0.045, 0.36, 0.68), [new THREE.MeshBasicMaterial({ map: this.ardoise.image }), noir, noir, noir, noir, noir]);
    this.panneau.matrixAutoUpdate = false; this.panneau.visible = false; this.panneau.frustumCulled = false;
    this.group.add(this.panneau);

    // Ombres portées simples (quatre en nocturne, comme sous des projecteurs).
    const shadowTex = radialTexture('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
    const sg = new THREE.PlaneGeometry(1, 1);
    sg.rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }), N_TOUS * 4);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.group.add(this.shadows);
    this.night = false;

    this.m = {
      root: new THREE.Matrix4(), a: new THREE.Matrix4(), b: new THREE.Matrix4(), c: new THREE.Matrix4(),
      torso: new THREE.Matrix4(), t: new THREE.Matrix4(), zero: new THREE.Matrix4().makeScale(0, 0, 0),
    };
    this.v = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.s = new THREE.Vector3(1, 1, 1);
    this.e = new THREE.Euler();
    this.anim = new AnimationMachine(N_TOUS);
    this.pose = null;            // pose de l'acteur en cours de dessin
    this.time = 0;
    // Chargés à part : le match s'affiche sans les attendre, avec les figurines en attendant.
    this.humains = null;
    this.detail = true;          // faux en qualité basse : les figurines suffisent, sauf pour les gardiens (`vrai`)
    this.camera = null; this.pixels = 1080;
    // Qualité basse avec de vrais joueurs (télé) : ceux qui sont hors de l'image ne sont ni animés ni dessinés.
    this.economie = false; this.horsChamp = []; this.vue = new THREE.Matrix4();
    this.arrives = false;        // vrai quand de nouveaux objets attendent d'être envoyés à la carte graphique
    // Un emplacement change de personne en cours de match : `gens` dit qui la figurine montre, `jeu` qui doit s'y trouver.
    this.gens = new Int8Array(22).fill(-1); this.jeu = null; this.sortant = null; this.quatrieme = null; this.manque = new Float32Array(22);
    this.effectif = null; this.arbitre = null; this.partis = []; this.tour = 0; this.echec = false;
    this.equiper(equipes);
  }

  // Une nouvelle affiche : les figurines changent de maillot tout de suite, les personnages détaillés dès que leurs fichiers sont là.
  equiper(equipes) {
    this.equipes = equipes; this.jeu = null;
    for (const h of [this.sortant, this.quatrieme]) if (h) { h.partir(); this.partis.push(h); }
    this.sortant = this.quatrieme = null; this.manque.fill(0);
    this.setTeams();
    const codes = equipes.map((e) => e.code);
    if (this.humains) {
      this.humains.forEach((h, i) => { if (i === 22) h.root.removeFromParent(); else { h.partir(); this.partis.push(h); } });
      this.humains = null;
    }
    this.effectif?.liberer(equipes);
    oublierSauf(codes);
    this.charger();
  }

  charger() {
    const tour = ++this.tour;
    this.echec = false;
    this.humainsPrets = chargerEffectif(this.equipes).then((lot) => {
      if (tour !== this.tour) return false;      // une autre affiche a été choisie entre-temps
      this.effectif ??= new Effectif(lot);
      this.effectif.equiper(lot);
      // L'arbitre reste d'une affiche à l'autre, sauf s'il change de tenue.
      if (this.arbitre && this.arbitre.fiche.tenue !== this.effectif.fiches[22].tenue) { this.arbitre.partir(); this.partis.push(this.arbitre); this.arbitre = null; }
      this.humains = this.effectif.fiches.map((f) => (f.arbitre && this.arbitre) || new Humain(this.effectif, f));
      this.arbitre = this.humains[22];
      for (const h of this.humains) this.group.add(h.root);
      this.arrives = true;
      if (this.jeu) this.placer(this.jeu);
      this.banc();
      return true;
    }).catch((e) => { if (tour === this.tour) { console.warn(`Personnages détaillés indisponibles : ${e.message}`); this.jeterPartis(); this.echec = true; } return false; });
  }

  // Un fichier a manqué : on le redemande, lui seul. Faux s'il ne manquait rien.
  completer() { if (!this.echec) return false; this.charger(); return true; }

  // ---------------------------------------------------------------- Les changements
  // Le banc arrive après tout le reste, sans rien retarder.
  banc() {
    const E = this.effectif, tour = this.tour;
    this.bancPret = E.completer().then(() => E.deplier(E.quatrieme)).then(() => { if (tour === this.tour && this.jeu) this.placer(this.jeu); return !!E.quatrieme; })
      .catch((e) => { console.warn(`Têtes des remplaçants indisponibles : ${e.message}`); return false; });
  }

  /** Il va peut-être entrer : son visage se prépare. */
  annoncer(qui) { const E = this.effectif, f = this.humains && E.ficheDe(qui, 0); if (f) E.deplier(f.tete).catch(() => {}); }

  /** Chacun à sa place : au début d'un match, quand on en reprend un, et après chaque changement. Celui qui sort reste là tant que la scène dure. */
  placer(m) {
    this.jeu = m;
    const s = m.sortant;
    for (const p of m.players) {
      if (this.gens[p.id] !== p.qui) { this.gens[p.id] = p.qui; this.teindre(p.id, p); }
      if (this.humains && this.humains[p.id].fiche.qui !== p.qui) this.habiller(p, s?.pid === p.id); else this.manque[p.id] = 0;
    }
    if (s) { this.teindre(SORTANT, { ...personne(m, s.qui), role: m.players[s.pid].role }); this.ecrire(personne(m, s.qui).number, m.players[s.pid].number); }
    else if (this.sortant) { this.quitter(this.sortant); this.sortant = null; }
    if (s && !this.quatrieme && this.effectif?.images.tete_quatrieme) { const E = this.effectif; this.quatrieme = new Humain(E, E.officiel(QUATRIEME, E.quatrieme, 1.8)); this.group.add(this.quatrieme.root); }
    // L'arbitre passe d'une affiche à l'autre : sans lui dans le compte, ses images étaient rendues puis renvoyées à la carte graphique, pour toujours.
    if (this.humains) this.effectif.elaguer([...this.humains, this.arbitre, this.sortant, this.quatrieme].filter(Boolean).map((h) => h.fiche));
  }

  habiller(p, sortie) {
    const E = this.effectif, f = E.ficheDe(p.qui, p.id), ancien = this.humains[p.id];
    if (sortie && !this.sortant) this.sortant = ancien;
    if (!f || (f.tete.fichier && !E.images[f.tete.texture])) {
      // Son visage n'est pas là : on l'attend un instant sans le montrer, puis une figurine le remplace.
      if (!this.manque[p.id]) this.manque[p.id] = 1e-6;
      if (f) E.deplier(f.tete).then(() => { if (this.jeu && this.effectif === E) this.placer(this.jeu); }, () => {});
      return;
    }
    const h = this.humains[p.id] = new Humain(E, f);
    this.group.add(h.root); this.manque[p.id] = 0;
    if (ancien !== this.sortant) this.quitter(ancien);
  }

  quitter(h) { if (this.humains.includes(h)) return; h.partir(); h.jeter(); }

  ecrire(sort, entre) {
    const { pinceau: g, image } = this.ardoise;
    g.fillStyle = '#0b0d12'; g.fillRect(0, 0, 256, 128); g.font = '900 104px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ff3b30'; g.fillText(String(sort), 64, 70, 112); g.fillStyle = '#3dff7c'; g.fillText(String(entre), 192, 70, 112); g.fillStyle = '#5a6070'; g.fillRect(126, 14, 4, 100);
    image.needsUpdate = true;
  }

  /** Le personnage détaillé de cet acteur, joueur qui sort et quatrième arbitre compris. */
  humain(i) { return i < SORTANT ? this.humains[i] : i === SORTANT ? this.sortant : this.quatrieme; }

  // Après le premier dessin des nouveaux : les matières des anciens ne servent plus.
  jeterPartis() { for (const h of this.partis.splice(0)) h.jeter(); }

  /** Personnage détaillé ou figurine ? Les gardiens sont toujours de vrais joueurs, dès qu'ils sont chargés : eux seuls ont des mains à montrer. */
  vrai(i) {
    if (!this.humains || this.manque[i] > 0) return false;
    if (i > 22) return !!this.humain(i) && (this.detail || (i === SORTANT && this.sortant.fiche.gardien));
    return this.detail || i === 0 || i === 11;
  }

  // Niveau de détail d'après la taille à l'écran, avec une marge pour ne pas hésiter entre deux.
  niveau(h, x, z) {
    const c = this.camera;
    if (!c) return 0;
    const d = Math.hypot(c.position.x - x, c.position.y - 1, c.position.z - z);
    const haut = 1.8 * this.pixels / (2 * d * Math.tan(c.fov * Math.PI / 360));
    const marge = (n) => (h.niveau <= n ? 0.9 : 1.1);
    return haut > SEUILS[0] * marge(0) ? 0 : haut > SEUILS[1] * marge(1) ? 1 : 2;
  }

  // Ce que la caméra voit, avec trois mètres de marge pour les corps couchés et les ombres.
  viser() { const c = this.camera; c.updateMatrixWorld(); this.vue.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); }
  dansImage(x, z) {
    const e = this.vue.elements, p = this.camera.projectionMatrix.elements, w = e[3] * x + e[7] + e[11] * z + e[15];
    return w > -3 && Math.abs(e[0] * x + e[4] + e[8] * z + e[12]) < w + 3 * p[0] && Math.abs(e[1] * x + e[5] + e[9] * z + e[13]) < w + 3 * p[5];
  }

  // La caméra a bougé après la pose des joueurs (changement de plan) : ceux qui viennent d'entrer dans l'image prennent leur place.
  entrer(frame) {
    if (!this.horsChamp.length) return;
    this.viser();
    for (const i of this.horsChamp) {
      const k = placeDe(i);
      if (!this.dansImage(frame[k], frame[k + 1])) continue;
      const h = this.humain(i); h.root.visible = true; h.detailler(this.niveau(h, frame[k], frame[k + 1])); h.update(frame, k, i, this.anim.actors[i], 0);
      if (i === 22 && this.carteVue > 0 && h.carton > 0.4) { this.card.visible = true; this.card.matrix.multiplyMatrices(h.bones[h.idx['L Hand']].matrixWorld, this.cardMain); }
    }
  }

  setTeams() {
    const squads = this.equipes.map(buildSquad);
    this.rayer(); this.gens.fill(-1);
    for (let i = 0; i < N_TOUS; i++) this.teindre(i, i < 22 ? { ...squads[i < 11 ? 0 : 1][i % 11], team: i < 11 ? 0 : 1 } : null);
  }

  // Une figurine prend les couleurs, la coiffure, la taille et le numéro de celui qu'elle montre ; sans joueur, c'est un arbitre.
  teindre(i, data) {
    const color = new THREE.Color(), p = this.parts, { kit: noir } = tenueArbitre(this.equipes);
    const ref = !data;
    const team = ref ? 0 : data.team;
    const keeper = !ref && data.role === 'GK';
    const kit = ref ? noir : keeper ? this.equipes[team].gkKit : this.equipes[team].kit;
    (this.raye ??= new Uint8Array(N_TOUS))[i] = !ref && !keeper && kit.rayures !== undefined ? 1 : 0;
    const skin = ref ? 0xb98565 : data.look.skin;
    const hair = ref ? 0x241a12 : data.look.hair;
    this.hairStyle[i] = ref ? 1 : data.look.hairStyle;
    this.height[i] = ref ? 1.82 : data.look.height;
    const set = (mesh, c) => mesh.setColorAt(i, color.set(c));
    set(p.pelvis, kit.shorts); set(p.torso, kit.shirt); set(p.yoke, kit.shirt);
    if (p.rayures) set(p.rayures, kit.rayures ?? kit.shirt);
    set(p.stripe, kit.trim); set(p.band, kit.trim3); set(p.collar, kit.trim2);
    set(p.head, skin); set(p.nose, skin);
    set(p.upperL, kit.shirt); set(p.upperR, kit.shirt);
    set(p.foreL, keeper ? kit.shirt : skin); set(p.foreR, keeper ? kit.shirt : skin);
    set(p.handL, keeper ? 0xf5f5f5 : skin); set(p.handR, keeper ? 0xf5f5f5 : skin);
    set(p.shortL, kit.shorts); set(p.shortR, kit.shorts);
    set(p.thighL, skin); set(p.thighR, skin);
    set(p.shinL, kit.socks); set(p.shinR, kit.socks);
    set(p.cuffL, kit.trim); set(p.cuffR, kit.trim);
    const boot = [0x111111, 0xe8e8e8, 0xd8ff2a, 0xff3d6e][(i * 7) % 4];
    set(p.bootL, boot); set(p.bootR, boot);
    for (const h of this.hair) h.setColorAt(i, color.set(hair));
    if (!ref) {
      const num = this.numbers[Math.min(i, 22)];
      if (num.material.map) num.material.map.dispose();
      num.material.map = numberTexture(data.number, kit.number);
      num.material.needsUpdate = true;
    }
    for (const mesh of [...Object.values(p), ...this.hair]) mesh.instanceColor.needsUpdate = true;
  }

  // Un maillot rayé : des bandes de l'autre couleur, posées sur le buste des figurines. Rien à dessiner s'il n'y en a pas.
  rayer() {
    const unis = this.equipes.every((e) => e.kit.rayures === undefined);
    if (this.parts.rayures) { this.group.remove(this.parts.rayures); this.parts.rayures.geometry.dispose(); this.parts.rayures.material.dispose(); this.parts.rayures.dispose(); delete this.parts.rayures; }
    if (unis) return;
    const bande = (a, large) => { const g = new THREE.CylinderGeometry(0.203, 0.153, 0.5, 2, 1, true, a - large / 2, large); g.scale(0.72, 1, 1.12); g.translate(0, 0.29, 0); return g; };
    const p = this.parts, geo = mergeGeometries([0, 1, 2, 3, 4, 5].map((k) => bande(Math.PI / 2 + k * Math.PI / 3, 0.42)));
    p.rayures = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), N_TOUS);
    p.rayures.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    p.rayures.frustumCulled = false;
    this.group.add(p.rayures);
  }

  setPart(mesh, i, parent, x, y, z, rx, ry, rz, out, sx = 1, sy = 1, sz = 1) {
    const t = this.m.t;
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.v.set(x, y, z);
    this.s.set(sx, sy, sz);
    t.compose(this.v, this.q, this.s);
    out.multiplyMatrices(parent, t);
    if (mesh) mesh.setMatrixAt(i, out);
    return out;
  }

  limb(i, root, side, leg) {
    const s = this.pose, p = this.parts, M = this.m;
    const L = side < 0;
    if (leg) {
      const hip = L ? s.hipL : s.hipR, hipX = L ? s.hipLX : s.hipRX, knee = L ? s.kneeL : s.kneeR;
      const th = this.setPart(L ? p.thighL : p.thighR, i, root, 0, -0.03, side * 0.105, hipX, 0, hip, M.a);
      (L ? p.shortL : p.shortR).setMatrixAt(i, th);
      const sh = this.setPart(null, i, th, 0, -0.45, 0, 0, 0, knee, M.b);
      (L ? p.shinL : p.shinR).setMatrixAt(i, sh);
      this.setPart(L ? p.cuffL : p.cuffR, i, sh, 0, -0.045, 0, 0, 0, 0, M.c);
      this.setPart(L ? p.bootL : p.bootR, i, sh, 0.02, -0.435, 0, 0, 0, -knee * 0.25 - hip * 0.25, M.c);
    } else {
      const sw = L ? s.shL : s.shR, out = L ? s.shLX : s.shRX, el = L ? s.elL : s.elR;
      // Lever le bras de côté : rotation autour de l'axe avant.
      const up = this.setPart(L ? p.upperL : p.upperR, i, M.torso, 0, 0.5, side * 0.235, -out, 0, sw, M.a);
      const fo = this.setPart(L ? p.foreL : p.foreR, i, up, 0, -0.29, 0, 0, 0, el, M.b);
      const hand = this.setPart(L ? p.handL : p.handR, i, fo, 0, -0.28, 0, 0, 0, 0, M.c);
      if (i === 0 || i === 11) this.gants.noter(i / 11, L ? 0 : 1, fo, hand);
      if (i === 22 && !L && this.card.visible) this.card.matrix.multiplyMatrices(hand, this.cardOffset);
    }
  }

  // Le panneau, tenu à deux mains au-dessus de la tête, face au terrain.
  porterPanneau(a, b, cap) {
    this.panneau.visible = !!a;
    if (!a) return;
    const M = this.ardoise.main.makeRotationY(-cap);
    M.setPosition((a.x + b.x) / 2 + Math.cos(cap) * 0.03, (a.y + b.y) / 2 + 0.13, (a.z + b.z) / 2 + Math.sin(cap) * 0.03);
    this.panneau.matrix.copy(M); this.panneau.matrixWorldNeedsUpdate = true;
  }

  /** Humeur d'après une action (`e` : événement du match) : le tireur se prend la tête, le fautif proteste, les siens applaudissent. */
  reagir(m, e) {
    if (!this.humains) return;
    const h = (i, ...x) => { if (i >= 0 && i < 22 && this.vrai(i)) this.humains[i].reagir(...x); };
    const proches = (equipe, sauf, nom, duree) => {
      const s = m.players[sauf], L = m.players.filter((p) => p.team === equipe && p.id !== sauf && p.id % 11 && !p.sentOff);
      L.sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)).slice(0, 2).forEach((p, n) => h(p.id, nom, duree, 0.5 + n * 0.35));
    };
    if (e.type === 'miss' && e.player >= 0) { h(e.player, 'tete', 2.4, 0.25); proches(e.team, e.player, 'applaudit', 2); }
    else if (e.type === 'save' && e.player >= 0) { h(e.other, 'tete', 2, 0.35); proches(e.team, e.player, 'applaudit', 2); }
    else if (e.type === 'foul') h(e.player, 'proteste', 2, 0.6);
    else if (e.type === 'offside') h(e.player, 'proteste', 1.8, 0.4);
  }

  update(frame, dt) {
    this.time += dt;
    this.anim.tick(dt);
    const p = this.parts, M = this.m;
    const orne = frame[SCENE_AT] >= 0 ? M.zero : M.torso;      // filmées de près pendant un changement, les bandes du maillot feraient un cadre

    if (!this.cardOffset) {
      this.cardOffset = new THREE.Matrix4().makeTranslation(0, -0.08, 0);
      this.cardMain = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0.13, 0.02, 0);
    }
    const refK = 22 * STRIDE;
    // Le carton reste dans la main tant que le bras de l'arbitre n'est pas redescendu.
    const signal = frame[refK + 9] > 0.5;
    if (signal) this.carteVue = frame[refK + 8];
    this.card.visible = this.carteVue > 0 && (signal || (this.detail && (this.humains?.[22]?.carton ?? 0) > 0.4));
    if (this.card.visible) this.card.material.color.set(this.carteVue > 1 ? 0xe4122b : 0xffd400);
    else this.carteVue = 0;
    // Jeu et ballon arrêtés depuis quand (s) : les joueurs soufflent. Un porteur immobile en plein jeu ne détend personne.
    const B = BALL_AT;
    this.mort = frame[B + 3] || frame[B + 4] || frame[B + 5] || this.enJeu?.() ? 0 : (this.mort || 0) + dt;
    const trier = this.economie && this.humains && this.camera;
    if (trier) this.viser();
    this.horsChamp.length = 0;
    let sh = 0, simple = 0, tenuSimple = null;
    this.panneau.visible = false;
    for (let i = 0; i < N_TOUS; i++) {
      const k = placeDe(i), nu = i < 22 ? this.numbers[i] : i === SORTANT ? this.numbers[22] : null;
      const x = frame[k], z = frame[k + 1];
      const humain = this.vrai(i) ? this.humain(i) : null, autre = this.humains && this.humain(i);
      if (autre && !(i < 22 && autre === this.sortant)) autre.root.visible = !!humain && frame[k + 13] >= 0.5;
      const attendu = i < 22 && this.manque[i] > 0 && this.detail && (this.manque[i] += dt) < 1.2;
      if (i % 11 === 0 && i < 22 && (humain || frame[k + 13] < 0.5)) this.gants.cacher(i / 11);
      if (frame[k + 13] < 0.5 || attendu) {
        for (const key in p) p[key].setMatrixAt(i, M.zero);
        for (let h = 0; h < 5; h++) this.hair[h].setMatrixAt(i, M.zero);
        if (nu) nu.visible = false;
        for (let j = 0; j < 4; j++) this.shadows.setMatrixAt(sh++, M.zero);
        continue;
      }
      const actor = this.anim.update(i, frame, k, dt);
      const s = this.pose = actor.pose, facing = actor.facing;
      if (i === QUATRIEME) { s.shL = s.shR = 2.75; s.elL = s.elR = 0.25; }
      if (i === 22 && frame[k + 9] > 0.5) { s.shR = frame[k + 8] > 0 ? 3.0 : 1.55; s.elR = 0.05; }
      if (humain) {
        humain.eclairer(this.night); humain.mort = this.mort; if (i === 22) humain.signaler(signal, dt);
        if (trier && !this.dansImage(x, z)) { humain.root.visible = false; humain.x = null; humain.ballonVu = null; this.horsChamp.push(i); }
        else { humain.detailler(this.niveau(humain, x, z)); humain.update(frame, k, i, actor, dt); }
        for (const key in p) p[key].setMatrixAt(i, M.zero);
        for (let h = 0; h < 5; h++) this.hair[h].setMatrixAt(i, M.zero);
        if (nu) nu.visible = false;
        if (i === QUATRIEME) this.porterPanneau(humain.root.visible && humain.bones[humain.idx['L Hand']].lieu, humain.root.visible && humain.bones[humain.idx['R Hand']].lieu, facing);
        if (i !== 22) { /* seul l'arbitre a des cartons */ } else if (!humain.root.visible) this.card.visible = false;
        else if (this.card.visible) this.card.matrix.multiplyMatrices(humain.bones[humain.idx['L Hand']].matrixWorld, this.cardMain);
        // L'ombre portée suffit ; reste un contact sombre sous les pieds.
        this.q.identity();
        this.v.set(x, 0.012, z); this.s.set(0.85, 1, 0.7);
        const couche = Math.abs(s.pitch) + Math.abs(s.roll) > 0.6;
        this.shadows.setMatrixAt(sh++, couche ? M.zero : M.t.compose(this.v, this.q, this.s));
        for (let j = 1; j < 4; j++) this.shadows.setMatrixAt(sh++, M.zero);
        continue;
      }
      const sc = this.height[i] / 1.83;
      this.e.set(s.roll, -facing + s.yaw, s.pitch, 'YXZ');
      this.q.setFromEuler(this.e);
      this.v.set(x, s.y * sc, z); if (i === 0 || i === 11) this.v.add(this.gants.G[i / 11].elan);      // un gardien s'allonge jusqu'au ballon
      this.s.set(sc, sc, sc);
      const root = M.root.compose(this.v, this.q, this.s);
      p.pelvis.setMatrixAt(i, root);
      this.setPart(p.torso, i, root, 0, 0.06, 0, 0, s.twist, -s.lean, M.torso);
      p.yoke.setMatrixAt(i, M.torso);
      p.rayures?.setMatrixAt(i, this.raye[i] ? M.torso : M.zero);
      p.stripe.setMatrixAt(i, orne);
      p.band.setMatrixAt(i, orne);
      p.collar.setMatrixAt(i, M.torso);
      const head = this.setPart(p.head, i, M.torso, 0.01, 0.73, 0, 0, -s.twist * 0.9 + s.tete, -s.nod + s.lean * 0.8, M.a);
      p.nose.setMatrixAt(i, head);
      const style = this.hairStyle[i];
      for (let h = 0; h < 5; h++) this.hair[h].setMatrixAt(i, h === style ? head : M.zero);
      if (nu) {
        const num = nu;
        num.visible = true;
        this.setPart(null, i, M.torso, -0.157, 0.31, 0, 0, 0, 0.02, num.matrix);
        num.matrixWorldNeedsUpdate = true;
      }
      this.limb(i, root, -1, true); this.limb(i, root, 1, true);
      this.limb(i, root, -1, false); this.limb(i, root, 1, false);
      if (i === QUATRIEME) this.porterPanneau(this.v.set(x, 2.2 * sc, z - 0.02), this.v, facing);
      if (i === 0 || i === 11) { simple++; tenuSimple = this.gants.poser(i / 11, i, p, M.torso, sc, frame, k, dt) || tenuSimple; }

      // Ombres.
      const spread = Math.abs(s.pitch) + Math.abs(s.roll) > 0.6 ? 1.7 : 1;
      for (let j = 0; j < 4; j++) {
        if (this.night) {
          const a = Math.PI / 4 + (j * Math.PI) / 2;
          this.e.set(0, -a, 0, 'YXZ');
          this.q.setFromEuler(this.e);
          this.v.set(x + Math.cos(a) * 0.75, 0.012 + j * 0.001, z + Math.sin(a) * 0.75);
          this.s.set(1.9 * spread, 1, 0.42 * spread);
          this.shadows.setMatrixAt(sh++, M.t.compose(this.v, this.q, this.s));
        } else if (j === 0) {
          this.q.identity();
          this.v.set(x + 0.18, 0.012, z - 0.1);
          this.s.set(1.25 * spread, 1, 1.0 * spread);
          this.shadows.setMatrixAt(sh++, M.t.compose(this.v, this.q, this.s));
        } else this.shadows.setMatrixAt(sh++, M.zero);
      }
    }
    // Tacle : les têtes ne se touchent pas. Tous les corps sont à leur place, on peut les comparer.
    if (this.humains) for (let i = 0; i < 22; i++) {
      const h = this.humains[i]; if (!h.root.visible || !(h.tacleT > 0)) continue;
      for (let j = i < 11 ? 11 : 0, fin = j + 11; j < fin; j++) if (this.humains[j].root.visible && Math.hypot(frame[i * STRIDE] - frame[j * STRIDE], frame[i * STRIDE + 1] - frame[j * STRIDE + 1]) < 1.6) h.degager(this.humains[j]);
    }
    if (this.manque.some((t) => t > 0) && this.jeu && !this.jeu.sortant && this.sortant) this.placer(this.jeu);
    this.ballonVu = this.humains ? this.humains[0].ballonVu || this.humains[11].ballonVu : tenuSimple;
    this.gants.montrer(simple > 0);
    for (const key in p) p[key].instanceMatrix.needsUpdate = true;
    for (let h = 0; h < 5; h++) this.hair[h].instanceMatrix.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
  }
}

// Fusion minimale de géométries non indexées.
export function mergeGeometries(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
