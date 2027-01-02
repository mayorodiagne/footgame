// Joueur « réaliste » : maillage à squelette (Microsoft Rocketbox, 22 os) animé par des mouvements
// captés (voir CREDITS.md). La simulation reste maîtresse de la position : ici on ne fait que
// montrer, pied posé au sol et pied qui va au ballon compris.
import * as THREE from '../../vendor/three.module.js';
import { F, BALL_AT, ENERGIE_AT, GESTE_AT, QUATRIEME, SCENE_AT, SORTANT, STRIDE } from './snapshot.js';
import { SEUILS } from '../sim/forme.js';
import { GESTE } from '../sim/parades.js';
import { STATE_NAMES, stateOf, tientTouche, uneMain, vol, sommet, RECUL, HIP } from './anim.js';
import { balancier, forgerAttentes, forgerFoulees, forgerMarches, rendreLesBras } from './forge.js';
import { tombe } from './gants.js';

// ---------------------------------------------------------------- Outils
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const NX = new THREE.Vector3(-1, 0, 0);
const UNITE = new THREE.Quaternion(), EULER = new THREE.Euler();
const q = () => new THREE.Quaternion();
// Objets de passage : une réserve tournante, au lieu de milliers de petits objets à ramasser à chaque seconde (sur une télé,
// ce ramassage se voit). Rien de ce qui en sort ne se garde d'un appel à l'autre : ce qui dure s'écrit avec `new`.
const RESERVE = 512, vecteurs = Array.from({ length: RESERVE }, () => new THREE.Vector3()), quats = Array.from({ length: RESERVE }, q);
let iv = 0, iq = 0;
const v3 = (x = 0, y = 0, z = 0) => vecteurs[iv = (iv + 1) % RESERVE].set(x, y, z);
const q4 = () => quats[iq = (iq + 1) % RESERVE].identity();
const cv = (v) => v3(v.x, v.y, v.z), cq = (p) => q4().copy(p);
const axe = (v, a) => q4().setFromAxisAngle(v, a);
// Place et orientation d'un os sur la pelouse, tenues à jour par `suivre`.
const ou = (os, out = v3()) => out.copy(os.lieu);
const tourne = (os) => cq(os.sens);
const UN = new THREE.Matrix4();

// Mélange de deux orientations proches : la moyenne pondérée, remise à longueur 1.
const fondre = (a, b, w) => {
  if (w <= 0) return;
  if (w >= 1) { a.copy(b); return; }
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -w : w, r = 1 - w;
  a.set(a.x * r + b.x * s, a.y * r + b.y * s, a.z * r + b.z * s, a.w * r + b.w * s).normalize();
};

// Un os. L'animation tient elle-même sa place et son orientation, sans matrices : elles ne servent qu'au dessin, et se font
// une seule fois, quand la pose est finie. Les angles d'Euler que three.js recalcule à chaque changement ne servent à personne.
class Os extends THREE.Bone {
  constructor() { super(); this.sens = q(); this.lieu = new THREE.Vector3(); this.quaternion._onChange(() => {}); }
  updateMatrixWorld() {}
  suivre(E) {
    const p = this.parent;
    this.sens.multiplyQuaternions(p.sens, this.quaternion);
    this.lieu.copy(this.position).multiplyScalar(E).applyQuaternion(p.sens).add(p.lieu);
    for (const e of this.children) e.suivre(E);
  }
}
class Racine extends THREE.Group {
  constructor() { super(); this.sens = this.quaternion; this.lieu = this.position; }
  updateMatrixWorld() {}
  placer() { this.bassin.suivre(this.scale.x); }
  decaler(os, x, y, z) { for (const b of os) { b.lieu.x += x; b.lieu.y += y; b.lieu.z += z; } }
  finir(os) { this.updateMatrix(); this.matrixWorld.copy(this.matrix); for (const b of os) b.matrixWorld.compose(b.lieu, b.sens, this.scale); }
}
// Geste capté pour chaque état du jeu ; les autres états passent par les poses calculées.
const CAPTES = { pass: 'passe', shot: 'tir', lob: 'tir', volley: 'tir', tackle: 'tacle' };
// D'une pose à l'autre : durée du raccord (s), saut d'un os (rad) et du bassin (m) qui le déclenche, en une image.
export const RACCORD = { duree: 0.15, seuil: 0.2, plein: 0.7, hauteur: 0.03 };
export const PORTEE = { vif: 5, pied: 0.66, cote: 0.7 };      // ballon libre : vitesse par rapport à lui (m/s), distances où il le touche du pied et où il tente (m)
const BRAS_OS = /Clavicle|Arm|Forearm|Hand/;      // les bras ne jouent pas le ballon : ils prennent leur temps
const RV1 = [0, 0, 0], RV2 = [0, 0, 0], RQ = new THREE.Quaternion();
// Une rotation, en vecteur : son axe, long de son angle ; et l'inverse.
function rotation(Q, v) { const g = Q.w < 0 ? -1 : 1, s = Math.hypot(Q.x, Q.y, Q.z), f = s < 1e-7 ? 2 * g : (2 * g * Math.atan2(s, Math.abs(Q.w))) / s; v[0] = Q.x * f; v[1] = Q.y * f; v[2] = Q.z * f; }
function deVecteur(v, Q) { const a = Math.hypot(v[0], v[1], v[2]), f = a < 1e-7 ? 0.5 : Math.sin(a / 2) / a; return Q.set(v[0] * f, v[1] * f, v[2] * f, Math.cos(a / 2)); }
const ELAN_CORPS = 200;     // accélération du corps qui s'allonge vers le ballon (m/s²)
const AMORTI = 0.055;       // le sol amortit la chute d'un plongeon en ce temps (s)
// Le pied, par rapport au corps (m/s et m/s²) : la foulée va déjà à `libre` ; au-delà, il accélère.
export const PIED = { vire: 800, genou: 11, frappe: 27, presse: 10, vite: 20, libre: 9, elan: 360 };
const VITE_MAIN = 16;              // la main d'un gardien qui se détend (m/s)
const TOUCHE_APRES = 0.09;         // après une touche de conduite, le pied accompagne puis revient dans la foulée (s)
const TETES = 0.27;        // au tacle, deux têtes ne s'approchent pas plus (m, d'axe à axe)
const A_COTE = 0.4;        // battu, ses mains s'arrêtent à cette distance du ballon, d'axe à centre (m)
const RATTRAPE = 17;      // ballon capté : vitesse la plus grande vers les gants (m/s)
const VOLTE = 17;                  // rotation du bassin au plus, pendant et après un tacle (rad/s)
const DOIGTS = 0.16;             // du poignet au bout des doigts (m)
const HAUT_VU = 0.05;             // le ballon dessiné est plus gros que le vrai, et posé plus haut d'autant (effects.js, m)
const ESQUIVE = { rayon: 0.25, main: 0.29, jeu: 0.04, devant: 0.05, vite: 10, retour: 2.5 };      // gardien battu : ses jambes et ses bras laissent passer le ballon à cette distance, et jamais plus près que `jeu` en dessous (m) ; prévu de si loin (s), à cette vitesse, puis ils reviennent (m/s)
const ECART_BALLON = 0.19;         // un pied passe à côté du ballon, jamais au travers (m, d'axe à centre)
const AU_SOL = new Set(['dive', 'fall', 'slide']);
const COTES = ['L', 'R'];
const GANTS = 1.22;                // taille des gants, pour une main de 1

export class Humain {
  /** `effectif` : ressources communes ; `fiche` : tête, carrure, tenue, taille… de ce personnage. */
  constructor(effectif, fiche) {
    this.fiche = fiche;
    this.root = new Racine();
    const { modele } = effectif;
    this.noms = modele.os.map((o) => o.nom);
    this.idx = Object.fromEntries(this.noms.map((n, i) => [n, i]));
    this.parent = modele.os.map((o) => o.parent);
    this.bones = modele.os.map((o) => {
      const b = new Os();
      b.name = o.nom;
      b.position.fromArray(o.p);
      b.quaternion.fromArray(o.q);
      return b;
    });
    this.parent.forEach((p, i) => (p < 0 ? this.root : this.bones[p]).add(this.bones[i]));
    // Les matrices inverses se calculent personnage à l'origine et à l'échelle 1.
    this.root.bassin = this.bones[0];
    this.root.placer(); this.root.finir(this.bones);
    const skeleton = this.squelette = new THREE.Skeleton(this.bones);
    if (fiche.gardien) this.ganter(skeleton);
    const mat = this.materiaux = effectif.materiaux(fiche);
    this.niveaux = fiche.tete.niveaux.map((t, n) => {
      const morceaux = [[modele.corps[fiche.carrure][n], mat.corps], [t.tete, mat.tete]];
      if (t.cheveux) morceaux.push([t.cheveux, mat.cheveux]);
      return morceaux.map(([m, materiau]) => {
        const mesh = new THREE.SkinnedMesh(effectif.geometrie(m), materiau);
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.visible = n === 0;
        // Les os disent tout de la place du corps : le maillage lui-même ne bouge pas.
        mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
        mesh.bindMode = THREE.DetachedBindMode;
        this.root.add(mesh);
        mesh.bind(skeleton, UN);
        return mesh;
      });
    });
    this.niveau = 0;
    const echelle = fiche.taille / 1.805;
    this.root.scale.setScalar(echelle);
    this.root.placer(); this.root.finir(this.bones);

    // Orientations de repos dans le repère du personnage, pour les poses calculées.
    this.W0 = [];                  // et leurs inverses, plus bas
    this.bones.forEach((b, i) => { this.W0[i] = this.parent[i] < 0 ? b.quaternion.clone() : this.W0[this.parent[i]].clone().multiply(b.quaternion); });
    const tete = this.bones.map((b) => b.getWorldPosition(new THREE.Vector3()).divideScalar(echelle));
    const bas = (a, b, cote) => q().setFromUnitVectors(tete[this.idx[b]].clone().sub(tete[this.idx[a]]).normalize(), new THREE.Vector3(cote * 0.12, -1, 0).normalize());
    this.pend = {};
    for (const [c, s] of [['L', 1], ['R', -1]]) {
      this.pend[c] = { haut: bas(`${c} UpperArm`, `${c} Forearm`, s), avant: bas(`${c} Forearm`, `${c} Hand`, s) };
    }

    this.W0inv = this.W0.map((o) => o.clone().invert());
    // Bas du corps : 1 pour le bassin, 2 pour la jambe gauche, 3 pour la droite, 0 pour le reste.
    this.jambes = this.noms.map((n) => (n === 'Pelvis' ? 1 : /Thigh|Calf|Foot|Toe0/.test(n) ? (n[0] === 'L' ? 2 : 3) : 0));

    this.longueur = tete[this.idx['L Thigh']].distanceTo(tete[this.idx['L Calf']]) + tete[this.idx['L Calf']].distanceTo(tete[this.idx['L Foot']]);      // la jambe, de la hanche à la cheville
    this.sol = COTES.reduce((h, c) => h + tete[this.idx[`${c} Toe0`]].y, 0) / 2;   // hauteur des orteils, debout
    if (!effectif.clips) effectif.clips = this.preparer(effectif);
    this.gestes = effectif.clips;
    this.brasOs = this.noms.map((n, b) => (/Clavicle|UpperArm|Forearm|Hand/.test(n) ? b : -1)).filter((b) => b >= 0);
    this.tenue();

    const n = this.bones.length;
    this.loco = this.pose(n); this.fin = this.pose(n); this.avant = this.pose(n); this.act = this.pose(n); this.tmp = this.pose(n); this.calc = this.pose(n);
    this.att = this.pose(n);        // attente seulement : `calc` garde la pose qui s'efface au sortir d'un geste
    this.reset();
    // Mesures pour les bancs d'essai.
    this.mesures = { glissement: 0, contacts: [], prises: [], tetes: [], touches: [], jambes: { n: 0, dedans: 0, min: 9 } };
  }

  // Quitte la pelouse pour de bon. Les matières attendent : leur programme ressert à celui qui arrive.
  partir() { this.root.removeFromParent(); this.squelette.dispose(); }
  jeter() { for (const m of [this.materiaux.corps, this.materiaux.tete, this.materiaux.cheveux]) m?.dispose(); }

  // Mouvements captés, communs à tous : lus une fois, calés au sol sur ce squelette.
  preparer({ gestes, gbin }) {
    const clips = {};
    for (const [nom, g] of Object.entries(gestes.gestes)) {
      const n = g.images;
      const clip = {
        ...g, fps: gestes.fps, duree: (n - 1) / gestes.fps, rot: new Int16Array(gbin, g.q, n * gestes.os.length * 4).slice(),
        racine: new Float32Array(gbin, g.racine, n * 3).slice(), appuis: new Uint8Array(gbin, g.appuis, n),
      };
      if (g.cycle) {
        // Tous les cycles démarrent au même appui (pied gauche qui se pose).
        for (let i = 0; i < n; i++) if ((clip.appuis[i] & 1) && !(clip.appuis[(i + n - 1) % n] & 1)) { clip.depart = i / n; break; }
        clip.depart ||= 0;
      }
      clips[nom] = clip;
    }
    // Sol : le pied posé touche l'herbe sans s'y enfoncer.
    this.repos = { q: this.bones.map((b) => b.quaternion.clone()), p: this.bones[0].position.clone() };
    const tampon = this.pose(this.bones.length), P = new THREE.Vector3(), E = this.root.scale.x;
    for (const clip of Object.values(clips)) {
      const bas = [];
      for (let i = 0; i < clip.images; i++) {
        this.lire(clip, i / clip.fps, tampon);
        for (let b = 0; b < this.bones.length; b++) this.bones[b].quaternion.copy(tampon.q[b]);
        this.bones[0].position.copy(tampon.p);
        this.root.placer();
        for (const [s, c] of COTES.entries()) if ((tampon.appuis >> s) & 1) bas.push(this.orteil(c, P).y / E);
      }
      if (!bas.length) continue;
      bas.sort((a, b) => a - b);
      const correction = this.sol - bas[bas.length >> 1];
      for (let i = 0; i < clip.images; i++) clip.racine[i * 3 + 1] += correction;
    }
    // Vitesse du bassin dans le geste d'arrêt, image par image (pour l'accorder à celle du jeu).
    const a = clips.arret;
    a.vitesse = [];
    for (let i = 0; i < a.images; i++) {
      const i0 = Math.max(0, i - 6), i1 = Math.min(a.images - 1, i + 6);
      a.vitesse.push(Math.hypot(a.racine[i1 * 3] - a.racine[i0 * 3], a.racine[i1 * 3 + 2] - a.racine[i0 * 3 + 2]) * a.fps / (i1 - i0));
    }
    for (let b = 0; b < this.bones.length; b++) this.bones[b].quaternion.copy(this.repos.q[b]);
    this.bones[0].position.copy(this.repos.p); this.root.placer();
    rendreLesBras(this, clips.trot, balancier(0.855, -8, 24, 76, 12, 12));
    clips.attentes = [forgerAttentes(this, 1), forgerAttentes(this, -1)];
    const marches = forgerMarches(this, gestes.fps); clips.marches = marches.length; delete clips.marche;
    clips.allures = [...marches, clips.trot, ...forgerFoulees(this, gestes.fps)];
    return clips;
  }

  // Sous les projecteurs, une peau foncée se noie dans l'ombre : on lui rend un peu de sa propre lumière.
  eclairer(nuit) { this.materiaux.lueur.value = nuit ? 0.42 : 0.1; }

  // Niveau de détail : 0 en gros plan, 1 à mi-distance, 2 à la caméra de télévision.
  detailler(n) {
    if (n === this.niveau) return;
    for (const m of this.niveaux[this.niveau]) m.visible = false;
    for (const m of this.niveaux[n]) m.visible = true;
    this.niveau = n;
  }

  pose(n) { return { q: Array.from({ length: n }, q), p: new THREE.Vector3(), appuis: 0 }; }

  reset() {
    // Chacun part d'un autre moment de la foulée et de la respiration.
    this.phase = (this.fiche.i * 0.618) % 1; this.temps = this.fiche.i * 0.37; this.x = null; this.geste = null; this.allure = null; this.wDebout = 1; this.wCalc = 0; this.wArret = 0; this.vit = 0; this.pousse = 0;
    this.aMesurer = []; this.verrou = [null, null]; this.appui = [null, null]; this.pied = [null, null]; this.balle = null; this.ballonContact = new THREE.Vector3(); this.clePrec = ''; this.las = 0; this.buste = 0; this.touche = null; this.tend = { p: new THREE.Vector3(), w: 0, qui: -1, pied: false, corps: false, battu: false, debout: false, age: 0, portee: 1.7, manque: new THREE.Vector3() }; this.mainsAvant = [new THREE.Vector3(), new THREE.Vector3()]; this.mainsVues = false; this.ballonTouche = new THREE.Vector3(); this.vx = 0; this.vz = 0;
    this.yTete = null; this.yPrise = null; this.deltaTete = null; this.prise = null; this.lache = null; this.vu = null; this.chute = null; this.ballonVu = null; this.wGarde = 0; this.wAppui = 0; this.frappeur = 0; this.tireur = false; this.wMarque = 0; this.hanches = 0; this.ouvert = 0; this.eveil = 1; this.cap = 0; this.decal = new THREE.Vector3(); this.fondu = 0; this.etatPrec = ''; this.wBras = 0; this.bras = 0;
    this.regard = 0; this.vRegard = 0; this.hauteur = 0; this.tourne = 0; this.vTourne = 0; this.couche = 0; this.serre = 1; this.appel = 0; this.cours = null; this.calme = 0; this.pause = null; this.pauseAvant = null; this.wPause = 1; this.humeur = null; this.mort = 0; this.baisse = 0;
  }

  // Lecture d'un geste à l'instant t (s).
  lire(clip, t, out) {
    const n = clip.images;
    let f = t * clip.fps;
    f = clip.cycle ? ((f % n) + n) % n : clamp(f, 0, n - 1);
    const i = Math.floor(f), j = clip.cycle ? (i + 1) % n : Math.min(n - 1, i + 1), u = f - i;
    const r = clip.rot, B = this.bones.length;
    for (let b = 0; b < B; b++) {
      const a = (i * B + b) * 4, c = (j * B + b) * 4;
      const o = out.q[b];
      o.set(r[a] + (r[c] - r[a]) * u, r[a + 1] + (r[c + 1] - r[a + 1]) * u, r[a + 2] + (r[c + 2] - r[a + 2]) * u, r[a + 3] + (r[c + 3] - r[a + 3]) * u).normalize();
    }
    const h = clip.racine;
    out.p.set(h[i * 3] + (h[j * 3] - h[i * 3]) * u, h[i * 3 + 1] + (h[j * 3 + 1] - h[i * 3 + 1]) * u, h[i * 3 + 2] + (h[j * 3 + 2] - h[i * 3 + 2]) * u);
    out.appuis = clip.appuis[u < 0.5 ? i : j];
  }

  /** Poids séparés pour le haut du corps, le bas, et la jambe qui frappe (côté `cote`). */
  melanger(vers, depuis, w, bas = w, frappe = bas, cote = -1) {
    if (w <= 0 && bas <= 0 && frappe <= 0) return;
    for (let b = 0; b < this.bones.length; b++) {
      const j = this.jambes[b];
      fondre(vers.q[b], depuis.q[b], !j ? w : j === cote + 2 ? frappe : bas);
    }
    vers.p.lerp(depuis.p, bas);
    if (bas > 0.5) vers.appuis = depuis.appuis;
  }

  // Orientation d'un os dans le repère du personnage, pour la pose `out`.
  dansLeCorps(out, b) {
    const r = cq(out.q[b]);
    for (let p = this.parent[b]; p >= 0; p = this.parent[p]) r.premultiply(out.q[p]);
    return r;
  }

  // Bras tendu au-dessus de la tête, ou main basse qui demande le ballon dans les pieds (`angle` depuis la hanche).
  leverBras(out, c, w, angle, ecart, coude) {
    const cote = c === 'L' ? 1 : -1, s2 = this.idx.Spine2, torse = this.dansLeCorps(out, s2).multiply(this.W0inv[s2]);
    const bras = cq(torse).multiply(axe(Z, cote * ecart)).multiply(axe(NX, angle));
    const haut = this.idx[`${c} UpperArm`], avant = this.idx[`${c} Forearm`], main = this.idx[`${c} Hand`];
    const mHaut = cq(bras).multiply(this.pend[c].haut).multiply(this.W0[haut]);
    const pli = cq(bras).multiply(axe(NX, coude)).multiply(this.pend[c].avant);
    const mAvant = cq(pli).multiply(this.W0[avant]), mMain = pli.multiply(this.W0[main]);
    out.q[haut].slerp(this.dansLeCorps(out, this.parent[haut]).invert().multiply(mHaut), w);
    out.q[main].slerp(cq(mAvant).invert().multiply(mMain), w);
    out.q[avant].slerp(mHaut.invert().multiply(mAvant), w);
  }

  // Chacun a son port : coudes plus ou moins écartés, buste plus ou moins droit, une épaule un peu plus basse.
  tenue() {
    const i = this.fiche.i, h = (n) => { const x = Math.sin(i * 12.9898 + n * 78.233 + this.fiche.taille * 37.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
    this.port = { buste: 0.045 * h(1), epaule: 0.03 * h(2), nuque: 0.05 * h(3), bras: COTES.map((c, s) => {
      const haut = this.idx[`${c} UpperArm`], W = this.W0[this.parent[haut]], cote = s ? -1 : 1, dans = (r) => W.clone().invert().multiply(r).multiply(W);
      return { haut, avant: this.idx[`${c} Forearm`], ecart: dans(q().setFromAxisAngle(Z, cote * (0.05 + 0.085 * h(4 + s * 0.15)))), recul: dans(q().setFromAxisAngle(NX, 0.09 * h(6 + s * 0.2))) };
    }) };
  }

  // Où regarder : le ballon presque toujours, un coup d'œil ailleurs de temps en temps. Rend l'angle à partir de l'avant du corps, et la hauteur.
  regarder(frame, k, i, d, v, dt, saut, marque) {
    const x = frame[k + F.X], z = frame[k + F.Z], bx = frame[BALL_AT], bz = frame[BALL_AT + 2], t = this.temps;
    let a = Math.atan2(bz - z, bx - x) - this.cap; a = Math.atan2(Math.sin(a), Math.cos(a));
    // Ballon dans son dos : il garde l'épaule par-dessus laquelle il regarde.
    if (Math.abs(a) > 2.5 && Math.abs(this.regard) > 0.3 && Math.sign(a) !== Math.sign(this.regard)) a = Math.sign(this.regard) * Math.abs(a);
    let bas = Math.atan2(1.6 - frame[BALL_AT + 1], Math.max(d, 1.2));
    const coup = (periode, longueur, d0 = 0) => (t + i * 1.73 + d0) % periode < longueur;
    if (!marque) {
      if (d < (this.tireur ? 9 : 1.7) && i < 22) {
        // Ballon au pied : un œil dessus, puis il lève la tête et cherche un partenaire, d'un côté puis de l'autre.
        // Le gardien qui va tirer regarde le ballon, puis sa cible, droit devant lui.
        const leve = coup(1.7, v > 6 ? 1.15 : 0.95), cote = coup(3.4, 1.7) ? 1 : -1;
        if (leve && this.tireur && v < 1) { a = 0; bas = 0.04; } else if (leve) { a = cote * (v > 6 ? 0.18 : 0.5); bas = 0.04; } else { a *= 0.6; bas = 0.5; }
      } else if (v > 4 && Math.abs(a) > 1.75) {
        // Il court dos au ballon : il regarde sa course, avec des coups d'œil par-dessus l'épaule.
        if (!coup(2.6, 0.75)) { a = 0; bas = 0.06; }
      } else if (d > 9 && coup(5.7, 0.7)) { a = clamp(a + (coup(11.4, 5.7) ? 1.1 : -1.1), -1.2, 1.2); bas = 0.05; }
    }
    a = clamp(a, -1.25, 1.25); bas = clamp(bas, -0.6, 0.55);
    if (saut) { this.regard = a; this.hauteur = bas; this.vRegard = 0; return; }
    // La tête part vite et arrive en douceur : un ressort sans rebond, limité à 8 rad/s.
    const w = 13, u = this.regard - a, c = (this.vRegard + w * u) * dt, e = Math.exp(-w * dt);       // solution exacte : elle ne diverge pas quand l'affichage ralentit
    this.regard += clamp((u + c) * e - u, -8 * dt, 8 * dt); this.vRegard = clamp((this.vRegard - w * c) * e, -8, 8);
    this.hauteur += clamp((bas - this.hauteur) * Math.min(1, dt * 9), -5 * dt, 5 * dt);
  }

  // Ce qui fait vivre la foulée. Tout le corps se couche dans le virage et se penche pour partir ou freiner, les épaules
  // tournent avant les hanches, la tête suit le ballon ; réserve vidée, il s'affaisse et l'on voit le joueur souffler.
  vivre(out, v, frame, k, i, d, dt, saut, marque) {
    // L'énergie du match : en orange, il souffle dès que le ballon s'arrête ; en jeu, sa course est un peu plus lourde.
    const forme = frame[k + F.FORME], use = i < 22 ? clamp((SEUILS.orange + 0.05 - frame[ENERGIE_AT + i]) / 0.1, 0, 1) : 0;
    this.use = use >= 0.5;
    const las = Math.max(1 - clamp((forme - 0.12) / 0.4, 0, 1), use * (this.mort > 0.7 ? 0.9 : 0.3));
    this.las += clamp(las - this.las, -dt * 0.8, dt * 0.8);
    // Virage : la direction de la course tourne ; l'inclinaison est celle de l'équilibre, un peu retenue.
    const cours = Math.atan2(this.vz, this.vx);
    if (saut || !(dt > 0)) { this.cours = null; if (saut) { this.tourne = this.vTourne = this.couche = this.appel = 0; } }
    else {
      const w = v > 1.2 && this.cours !== null && this.cours !== undefined ? clamp(Math.atan2(Math.sin(cours - this.cours), Math.cos(cours - this.cours)) / dt, -7, 7) : 0;
      // Un corps de 75 kg a de l'inertie : il se couche et se redresse en un quart de seconde, sans trembler.
      const u = this.tourne - w, c = (this.vTourne + 11 * u) * dt, e = Math.exp(-11 * dt);
      this.tourne = w + (u + c) * e; this.vTourne = (this.vTourne - 11 * c) * e;
      this.cours = v > 0.6 ? cours : null;
    }
    // Au contact d'un autre joueur, il reste d'aplomb : les corps ne s'emmêlent pas.
    let pres = 9;
    for (let j = 0; j < 22; j++) { const l = j * STRIDE; if (l !== k && frame[l + F.ON]) pres = Math.min(pres, Math.hypot(frame[l] - this.x, frame[l + 1] - this.z)); }
    const droit = 1 - this.wMarque, penche = clamp(Math.atan(v * this.tourne / 9.81) * 0.8 * clamp((v - 0.8) / 3, 0, 1), -0.36, 0.36) * droit, avance = clamp(-this.tourne * 0.06, -0.26, 0.26) * droit * clamp(v / 3, 0, 1);
    const elan = clamp(this.pousse / 10, -1, 1) * clamp(v / 1.5, 0, 1), souffle = Math.sin(this.temps * 6.4) * (1 - clamp((v - 1) / 3, 0, 1)), p = this.port;
    const voulu = (elan > 0 ? 0.32 : 0.15) * elan + this.las * (0.2 + 0.2 * (1 - clamp((v - 1) / 4, 0, 1)) + 0.06 * souffle) + p.buste * droit;
    this.buste += clamp(voulu - this.buste, -dt * 2.6, dt * 2.6);
    this.regarder(frame, k, i, d, v, dt, saut, marque);
    this.couche += clamp(penche - this.couche, -1.5 * dt, 1.5 * dt); this.appel += clamp(clamp(elan, -1, 1) * (elan > 0 ? 0.23 : 0.13) * droit - this.appel, -1.3 * dt, 1.3 * dt);
    this.serre = saut ? 1 : this.serre + clamp(clamp((pres - 0.8) / 0.7, 0.1, 1) - this.serre, -7 * dt, 2 * dt);
    const couche = this.couche * this.serre, jambes = this.appel, I = this.idx, B = this.buste;
    // Le corps pivote autour de ses appuis : le bassin part vers l'intérieur, les pieds un peu vers l'extérieur.
    if (couche) { const s = Math.sin(couche); out.p.x -= out.p.y * s * 0.62; out.p.y *= Math.cos(couche); }
    out.p.y -= 0.03 * Math.abs(jambes) / 0.2;
    const D = (b, lacet, roulis, penche) => this.reprendre(out, b, lacet, roulis, penche);
    D(I.Pelvis, avance * 0.25, couche, 0);
    D(I.Spine, avance * 0.4, couche, B * 0.2);
    D(I.Spine1, avance * 0.7, couche * 0.85, B * 0.65);
    // Arrêté, les épaules suivent le regard ; lancé, elles restent à la course et le cou fait tout.
    const epaules = avance - this.regard * (0.2 - 0.18 * clamp((v - 0.8) / 2.4, 0, 1));
    D(I.Spine2, epaules, couche * 0.7 + p.epaule, B);
    D(I.Neck, -this.regard * 0.5, couche * 0.45, B * 0.6 + this.hauteur * 0.4);
    D(I.Head, -this.regard, couche * 0.2, B * (0.25 + 1.1 * this.las) + this.hauteur + p.nuque - 0.08);
    for (const c of COTES) {
      D(I[`${c} Clavicle`], epaules, couche * 0.7 + p.epaule, B);      // les bras tiennent au cou dans ce squelette : ils suivent le buste, pas la tête
      D(I[`${c} Thigh`], 0, couche, jambes); D(I[`${c} Calf`], 0, couche, jambes);
      D(I[`${c} Foot`], 0, couche * 0.35, 0); D(I[`${c} Toe0`], 0, couche * 0.35, 0);
    }
    // Coudes : le port de chacun, et le bras extérieur qui s'ouvre dans le virage pour l'équilibre.
    const large = clamp(Math.abs(couche) * 1.3, 0, 0.4) + clamp(-elan, 0, 1) * 0.25 + 0.1 * this.las * (1 - clamp((v - 1.9) / 2, 0, 1));       // vidé, le buste tombe : les bras s'écartent un peu du short
    for (let s = 0; s < 2; s++) {
      const b = p.bras[s];
      out.q[b.haut].premultiply(b.ecart).premultiply(b.recul);
      if (large > 0.02) out.q[b.haut].premultiply(cq(b.ouvrir ??= this.ouvrir(b.haut, s)).slerp(UNITE, 1 - large));
    }
  }

  // Un quart de tour vers l'extérieur, dans le repère de l'épaule.
  ouvrir(b, s) { const W = this.W0[this.parent[b]]; return W.clone().invert().multiply(q().setFromAxisAngle(Z, s ? -1 : 1)).multiply(W); }

  // Ajoute à un os une rotation dite dans le repère du corps. Les os se donnent dans l'ordre, du bassin vers les bouts.
  reprendre(out, b, lacet, roulis, penche) {
    const p = this.parent[b], W = this.avantW ??= Array.from({ length: this.bones.length }, q), N = this.apresW ??= Array.from({ length: this.bones.length }, q), o = out.q[b];
    if (p < 0) W[b].copy(o); else W[b].copy(W[p]).multiply(o);
    N[b].setFromEuler(EULER.set(penche, lacet, roulis, 'YZX')).multiply(W[b]);
    if (p < 0) o.copy(N[b]); else o.copy(N[p]).conjugate().multiply(N[b]);
  }

  // Joueur arrêté : prêt à jouer tant que le jeu vit ; gardien qui va tirer, bras le long du corps ; ballon arrêté ou loin, il se détend, mains sur les hanches, ou sur les genoux s'il est vidé.
  attendre(out, v, i, d, dt, w, saut) {
    const A = this.gestes.attentes[i & 1], calme = (this.mort > 0.7 && d > 4 || d > 34 || this.tireur) && this.wMarque <= 0;
    this.calme = saut ? (calme ? 1 : 0) : clamp(this.calme + (calme ? 1.4 : -3.5) * dt, 0, 1);
    if (this.calme > 0) {
      const tour = Math.floor((this.temps + i * 2.3) / 7), h = Math.sin(tour * 91.7 + i * 17.3) * 9301, r = h - Math.floor(h), [a, b] = this.use ? [0.12, 0.5] : [0.45, 0.85], nom = r < a || this.tireur ? 'relax' : r < b || this.las < 0.35 ? 'hanches' : 'genoux';      // usé par le match : le plus souvent, mains sur les genoux
      if (saut || !this.pause) { this.pause = this.pauseAvant = nom; this.wPause = 1; }
      else if (nom !== this.pause && this.wPause >= 1) { this.pauseAvant = this.pause; this.pause = nom; this.wPause = 0; }
      this.wPause = Math.min(1, this.wPause + dt * 1.7);
    } else this.pause = null;
    const doux = (x) => x * x * (3 - 2 * x);
    if (w > 0) {
      this.lire(A.repos, this.temps, this.tmp);
      if (this.calme > 0) {
        if (this.wPause < 1) { this.lire(A[this.pauseAvant], this.temps, this.att); this.melanger(this.tmp, this.att, doux(this.calme)); this.lire(A[this.pause], this.temps, this.att); this.melanger(this.tmp, this.att, doux(this.calme) * doux(this.wPause)); }
        else { this.lire(A[this.pause], this.temps, this.att); this.melanger(this.tmp, this.att, doux(this.calme)); }
      }
      this.melanger(out, this.tmp, w);
    }
    // Vidé, pendant un arrêt de jeu, il marche les mains sur les hanches ; sinon, ses bras se balancent.
    if (w < 1 && this.calme > 0 && this.pause === 'hanches' && this.mort > 0.7 && this.las > 0.35 && v < 2) { this.lire(A.hanches, this.temps, this.att); this.bras2(out, this.att, doux(this.calme) * doux(this.wPause) * (1 - w) * clamp((2 - v) / 0.4, 0, 1)); }
  }

  // Les bras seuls passent à une autre pose.
  bras2(vers, depuis, w) { for (const b of this.brasOs) fondre(vers.q[b], depuis.q[b], w); }

  /** Arbitre : bras qui monte ou redescend, compté même quand il est hors de l'image. */
  signaler(signal, dt) { this.carton = signal ? Math.min((this.carton || 0) + dt, 1.3) : Math.max(0, (this.carton || 0) - dt * 2.5); }

  /** Geste d'humeur (`tete`, `proteste`, `applaudit`) : les bras seulement, les jambes continuent. */
  reagir(nom, duree, delai = 0) { this.humeur = { nom, duree, t: -delai }; }

  // Défenseur qui marque : les épaules et le regard restent au porteur. Lentement, il recule ou se décale en pas chassés ;
  // plus vite, il s'ouvre : ses hanches tournent vers sa course. Rend -1 quand la foulée se joue à reculons.
  demarche(v, marque, saut, dt) {
    this.wMarque = saut ? (marque ? 1 : 0) : clamp(this.wMarque + (marque ? 6 : -5) * dt, 0, 1);
    if (saut) this.hanches = 0;
    if (this.wMarque <= 0 && Math.abs(this.hanches) < 0.01) { this.hanches = 0; return 1; }      // il finit de se remettre de face
    let voulu = 0, m = 0;
    if (Math.hypot(this.vx, this.vz) > 0.3) {
      m = Math.atan2(this.vz, this.vx) - this.cap; m = Math.atan2(Math.sin(m), Math.cos(m));
      // Droit derrière lui, il garde le côté déjà ouvert.
      if (Math.abs(m) > 2.5 && this.ouvert && Math.sign(m) !== this.ouvert) m = this.ouvert * (2 * Math.PI - Math.abs(m)); else this.ouvert = Math.sign(m) || 1;
      voulu = clamp(m, -2.6, 2.6) * clamp((v - 2.4) / 1.4, 0, 1) * this.wMarque;
    }
    this.hanches += clamp(voulu - this.hanches, -9 * dt, 9 * dt);
    return Math.cos(m - this.hanches) < 0 ? -1 : 1;
  }

  // Hanches tournées de `this.hanches`, épaules de la moitié, tête au porteur ; un peu plus bas sur ses jambes.
  tourner(out, v) {
    if (!(this.wMarque > 0) && !this.hanches) return;
    const a = this.hanches, vite = clamp((v - 1.4) / 2, 0, 1) * this.wMarque;
    if (Math.abs(a) > 0.01) {
      out.q[0].premultiply(axe(Y, -a));
      this.tordre(out, this.idx.Spine1, a * 0.3); this.tordre(out, this.idx.Spine2, a * 0.2);
      this.tordre(out, this.idx.Head, clamp(a * 0.5, -1.2, 1.2));
    }
    out.p.y -= 0.1 * vite;
    this.incliner(out, this.idx.Spine1, 0.2 * vite);
  }

  // Un tacle change la jambe d'appui et le côté des hanches : le bassin y va à VOLTE rad/s au plus, et le geste qui suit
  // aussi. La jambe, elle, est déjà au ballon.
  sansACoup(out, geste, dt, saut) {
    const b = this.idx.Pelvis, q0 = this.dansLeCorps(out, b).multiply(this.W0inv[b]), avant = v3(0, 0, 1).applyQuaternion(q0);
    const voulu = this.cap - Math.atan2(avant.x, avant.z);
    if (saut || this.lacet === undefined) { this.lacet = voulu; this.volte = false; return; }
    const reste = Math.atan2(Math.sin(voulu - this.lacet), Math.cos(voulu - this.lacet)), max = VOLTE * dt;
    if (geste && (geste.etat === 'tackle' || Math.abs(this.hanches) > 0.3)) this.volte = true;
    else if (!geste && Math.abs(reste) <= max) this.volte = false;
    if (!this.volte || Math.abs(reste) <= max) { this.lacet = voulu; return; }
    this.lacet += Math.sign(reste) * max;
    out.q[0].premultiply(axe(Y, reste - Math.sign(reste) * max));
  }

  // Le raccord entre deux poses ne fait pas tourner le bassin plus vite que cela quand il se met à tacler.
  retenir(out, dt, saut) {
    const avant = v3(0, 0, 1).applyQuaternion(this.dansLeCorps(out, this.idx.Pelvis).multiply(this.W0inv[this.idx.Pelvis])), vu = this.cap - Math.atan2(avant.x, avant.z), reste = Math.atan2(Math.sin(vu - this.lacetVu), Math.cos(vu - this.lacetVu)), max = 1.3 * VOLTE * dt;
    if (saut || this.lacetVu === undefined || !this.volte || Math.abs(reste) <= max) { this.lacetVu = vu; return; }
    this.lacetVu += Math.sign(reste) * max; out.q[0].premultiply(axe(Y, reste - Math.sign(reste) * max)); if (this.raccord) this.raccord.prec[0].copy(out.q[0]);
  }

  // D'un geste à l'autre : quand la pose voulue saute d'une image à la suivante, l'os part de là où il était, avec son élan, et la rejoint
  // en `RACCORD.duree` s. Une pose qui avance d'elle-même, même très vite, n'est jamais touchée.
  raccorder(out, dt, saut, limite, reste) {
    const N = this.bones.length, R = this.raccord ??= { voulu: Array.from({ length: N }, q), pas: new Float32Array(N * 3), va: new Float32Array(N * 3), de: new Float32Array(N * 3), elan: new Float32Array(N * 3), t: new Float32Array(N).fill(9), T: new Float32Array(N).fill(1), prec: Array.from({ length: N }, q), y: 0, pasY: 0, deY: 0, elanY: 0, tY: 9, TY: 1, vY: 0, precY: 0, vu: 0 };
    if (saut || !R.vu) { for (let b = 0; b < N; b++) { R.voulu[b].copy(out.q[b]); R.prec[b].copy(out.q[b]); R.t[b] = 9; R.pas.fill(0); R.va.fill(0); } R.y = R.precY = out.p.y; R.pasY = R.vY = 0; R.tY = 9; R.vu = 1; return; }
    if (!(dt > 0)) { for (let b = 0; b < N; b++) out.q[b].copy(R.prec[b]); out.p.y = R.precY; return; }
    const neuf = Math.min(RACCORD.duree, Math.max(0.034, reste)), seuil =      // un ballon à jouer : la pose est juste quand il arrive
      limite * Math.max(1, dt * 60) ** 1.5, i = RQ, a = RV1, c = RV2;
    for (let b = 0; b < N; b++) {
      const k = b * 3, Q = out.q[b];
      rotation(i.copy(R.voulu[b]).invert().multiply(Q), a);                                    // le pas que fait la pose voulue
      const s = Math.hypot(a[0] - R.pas[k], a[1] - R.pas[k + 1], a[2] - R.pas[k + 2]);
      R.voulu[b].copy(Q);
      if (s > seuil) {
        // Ce qui sépare l'os affiché de la pose neuve, et la vitesse qu'il avait.
        rotation(i.copy(Q).invert().multiply(R.prec[b]), c);
        for (let j = 0; j < 3; j++) { R.de[k + j] = c[j]; R.elan[k + j] = R.va[k + j] / dt; R.pas[k + j] = 0; }
        const e = Math.hypot(R.elan[k], R.elan[k + 1], R.elan[k + 2]); if (e > 14) for (let j = 0; j < 3; j++) R.elan[k + j] *= 14 / e;
        R.t[b] = 0; R.T[b] = BRAS_OS.test(this.noms[b]) ? RACCORD.duree : neuf;
      } else for (let j = 0; j < 3; j++) R.pas[k + j] = a[j];
      const T = R.T[b];
      if (R.t[b] < T) {
        R.t[b] += dt; const u = Math.min(1, R.t[b] / T), w = 1 - u * u * (3 - 2 * u), h = T * u * (1 - u) * (1 - u);
        for (let j = 0; j < 3; j++) c[j] = R.de[k + j] * w + R.elan[k + j] * h;
        Q.multiply(deVecteur(c, i));
      }
      rotation(i.copy(R.prec[b]).invert().multiply(Q), c); for (let j = 0; j < 3; j++) R.va[k + j] = c[j];
      R.prec[b].copy(Q);
    }
    // La hauteur du bassin, de la même façon.
    const p = out.p.y - R.y; R.y = out.p.y;
    if (Math.abs(p - R.pasY) > RACCORD.hauteur * Math.max(1, dt * 60) ** 1.5) { R.deY = R.precY - out.p.y; R.elanY = clamp(R.vY / dt, -3, 3); R.tY = 0; R.TY = neuf; R.pasY = 0; } else R.pasY = p;
    const T = R.TY; if (R.tY < T) { R.tY += dt; const u = Math.min(1, R.tY / T); out.p.y += R.deY * (1 - u * u * (3 - 2 * u)) + R.elanY * T * u * (1 - u) * (1 - u); }
    R.vY = out.p.y - R.precY; R.precY = out.p.y;
  }

  // Tourne un os, et tout ce qu'il porte, autour de la verticale.
  tordre(out, b, angle) {
    const parent = this.dansLeCorps(out, this.parent[b]);
    out.q[b].copy(cq(parent).invert().multiply(axe(Y, angle)).multiply(parent).multiply(out.q[b]));
  }

  // Penche un os, et tout ce qu'il porte, vers l'avant du corps.
  incliner(out, b, angle) {
    const parent = this.dansLeCorps(out, this.parent[b]);
    out.q[b].copy(cq(parent).invert().multiply(axe(NX, -angle)).multiply(parent).multiply(out.q[b]));
  }

  // Repos, marche, trot, course : la foulée avance avec la distance parcourue, pas avec le temps.
  deplacement(v, dist, dt, out, i, d, saut) {
    const { allures: paliers } = this.gestes, der = paliers.length - 1;
    const vit = this.gestes.vitesses ??= paliers.map((c) => c.avance / c.cycle);
    let voulue = 0;
    while (voulue < der && v > vit[voulue + 1]) voulue++;
    const entre = voulue < der ? clamp((v - vit[voulue]) / (vit[voulue + 1] - vit[voulue]), 0, 1) : 0;
    // On marche ou on trottine, rarement entre les deux : le passage est court.
    voulue += voulue === this.gestes.marches - 1 ? clamp((entre - 0.3) / 0.4, 0, 1) : entre;
    // La vitesse peut changer d'un coup ; la façon de courir, elle, met un ou deux dixièmes de seconde à passer d'une allure à l'autre.
    const vif = this.allure < this.gestes.marches - 1 ? 16 : 6;                // trois allures de marche, vite traversées
    this.allure = saut || this.allure === null ? voulue : this.allure + clamp(voulue - this.allure, -vif * dt, vif * dt);
    const bas = Math.min(der, Math.floor(this.allure)), haut = Math.min(der, bas + 1);
    const w = this.allure - bas;
    let foulee = paliers[bas].avance + (paliers[haut].avance - paliers[bas].avance) * w;
    if (v < vit[0]) foulee *= 0.45 + 0.55 * Math.sqrt(v / vit[0]);
    this.phase = (((this.phase + dist / (foulee * this.root.scale.x)) % 1) + 1) % 1;
    const cycle = (c, o) => this.lire(c, ((this.phase + c.depart) % 1) * c.cycle, o);
    cycle(paliers[bas], out);
    if (w > 0) { cycle(paliers[haut], this.tmp); this.melanger(out, this.tmp, w); }
    // S'arrêter prend un dernier pas : les pieds ne se rangent pas d'un coup.
    const pose = 1 - clamp((v - 0.05) / 0.7, 0, 1);
    this.wDebout = saut ? pose : this.wDebout + clamp(pose - this.wDebout, -9 * dt, 5 * dt);
    this.attendre(out, v, i, d, dt, this.wDebout, saut);
    // Freinage : la fin de course captée, prise à la même vitesse.
    const freine = this.pousse < -3.5 && v > 0.3 && v < 3.4;
    this.wArret = clamp(this.wArret + (freine ? 8 : -6) * dt, 0, 1);
    if (this.wArret > 0) {
      const a = this.gestes.arret;
      let i = 0;
      while (i < a.images - 1 && a.vitesse[i] > v) i++;
      this.lire(a, i / a.fps, this.tmp);
      this.tmp.p.x = 0; this.tmp.p.z = 0;
      this.bras2(this.tmp, out, 1);                    // les bras captés montent au visage : ceux de la course s'ouvrent, c'est plus juste
      this.melanger(out, this.tmp, this.wArret * 0.85);
    }
  }

  // Plongeon composé : poussée sur la jambe d'appui, envol bras tendus vers le ballon, chute sur le
  // flanc, genoux ramenés, puis le gardien se relève.
  plongeon(s, frame, k, geste) {
    const t = frame[k + F.T], dur = frame[k + F.DUR] || 1, haut = clamp(frame[k + F.DIVEY], 0.25, 2.1);
    const cote = frame[k + F.SIDE] * Math.cos(frame[k + F.FACING]) >= 0 ? 1 : -1;     // +1 : vers sa droite
    const doux = (a, b) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    const pousse = doux(0, 0.09), releve = doux(dur * 0.74, dur);
    const penche = haut > 1.2 ? 1.0 : 1.34, planer = Math.max(0.3, haut - 1.12 * Math.cos(penche)), [envol, sol] = vol(t, dur, this.quand, planer - 0.2), tient = this.prise ? Math.min(1, this.prise.t / 0.2) : 0;
    s.roll = cote * ((0.3 * pousse + (penche - 0.3) * envol + (1.5 - penche) * sol) * (1 - releve) + 0.18 * releve);
    s.y = HIP - 0.2 * pousse * (1 - envol);
    s.y += (planer - s.y) * envol;
    s.y += (0.2 - s.y) * sol;
    s.y += (HIP - 0.42 - s.y) * releve;                 // il se relève en passant par l'accroupi
    s.pitch = 0; s.yaw = 0; s.twist = 0; s.nod = -0.25 * envol * (1 - releve);
    s.lean = 0.25 * pousse * (1 - envol) + (0.25 + 0.25 * tient) * sol * (1 - releve) + 0.6 * releve;
    // Jambe du côté du plongeon : ramenée ; l'autre : tendue par la poussée, puis pliée à la chute.
    const plie = 0.75 * envol, tendue = -0.25 * envol + 0.6 * sol;
    const jambe = (hanche, genou, h2, g2) => [hanche + (h2 - hanche) * releve, genou + (g2 - genou) * releve];
    const [pres, loin] = cote > 0 ? ['R', 'L'] : ['L', 'R'];
    [s[`hip${pres}`], s[`knee${pres}`]] = jambe(plie + 0.3 * pousse * (1 - envol), -(1.25 * plie + 0.6 * pousse * (1 - envol)), 1.0, -2.1);
    [s[`hip${loin}`], s[`knee${loin}`]] = jambe(tendue, -(0.15 + 0.9 * sol), 1.5, -2.0);
    s.hipLX = 0.1; s.hipRX = -0.1;
    // Bras tendus vers le ballon, puis repliés dessus s'il l'a capté ; sinon une main au sol pour se relever.
    const tendus = envol * (1 - releve) * (1 - tient);
    s.shL = s.shR = 2.55 * tendus + 0.4 + 0.75 * tient; s.shLX = -0.12; s.shRX = 0.12; s.elL = s.elR = 0.5 - 0.35 * tendus + 0.9 * tient;
    uneMain(s, geste, cote, tendus);
    return s;
  }

  // Tacle glissé et chute : au sol, puis on se relève en passant par l'accroupi.
  auSol(s, etat, t, dur) {
    const glisse = etat === 'slide', e = clamp(glisse ? t / 0.23 : t / Math.min(0.28, dur * 0.28), 0, 1);
    const bas = glisse
      ? { pitch: 1.3, y: HIP - 0.72, roll: 0.25, hipR: 0.35, hipL: -0.15, kneeR: -0.05, kneeL: -1.6, lean: 0.25, shLX: -1.2, shRX: 0.9, shL: -0.6, shR: -0.6, elL: 0.3, elR: 0.3, nod: 0.35 }
      : { pitch: -1.45, y: HIP - 0.72, roll: 0, vrille: 0, hipL: 0.02, hipR: -0.06, kneeL: -0.1, kneeR: -0.22, lean: 0, shLX: -0.4, shRX: 0.4, shL: 2.1, shR: 1.8, elL: 0.6, elR: 0.6, nod: -0.3 };
    // Fauché pour de bon : il roule sur le côté, ramène la jambe touchée et se tient la cheville.
    const m = !glisse && dur > 0.8 ? clamp((t - 0.24) / 0.34, 0, 1) : 0, roule = m * m * (3 - 2 * m);
    if (roule > 0) {
      const berce = Math.sin(t * 6.5) * 0.1;
      const cote = { pitch: -1.52, y: HIP - 0.72, roll: 0, vrille: 1.28 + berce * 0.6, hipL: 1.8 + berce, hipR: 0.4, kneeL: -1.85, kneeR: -0.7, lean: 0.95 + berce, shLX: 0.1, shRX: 0.15, shL: 0.9, shR: 1.7, elL: 0.3, elR: 1.6, nod: 0.35 };
      for (const j in bas) bas[j] += (cote[j] - bas[j]) * roule;
    }
    this.cheville = roule * (1 - clamp((t - dur + 0.34) / 0.12, 0, 1));
    const accroupi = { vrille: 0, pitch: 0, y: HIP - 0.42, roll: 0, hipL: 1.5, hipR: 1.0, kneeL: -2, kneeR: -2.1, lean: 0.6, shLX: -0.25, shRX: 0.25, shL: 0.5, shR: 0.3, elL: 0.5, elR: 0.5, nod: -0.2 };
    const x = clamp((t - dur + 0.28) / 0.28, 0, 1), r = x * x * (3 - 2 * x);
    for (const j in bas) {
      const debout = j === 'y' ? HIP : 0;
      const v = debout + (bas[j] - debout) * e;
      s[j] = v + (accroupi[j] - v) * r;
    }
    s.yaw = 0; s.twist = 0; s.hipLX = 0.06; s.hipRX = -0.06;
    return s;
  }

  // Des gants de gardien, plus larges et plus longs que des mains nues : tout ce qui suit le poignet grandit d'autant.
  ganter(skeleton) {
    const grand = new THREE.Matrix4().makeScale(GANTS, GANTS, GANTS), dedans = this.noms.map((n, i) => { for (let b = i; b >= 0; b = this.parent[b]) if (/ Hand$/.test(this.noms[b])) return b; return -1; });
    this.bones.forEach((b, i) => {
      if (dedans[i] < 0) return;
      if (dedans[i] !== i) b.position.multiplyScalar(GANTS);
      skeleton.boneInverses[i].premultiply(grand);
    });
  }

  // Pose calculée du jeu (chute, tacle glissé, tête, célébration…) reportée sur le squelette.
  calculee(s, out) {
    const racine = axe(Y, s.yaw).multiply(axe(Z, s.roll)).multiply(axe(NX, s.pitch));
    if (s.vrille) racine.multiply(axe(Y, s.vrille));        // autour du corps allongé
    const fig = (parent, parX, parY, parZ) => cq(parent).multiply(axe(Z, parX)).multiply(axe(Y, parY)).multiply(axe(NX, parZ));
    const torse = fig(racine, 0, s.twist, -s.lean);
    const demi = fig(racine, 0, s.twist * 0.5, -s.lean * 0.5);
    const delta = {
      Pelvis: racine, Spine: racine, Spine1: demi, Spine2: torse, Neck: torse,
      Head: cq(torse).multiply(axe(Y, -s.twist * 0.6)).multiply(axe(NX, -s.nod + s.lean * 0.6)),
    };
    const pend = {};
    for (const c of COTES) {
      const L = c === 'L';
      const cuisse = cq(racine).multiply(axe(Z, L ? s.hipLX : s.hipRX)).multiply(axe(NX, L ? s.hipL : s.hipR));
      const genou = L ? s.kneeL : s.kneeR;
      delta[`${c} Thigh`] = cuisse;
      delta[`${c} Calf`] = cq(cuisse).multiply(axe(NX, genou));
      delta[`${c} Foot`] = cq(delta[`${c} Calf`]).multiply(axe(NX, -genou * 0.25 - (L ? s.hipL : s.hipR) * 0.25));
      delta[`${c} Toe0`] = delta[`${c} Foot`];
      const bras = cq(torse).multiply(axe(Z, -(L ? s.shLX : s.shRX))).multiply(axe(NX, L ? s.shL : s.shR));
      delta[`${c} Clavicle`] = torse;
      pend[`${c} UpperArm`] = cq(bras).multiply(this.pend[c].haut);
      pend[`${c} Forearm`] = cq(bras).multiply(axe(NX, L ? s.elL : s.elR)).multiply(this.pend[c].avant);
      pend[`${c} Hand`] = pend[`${c} Forearm`];
    }
    const monde = [];
    for (let b = 0; b < this.bones.length; b++) {
      const nom = this.noms[b];
      monde[b] = cq(pend[nom] || delta[nom]).multiply(this.W0[b]);
      const p = this.parent[b];
      out.q[b].copy(p < 0 ? monde[b] : cq(monde[p]).invert().multiply(monde[b]));
    }
    out.p.set(0, s.y - HIP + 0.86, 0);
    out.appuis = 0;
  }

  // Résout un membre à deux os (hanche-genou-cheville ou épaule-coude-poignet) pour que son bout atteigne `but`.
  membre(os0, os1, os2, but) {
    const H = ou(os0), K = ou(os1), A = ou(os2);
    const a = H.distanceTo(K), b = K.distanceTo(A);
    const d = clamp(H.distanceTo(but), Math.abs(a - b) + 0.01, (a + b) * 0.999);
    const angle = (l) => Math.acos(clamp((a * a + b * b - l * l) / (2 * a * b), -1, 1));
    // Le genou se plie dans son propre plan ; membre tendu, autour de l'axe du corps.
    const n = cv(K).sub(H).cross(cv(A).sub(K));
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0).applyQuaternion(this.root.quaternion);
    n.normalize();
    const tourner = (os, rot) => {
      const monde = tourne(os);
      const parent = tourne(os.parent);
      os.quaternion.copy(parent.invert().multiply(rot.multiply(monde)));
      os.suivre(this.root.scale.x);
    };
    tourner(os1, axe(n, angle(H.distanceTo(A)) - angle(d)));
    const A2 = ou(os2);
    tourner(os0, q4().setFromUnitVectors(A2.sub(H).normalize(), cv(but).sub(H).normalize()));
  }

  // Jambe : ce sont les orteils qui atteignent le point voulu, le pied garde son orientation.
  jambe(c, cible, poids) {
    if (!(poids > 0)) return;
    const mollet = this.bones[this.idx[`${c} Calf`]], pied = this.bones[this.idx[`${c} Foot`]];
    const T = this.orteil(c, v3());
    const but = ou(pied).add(cv(cible).sub(T).multiplyScalar(poids));
    const assiette = tourne(pied);
    this.membre(this.bones[this.idx[`${c} Thigh`]], mollet, pied, but);
    pied.quaternion.copy(tourne(mollet).invert().multiply(assiette));
    pied.suivre(this.root.scale.x);
  }

  // Ballon plus loin que les bras : le buste se penche vers lui.
  pencher(ballon, poids) {
    const E = this.root.scale.x, dos = this.bones[this.idx.Spine1];
    const pivot = ou(dos);
    const epaules = COTES.reduce((m, c) => m.add(ou(this.bones[this.idx[`${c} UpperArm`]])), v3()).multiplyScalar(0.5);
    const loin = epaules.distanceTo(ballon) / E;
    if (loin < 0.5 || loin > 1.4) return;
    const a = epaules.sub(pivot).normalize(), b = cv(ballon).sub(pivot).normalize();
    const angle = Math.min(a.angleTo(b), 0.7) * clamp((loin - 0.5) / 0.2, 0, 1) * clamp((1.4 - loin) / 0.3, 0, 1) * poids;
    const n = a.cross(b);
    if (angle < 0.01 || n.lengthSq() < 1e-6) return;
    const monde = axe(n.normalize(), angle).multiply(tourne(dos));
    dos.quaternion.copy(tourne(dos.parent).invert().multiply(monde));
    dos.suivre(this.root.scale.x);
  }

  // Au tacle, deux têtes ne se touchent pas : celui qui tacle écarte le buste, juste assez.
  degager(autre) {
    const E = this.root.scale.x, dos = this.bones[this.idx.Spine1], T = ou(this.bones[this.idx.Head]), A = ou(autre.bones[autre.idx.Head]), haut = T.y - A.y, plat = Math.hypot(T.x - A.x, T.z - A.z);
    const voulu = Math.sqrt(Math.max(0, (TETES * E) ** 2 - haut * haut));
    if (plat >= voulu || plat < 1e-3) return;
    const pivot = ou(dos), but = v3(A.x + (T.x - A.x) * voulu / plat, T.y, A.z + (T.z - A.z) * voulu / plat);
    const monde = q4().setFromUnitVectors(cv(T).sub(pivot).normalize(), but.sub(pivot).normalize()).multiply(tourne(dos));
    dos.quaternion.copy(tourne(dos.parent).invert().multiply(monde));
    dos.suivre(E);
    this.root.finir(this.bones);
  }

  // Les deux mains de part et d'autre du ballon. Hors de portée, elles se tendent vers lui.
  // `gauche` < 1 : la main gauche lâche le ballon, la droite le porte seule (relance).
  // `poings` : les deux gants joints derrière le ballon, qu'ils frappent.
  mains(ballon, poids, portee = 1.3, gauche = 1, poings = false) {
    if (!(poids > 0)) return null;
    const E = this.root.scale.x, manque = v3();
    if (gauche === 1) this.pencher(ballon, poids);
    const S = COTES.map((c) => ou(this.bones[this.idx[`${c} UpperArm`]]));
    const large = cv(S[0]).sub(S[1]).normalize();
    COTES.forEach((c, s) => {
      const w = poids * (s ? 1 : gauche) * clamp((portee - ballon.distanceTo(S[s]) / E) / 0.3, 0, 1);
      if (w <= 0) return;
      const main = this.bones[this.idx[`${c} Hand`]];
      const but = cv(ballon).addScaledVector(large, poings ? (s ? -0.055 : 0.055) : s ? -0.13 * gauche : 0.13).addScaledVector(cv(ballon).sub(S[s]).normalize(), poings ? -0.15 : -0.09);
      this.membre(this.bones[this.idx[`${c} UpperArm`]], this.bones[this.idx[`${c} Forearm`]], main, ou(main).lerp(but, w));
      if (w > 0.3) manque.addScaledVector(but.sub(ou(main)), 0.5);
    });
    return manque;      // ce qui sépare encore les mains du ballon
  }

  // Une seule main, ou une seule jambe, va au ballon ; le corps s'incline avec elle. `s` : 0 à gauche, 1 à droite.
  tendre(ballon, poids, s, pied) {
    const E = this.root.scale.x, c = COTES[s];
    if (pied) {
      const P = this.orteil(c, v3()), H = ou(this.bones[this.idx[`${c} Thigh`]]), but = cv(ballon).addScaledVector(cv(ballon).sub(H).normalize(), -0.1);
      but.y = Math.max(this.sol * E + 0.06, but.y); this.jambe(c, P.lerp(but, poids), 1);
      return but.sub(this.orteil(c, v3()));
    }
    this.pencher(ballon, poids);
    const S = ou(this.bones[this.idx[`${c} UpperArm`]]), main = this.bones[this.idx[`${c} Hand`]], but = cv(ballon).addScaledVector(cv(ballon).sub(S).normalize(), -0.17);
    this.membre(this.bones[this.idx[`${c} UpperArm`]], this.bones[this.idx[`${c} Forearm`]], main, ou(main).lerp(but, poids));
    return but.sub(ou(main));
  }

  // Le point que visent les mains d'un gardien battu : devant le ballon, du côté de ses épaules, et plus haut si le ballon est au sol.
  aCote(p) {
    const E = this.root.scale.x, S = COTES.reduce((m, c) => m.add(ou(this.bones[this.idx[`${c} UpperArm`]])), v3()).multiplyScalar(0.5), d = S.sub(p); d.x = 0;
    if (p.y < 0.5) d.y = Math.max(d.y, 0.5 * Math.abs(d.z));
    return cv(p).addScaledVector(d.normalize(), A_COTE * E);
  }

  // Où et quand (s) le ballon arrivera à hauteur du gardien ; null s'il ne vient pas vers lui.
  arrivee(frame, x, z, cap, debout, saute) {
    const c = Math.cos(cap), n = Math.sin(cap), B = BALL_AT;
    // Ballon presque arrêté qu'il va ramasser en courant : c'est sa course à lui qui les rapproche.
    const libre = frame[B + 1] < 0.7 && Math.hypot(frame[B + 3], frame[B + 5]) < 9 && Math.hypot(this.vx, this.vz) > 1;
    const vit = -((frame[B + 3] - (libre ? this.vx : 0)) * c + (frame[B + 5] - (libre ? this.vz : 0)) * n);
    // Debout, il prend le ballon devant lui, à bout de bras : là où la simulation le lui donne (keeper.js).
    let devant = libre ? 0.75 : 0.3;
    if ((debout || saute) && !libre && vit >= 3) {
      const r = saute ? 0.5 : Math.hypot(frame[B + 3], frame[B + 4], frame[B + 5]) < 9 ? 0.95 : 0.52, s = ((frame[B] - x) * c + (frame[B + 2] - z) * n) / vit, cote = -(frame[B] + frame[B + 3] * s - x) * n + (frame[B + 2] + frame[B + 5] * s - z) * c;
      devant = clamp(Math.sqrt(Math.max(0, r * r - cote * cote)), 0.25, 0.62);
    }
    const loin = (frame[B] - x) * c + (frame[B + 2] - z) * n - devant;
    if (vit < 3 || loin < -0.6) return null;
    const dans = Math.max(0, loin / vit);
    const p = new THREE.Vector3(frame[B] + frame[B + 3] * dans, Math.max(0.12, frame[B + 1] + frame[B + 4] * dans - 4.9 * dans * dans), frame[B + 2] + frame[B + 5] * dans);
    return { p, dans, cote: -(p.x - x) * n + (p.z - z) * c };       // cote > 0 : à sa droite
  }

  // Ballon capté : il quitte sa trajectoire, vient contre la poitrine et suit le corps jusqu'à la
  // relance. La simulation garde sa propre position ; ceci ne change que le dessin.
  // `lancer` : avancement du geste de relance (0 à 1), `par` : 1 par-dessus l'épaule, 0 au ras du sol.
  porter(frame, tenu, dt, lancer = 0, par = 0, pied = -1, cote = this.cap) {
    const sim = new THREE.Vector3(frame[BALL_AT], frame[BALL_AT + 1], frame[BALL_AT + 2]);
    if (pied >= 0) {
      // Dégagement : il lâche le ballon, qui tombe devant lui jusqu'au pied qui part.
      const E = this.root.scale.x;
      // Du côté où il va partir, choisi une fois pour toutes, sans traverser le corps quand celui-ci n'a pas fini de se tourner.
      if (!this.chute) this.chute = { de: (this.vu ?? sim).clone(), bout: new THREE.Vector3(), vers: this.cap + clamp(Math.atan2(Math.sin(cote - this.cap), Math.cos(cote - this.cap)), -1.3, 1.3) };
      const vers = this.chute.vers;
      this.chute.bout.set(this.x + Math.cos(vers) * 0.62 * E, 0.46 * E, this.z + Math.sin(vers) * 0.62 * E);
      this.prise = this.lache = null;
      return (this.vu = this.chute.de.clone().lerp(this.chute.bout, pied));
    }
    if (tenu) {
      const buste = this.bones[this.idx.Spine2];
      const oriente = tourne(buste).multiply(this.W0inv[this.idx.Spine2]);
      const local = (y, avant) => new THREE.Vector3(0, y, avant).applyQuaternion(oriente).multiplyScalar(this.root.scale.x);
      const contre = new THREE.Vector3().copy(ou(buste)).add(local(-0.02, 0.3));
      if (!this.prise) this.prise = { t: 0, de: this.vu && this.vu.distanceTo(contre) < 2.5 ? this.vu.clone() : null };
      const u = clamp(this.prise.t / 0.24, 0, 1), e = u * u * (3 - 2 * u);
      this.prise.t += dt;
      if (this.prise.de) contre.lerp(this.prise.de, 1 - e).add(local(0, 0.12 * Math.sin(Math.PI * e)));
      // Ce sont les bras qui portent le ballon : il n'est jamais plus loin que les mains ne peuvent aller.
      if (this.prise.de && this.prise.t < 0.6) {
        const epaules = COTES.reduce((m, c) => m.add(ou(this.bones[this.idx[`${c} UpperArm`]]).multiplyScalar(0.5)), new THREE.Vector3());
        const vers = contre.clone().sub(epaules), loin = vers.length(), bras = 0.56 * this.root.scale.x;
        if (loin > bras) contre.lerp(epaules.addScaledVector(vers, bras / loin), clamp(this.prise.t / 0.08, 0, 1));
      }
      if (lancer > 0) {
        // De la poitrine à la main droite en arrière, puis vers l'avant : il quitte la main là où la simulation le lâche.
        const E = this.root.scale.x, ici = (cote, y, avant) => new THREE.Vector3(-cote * E, y * E, avant * E).applyQuaternion(this.root.quaternion).add(this.root.position);
        const arriere = par ? ici(0.42, 1.72, -0.22) : ici(0.34, 0.62, -0.42), bout = par ? ici(0.24, 1.95, 0.42) : ici(0.2, 0.33, 0.62);
        const p1 = clamp(lancer / 0.55, 0, 1), p2 = clamp((lancer - 0.55) / 0.45, 0, 1);
        contre.lerp(arriere, p1 * p1 * (3 - 2 * p1)).lerp(bout, p2 * p2);
      }
      contre.y = Math.max(contre.y, 0.13);
      // À la prise, le ballon rejoint les gants d'un trait continu, jamais d'un bond.
      if (this.prise.de && this.prise.t < 0.6) { const saut = this.vu.distanceTo(contre), max = RATTRAPE * dt; if (saut > max) contre.lerpVectors(this.vu, contre, max / saut); }
      this.vu = contre;
      this.lache = null;
      return contre;
    }
    if (this.prise || this.chute) {
      const ecart = this.vu.clone().sub(sim);
      this.lache = ecart.length() < 2.2 ? { t: 0, ecart } : null;
      this.prise = this.chute = null;
    }
    this.vu = sim;
    if (!this.lache) return null;
    this.lache.t += dt;
    const r = 1 - this.lache.t / 0.12;
    if (r <= 0) { this.lache = null; return null; }
    this.vu = sim.clone().addScaledVector(this.lache.ecart, r);
    return this.vu;
  }

  // Avant un coup de pied, le corps se place pour que le pied du geste arrive sur le ballon.
  approche(frame, g, dt, k, tete) {
    const but = new THREE.Vector3();
    if (tete) but.copy(this.approcheTete(frame, k, dt)); else this.deltaTete = null;
    if (g && g.etat !== 'arme' && g.etat !== 'mains') {
      const clip = this.gestes[g.nom];
      const u = g.t - clip.cle - (g.leve || 0);       // temps du geste par rapport à l'instant de contact
      if (!g.fini && u <= 0) {
        const E = this.root.scale.x, cap = this.cap;
        const pied = new THREE.Vector3(clip.contact[0] * E, 0, clip.contact[2] * E).applyQuaternion(this.root.quaternion).add(this.root.position);
        const delta = new THREE.Vector3(frame[BALL_AT] - Math.cos(cap) * 0.08 - pied.x, 0, frame[BALL_AT + 2] - Math.sin(cap) * 0.08 - pied.z);
        if (g.etat === 'tackle' && delta.length() > 0.35 && frame[BALL_AT + 1] < 0.6) {
          // Ballon passé à côté de lui : le corps suit la jambe qui se tend de ce côté.
          delta.set(frame[BALL_AT] - this.root.position.x, 0, frame[BALL_AT + 2] - this.root.position.z);
          delta.setLength(clamp(delta.length() - 0.6 * E, 0, 0.35));
        }
        if (delta.length() > 0.8 || frame[BALL_AT + 1] > 1) delta.set(0, 0, 0);
        else if (delta.length() > 0.35) delta.setLength(0.35);
        if (g.etat === 'tackle') this.sansHeurter(frame, k, delta);
        g.delta = delta;
      }
      if (g.delta && g.etat !== 'arme') but.copy(g.delta).multiplyScalar(u < 0 ? g.etat === 'tackle' ? clamp(g.tJeu / g.contact, 0, 1) : clamp(1 + u / Math.max(0.06, Math.min(g.contact, 0.25)), 0, 1) : clamp(1 - u / 0.35, 0, 1));
    }
    // Gardien : ce qui manque à sa main ou à son pied pour être au ballon.
    if (this.tend.w > 0) but.addScaledVector(this.tend.manque, this.tend.w);
    // Touche de conduite un peu loin : le buste suit la jambe qui s'allonge.
    if (this.touche && this.touche.w > 0 && this.touche.loin > 0) { but.addScaledVector(this.touche.vers, this.touche.loin * this.touche.w); this.sansHeurter(frame, k, but); }
    // Jamais plus de 5 m/s (7 pour une tête, 8 pour un tacle, très brefs) : le corps glisse vers sa place, il n'y saute pas.
    const pas = but.sub(this.decal);
    const max = (g && g.etat === 'tackle' ? 8 : tete || this.touche || this.tend.w > 0 ? 7 : 5) * dt;
    // Gardien : le corps prend son élan, il ne part pas à pleine vitesse en une image.
    const permis = this.tend.w > 0 && dt > 0 ? Math.min(max, (this.vDecal || 0) + ELAN_CORPS * dt * dt) : max;
    if (pas.length() > permis) pas.setLength(permis);
    this.vDecal = pas.length();
    this.decal.add(pas);
    if (this.decal.lengthSq() < 1e-8) return;
    this.root.position.add(this.decal);
    this.root.decaler(this.bones, this.decal.x, this.decal.y, this.decal.z);
  }

  // Plongeon coupé net (coup de sifflet, ballon en main) : la hauteur qu'il avait encore se perd en un instant, pas d'une image à l'autre.
  lever(dt, saut) {
    const C = this.retombee; C.t = -1; if (saut || Math.abs(C.d) < 0.004) { C.d = 0; return; }
    C.d -= Math.sign(C.d) * Math.min(Math.abs(C.d), 2.2 * dt); this.root.position.y += C.d; this.root.decaler(this.bones, 0, C.d, 0);
  }

  // Le ballon est passé : le gardien qui plongeait retombe, de la hauteur où il est et à la vitesse qu'il a. L'herbe l'amortit ; rien ne le
  // retient en l'air, rien ne le rappelle vers le haut.
  tomber(t, dur, dt) {
    const E = this.root.scale.x, y = this.bones[0].lieu.y, C = this.retombee ??= { y, v: 0, actif: false, t: -1, g: 9.81, d: 0 }, sol = 0.145 * E;
    if (t < C.t || C.t < 0) { C.y = y; C.v = 0; C.actif = false; C.d = 0; }
    C.t = t; if (!(dt > 0)) return;
    if (!C.actif && t > this.quand && (t > sommet(this.quand) || this.decal.y < -0.04)) { C.actif = true; C.v = clamp(C.v, -5, 4); C.g = Math.max(9.81, 2.8 * (C.y - sol) / Math.max(0.12, dur * 0.72 - t) ** 2); }
    if (!C.actif) { const bas = Math.max(y, sol); if (bas > y) { this.root.position.y += bas - y; this.root.decaler(this.bones, 0, bas - y, 0); } C.v = (bas - C.y) / dt; C.y = bas; return; }
    C.v = Math.max(C.v - (C.g + Math.max(0, C.v) * 14) * dt, -(C.y - sol) / AMORTI);
    C.y = Math.max(sol, C.y + C.v * dt);
    // Posé, il se relève avec son geste.
    const d = C.d = (C.y - y) * (1 - clamp((t - dur * 0.68) / 0.1, 0, 1)); this.root.position.y += d; this.root.decaler(this.bones, 0, d, 0);
  }

  // Le corps ne glisse pas jusque dans un autre joueur : la jambe fait le reste.
  sansHeurter(frame, k, delta) {
    for (let j = 0; j < 22; j++) {
      const l = j * STRIDE;
      if (l === k || !frame[l + F.ON]) continue;
      const x = frame[l] - this.root.position.x, z = frame[l + 1] - this.root.position.z, d = Math.hypot(x, z);
      if (d > 1.3) continue;
      const min = Math.min(d, 0.82);
      for (let n = 0; n < 6 && Math.hypot(x - delta.x, z - delta.z) < min; n++) delta.multiplyScalar(0.75);
      if (Math.hypot(x - delta.x, z - delta.z) < min) delta.set(0, 0, 0);
    }
  }

  // Pied planté loin derrière ou sur le côté : c'est le bassin qui descend un peu, pas le pied qui glisse.
  plier(dt, sol, E, chasse) {
    let manque = 0;
    const peut = Math.min(0.05, this.baisse + (chasse ? 0.8 : 0.35) * dt);           // il descend en douceur, jamais d'un coup
    for (let s = 0; s < 2; s++) {
      const ver = this.verrou[s], c = COTES[s];
      if (!ver || !ver.actif || !chasse && !((this.loco.appuis >> s) & 1)) continue;       // le pied qui va partir ne tire plus le bassin vers le bas
      const H = ou(this.bones[this.idx[`${c} Thigh`]]), A = ou(this.bones[this.idx[`${c} Foot`]]), T = this.orteil(c, v3());
      const x = ver.x + A.x - T.x - H.x, z = ver.z + A.z - T.z - H.z, y = sol + A.y - T.y, max = this.longueur * E * 0.995, plat = x * x + z * z;
      const m = plat < max * max ? H.y - y - Math.sqrt(max * max - plat) : 9;
      // Trop loin : la jambe a fini de pousser, le pied quitte l'herbe.
      if (m > peut + 0.004) ver.actif = false; else manque = Math.max(manque, Math.min(m, peut));
    }
    this.baisse = Math.max(manque, this.baisse - 0.5 * dt);
    if (this.baisse > 0.0005) { this.bones[0].position.y -= this.baisse / E; this.root.decaler(this.bones, 0, -this.baisse, 0); }
  }

  // La jambe du geste : celle de la capture ; pour un tacle de côté ou hanches ouvertes, celle qui est du côté du ballon.
  jambeDuGeste(g) { return g.pied ?? this.gestes[g.nom].pied; }

  orteil(c, out) { return ou(this.bones[this.idx[`${c} Toe0`]], out); }

  // Jeu de tête : élan des bras, corps en arc, puis coup de rein au contact. Le saut met le front à hauteur du ballon.
  tete(s, frame, k) {
    const t = frame[k + F.T], contact = frame[k + F.CONTACT] || 0.1, dur = frame[k + F.DUR] || 0.5, reste = Math.max(0, contact - t);
    if (t < contact - 0.001 || this.yTete === null) this.yTete = frame[BALL_AT + 1] + frame[BALL_AT + 4] * reste - 4.9 * reste * reste;
    const haut = clamp(this.yTete / this.root.scale.x - 1.7, 0.05, 0.62);
    const u = clamp(t / contact, 0, 1), w = clamp((t - contact) / Math.max(0.05, dur - contact), 0, 1), avant = t < contact;
    const saut = avant ? u * (2 - u) : 1 - w * w, coup = clamp(w / 0.22, 0, 1), fin = 1 - clamp((w - 0.55) / 0.45, 0, 1);
    s.pitch = 0; s.roll = 0; s.y = HIP + haut * saut - 0.1 * Math.sin(Math.PI * clamp((w - 0.8) / 0.2, 0, 1));
    s.lean = avant ? -0.4 * u : (-0.4 + 0.95 * coup) * fin; s.nod = avant ? -0.15 * u : (0.35 * coup - 0.1) * fin;
    const force = 0.35 + haut;                               // plus il saute, plus le geste est ample
    s.hipL = (avant ? -0.45 * u : -0.45 + 0.8 * coup) * force * (avant ? 1 : fin); s.hipR = s.hipL - 0.18 * saut;
    s.kneeL = -(1.5 * force) * saut * (avant ? 1 : 1 - 0.6 * coup) - 0.05; s.kneeR = s.kneeL * 0.75;
    // Coudes pliés, avant-bras devant la poitrine ; au coup de tête les bras tirent vers l'arrière, sans s'ouvrir.
    s.shL = (avant ? 0.95 * u : 0.95 - 1.15 * coup) * (avant ? 1 : fin); s.shR = s.shL * 0.85;
    s.shLX = -0.2 * saut - 0.1; s.shRX = 0.2 * saut + 0.1; s.elL = 0.4 + 1.35 * (avant ? u : fin); s.elR = s.elL * 0.95;
    return s;
  }

  // Prise en l'air : le saut met les gants, bras tendus, exactement à la hauteur du ballon.
  saisie(s, frame, k) {
    const t = frame[k + F.T], contact = frame[k + F.CONTACT] || 0.2, reste = Math.max(0, contact - t);
    const libre = frame[BALL_AT + 3] || frame[BALL_AT + 4] || frame[BALL_AT + 5];
    if ((libre && t < contact + 0.03) || this.yPrise === null) this.yPrise = frame[BALL_AT + 1] + frame[BALL_AT + 4] * reste - 4.9 * reste * reste;
    const haut = clamp(this.yPrise / this.root.scale.x - 1.98, 0.03, 0.76), prevu = 0.1 + frame[k + F.AY];
    s.y += (haut - prevu) * Math.max(0, (s.y - HIP) / Math.max(0.1, prevu));
    return s;
  }

  // Le corps se décale pour que le front soit derrière le ballon à l'instant du contact.
  approcheTete(frame, k, dt) {
    const t = frame[k + F.T], contact = frame[k + F.CONTACT] || 0.1, u = t - contact, E = this.root.scale.x;
    // À l'image du contact le ballon est déjà reparti : on garde le point prévu juste avant.
    if (u < -0.001 || !this.deltaTete) {
      const reste = Math.max(0, -u), front = ou(this.bones[this.idx.Head]);
      const bx = frame[BALL_AT] + frame[BALL_AT + 3] * reste, bz = frame[BALL_AT + 2] + frame[BALL_AT + 5] * reste;
      this.pointTete = new THREE.Vector3(bx, frame[BALL_AT + 1] + frame[BALL_AT + 4] * reste - 4.9 * reste * reste, bz);
      const delta = new THREE.Vector3(bx - Math.cos(this.cap) * 0.19 * E - front.x, 0, bz - Math.sin(this.cap) * 0.19 * E - front.z);
      this.deltaTete = delta.length() > 1.1 ? delta.set(0, 0, 0) : delta.length() > 0.6 ? delta.setLength(0.6) : delta;
    }
    return this.deltaTete.clone().multiplyScalar(u < 0 ? clamp(1 + u / contact, 0, 1) : clamp(1 - u / 0.35, 0, 1));
  }

  /**
   * Met le joueur dans l'état de l'image `frame` (acteur i). `acteur` donne l'orientation lissée
   * et la pose calculée du jeu, qui sert aux états sans geste capté.
   */
  update(frame, k, i, acteur, dt) {
    const x = frame[k + F.X], z = frame[k + F.Z], v = frame[k + F.SPEED];
    // Replacé d'un coup (remise en jeu, ralenti) : il repart d'une pose nette, sans glisser jusque-là.
    const saut = this.x === null || Math.hypot(x - this.x, z - this.z) > Math.max(0.6, 24 * dt);
    if (saut) { this.reset(); this.vit = v; }
    const dist = saut ? 0 : Math.hypot(x - this.x, z - this.z);
    // Vitesse vue à l'image : le pied qui va au ballon avance avec le corps.
    this.vx = saut || !(dt > 0) ? 0 : (x - this.x) / dt; this.vz = saut || !(dt > 0) ? 0 : (z - this.z) / dt;
    this.x = x; this.z = z;
    if (dt > 0) {
      const pousse = clamp((v - this.vit) / dt, -15, 15);
      this.pousse += (pousse - this.pousse) * Math.min(1, dt * 12);
      this.vit = v;
    }
    this.temps += dt;
    // Le corps tourne moins vite que la simulation quand il est à l'arrêt : sinon il pivote d'un bloc.
    const reste = Math.atan2(Math.sin(acteur.facing - this.cap), Math.cos(acteur.facing - this.cap));
    const vite = this.geste && this.geste.etat !== 'arme' && !this.geste.fini ? 16 : 6.5 + Math.min(v, 4) * 1.6;
    // Volée : le corps s'ouvre vers le but pendant tout l'élan, d'un mouvement égal.
    const elan = frame[k + F.CONTACT] - frame[k + F.T];
    // Tir armé, ballon en l'air qui arrive : il commence à s'ouvrir avant même que la touche soit relâchée.
    const loinBalle = Math.hypot(frame[BALL_AT] - x, frame[BALL_AT + 2] - z), vient0 = this.balle && dt > 0 ? (this.balle.d - loinBalle) / dt : 0;
    const dansBalle = vient0 > 3 ? Math.max(0, loinBalle - 0.45) / vient0 : loinBalle < 1 ? 0.03 : 9;
    const vers = Math.atan2(frame[k + F.AZ], frame[k + F.AX]) - this.cap, ouvre = Math.atan2(Math.sin(vers), Math.cos(vers));
    const etat0 = STATE_NAMES[stateOf(frame, k, i)];
    if (!saut && etat0 === 'loco' && frame[k + F.PREP] === 2 && frame[BALL_AT + 1] > 0.45 && dansBalle < 0.2) this.cap += clamp(ouvre * Math.min(1, dt / (dansBalle + 0.03)), -14 * dt, 14 * dt);
    else if (!saut && etat0 === 'volley' && elan > 0) this.cap += reste * Math.min(1, dt / (elan + dt));
    else this.cap = saut ? acteur.facing : this.cap + clamp(reste, -vite * dt, vite * dt) * Math.min(1, 0.35 + Math.abs(reste) * 2);

    const etat = STATE_NAMES[stateOf(frame, k, i)];
    this.tacleT = etat === 'tackle' ? 0.4 : Math.max(0, (this.tacleT || 0) - dt);
    const t = frame[k + F.T], trap = frame[k + F.TRAP], prep = frame[k + F.PREP], prepT = frame[k + F.PREPT];
    const marque = i < 22 && i % 11 !== 0 && etat === 'loco' && frame[k + F.MARQUE] > 0.5;
    this.tireur = i < 22 && i % 11 === 0 && frame[k + F.APPEL] < 0;      // gardien qui va frapper le ballon du pied
    const sens = this.demarche(v, marque, saut, dt);
    this.deplacement(v, dist * sens, dt, this.loco, i, loinBalle, saut);
    this.tourner(this.loco, v);
    // Dans tous les états : un geste, une glissade ou un plongeon se mêle à la foulée, il ne la redresse pas d'un coup.
    this.vivre(this.loco, v, frame, k, i, loinBalle, dt, saut, marque);

    // ---- Geste capté en cours.
    const nomGeste = CAPTES[etat];
    // Temps avant que le ballon arrive dans les pieds (s), -1 s'il ne vient pas.
    let arrive = -1;
    const bx = frame[BALL_AT], bz = frame[BALL_AT + 2], d = Math.hypot(bx - x, bz - z);
    if (this.balle && dt > 0) {
      const approche = (this.balle.d - d) / dt;
      if (approche > 3 && d > 0.4 && (d - 0.4) / approche < 0.14) arrive = (d - 0.4) / approche;
      // Un ballon vif se prend à bout de jambe, et il peut passer de côté : l'instant où il entre à portée du pied, ou celui où il passe au plus près.
      const wx = frame[BALL_AT + 3] - this.vx, wz = frame[BALL_AT + 5] - this.vz, a = wx * wx + wz * wz, b = (bx - x) * wx + (bz - z) * wz;
      if (a > PORTEE.vif * PORTEE.vif && b < 0) {
        const pres = Math.sqrt(Math.max(0, d * d - b * b / a)), bord = Math.max(PORTEE.pied, pres + 0.02);
        if (pres < PORTEE.cote) { const quand = d <= bord ? 0 : (-b - Math.sqrt(Math.max(0, b * b - a * (d * d - bord * bord)))) / a; if (quand < 0.14 && (arrive < 0 || quand < arrive)) arrive = quand; }
      }
    }
    this.balle = { d };
    const gardien = i < 22 && i % 11 === 0;
    const debout = etat === 'loco' || etat === 'ready';
    const vient = gardien && frame[k + F.APPEL] > 0 ? this.arrivee(frame, x, z, acteur.facing, debout, etat === 'claim') : null;
    // Le plongeon culmine quand le ballon arrive.
    if (etat === 'dive') { if (this.etatPrec !== 'dive' || saut) { this.quand = 0.3; this.vuVenir = false; } if (vient && !(frame[k + F.T] > this.quand && this.vuVenir)) { const q = frame[k + F.T] + vient.dans; if (!this.vuVenir) this.tard = q + RECUL; this.quand = Math.min(q, this.tard); this.vuVenir = true; } }
    // Ballon en main : immobile dans la simulation, juste devant lui.
    const tenu = gardien && (etat === 'dive' || etat === 'hold' || etat === 'claim' || (etat === 'relance' && frame[k + F.AY] < 2) || (debout && frame[BALL_AT + 1] > 0.9)) && d < 0.95 && !frame[BALL_AT + 3] && !frame[BALL_AT + 4] && !frame[BALL_AT + 5];
    let contact = frame[k + F.CONTACT];
    let g = this.geste;
    if (nomGeste) {
      if (!g || g.nom !== nomGeste || g.etat !== etat || t < g.tJeu - 0.02) {
        // Jambe déjà armée : elle repart d'où elle est, vers le ballon.
        const clip = this.gestes[nomGeste], arme = g && g.etat === 'arme' && g.nom === nomGeste;
        g = this.geste = { nom: nomGeste, etat, w: saut ? 1 : g && g.nom === nomGeste ? g.w : 0, avant: arme ? clip.cle - g.t : Math.min(clip.cle, 0.32), leve: 0 };
        if (etat === 'tackle') {
          const ux = frame[BALL_AT] - x, uz = frame[BALL_AT + 2] - z, cote = -ux * Math.sin(this.cap) + uz * Math.cos(this.cap);
          // Hanches ouvertes, c'est la jambe de devant qui pique.
          if (Math.abs(this.hanches) > 0.9) g.pied = this.hanches > 0 ? 0 : 1;
          else if (cote < -0.8 && ux * Math.cos(this.cap) + uz * Math.sin(this.cap) < 0.35) g.pied = 0;
        }
        // Ballon en l'air : il est frappé plus tard dans le geste, quand la jambe est montée.
        if (nomGeste === 'tir') g.leve = clamp((frame[BALL_AT + 1] + frame[BALL_AT + 4] * Math.max(0, contact - t) - 0.35) * 0.24, 0, 0.17);
      }
      const clip = this.gestes[nomGeste];
      contact = contact > 0 ? contact : 0.1;
      const cle = clip.cle + g.leve;
      g.t = t < contact ? cle - (g.avant + g.leve) * (1 - t / contact) : cle + (t - contact);
      g.w = t >= contact ? 1 : clamp(g.w + dt / Math.max(0.02, Math.min(0.08, contact)), 0, 1);
      g.tJeu = t; g.contact = contact; g.fini = false;
    } else if (g && (g.etat === 'controle' || g.etat === 'mains') && !g.fini0 && (debout || (g.etat === 'mains' && etat === 'hold'))) {
      g.age += dt;
      g.t = this.gestes[g.nom].cle + g.age - g.contact;
      g.fini = g.age > g.contact + 0.02;
      const duree = g.contact + (g.etat === 'mains' ? (etat === 'hold' ? 0.3 : 0.6) : 0.45);
      g.w = clamp((g.age + dt) / 0.07, 0, 1) * clamp((duree - g.age) / 0.2, 0, 1);
      if (g.age >= duree) g = this.geste = null;
    } else if (gardien && debout && !(frame[GESTE_AT + i / 11] >= GESTE.HANDBALL && frame[GESTE_AT + i / 11] <= GESTE.BLOC) && vient && vient.dans < 0.26 && Math.abs(vient.cote) < 1 && vient.p.y < 2.5) {
      // Arrêt debout : le geste capté qui convient au côté et à la hauteur du ballon.
      const { p, dans, cote } = vient, haut = p.y > 1.5;
      const nom = p.y < 0.6 ? 'bas' : Math.abs(cote) < 0.3 ? (haut ? 'haut' : 'garde') : cote > 0 ? (haut ? 'haut_d' : 'cote') : (haut ? 'haut' : 'cote_g');
      g = this.geste = { nom, etat: 'mains', age: 0, contact: dans, w: 0.3, t: this.gestes[nom].cle - dans, tJeu: 0, fini: false };
    } else if (!gardien && debout && v < 3 && !prep && (trap > 0.12 || arrive >= 0) && frame[BALL_AT + 1] < 0.6) {
      const dans = trap > 0.12 ? 0 : arrive;
      g = this.geste = { nom: 'controle', etat: 'controle', age: 0, contact: dans, w: 0.3, t: this.gestes.controle.cle - dans, tJeu: 0, fini: false };
      // Le pied qui allait déjà au ballon le contrôle : l'autre n'aurait pas le temps d'y être.
      if (dans < 0.09) g.pied = this.touche && this.touche.w > 0.15 ? this.touche.s : this.plusPres(frame);
    } else if (etat === 'loco' && prep > 0 && frame[BALL_AT + 1] < 1.2) {
      // Frappe armée tant que la touche est tenue : on voit la jambe partir en arrière dès l'appui,
      // puis monter avec la jauge, sans jamais se figer. Au relâchement, elle est déjà en route.
      const nom = prep === 2 ? 'tir' : 'passe';
      const clip = this.gestes[nom];
      if (!g || g.nom !== nom || g.etat !== 'arme') g = this.geste = { nom, etat: 'arme', w: 0, age: 0 };
      g.age += dt; g.tJeu = -1; g.fini = false;
      const [depuis, jusque] = prep === 2 ? [0.42, 0.15] : [0.32, 0.12];
      const e = clamp(g.age / 0.24, 0, 1), monte = clamp(g.age / 0.9, 0, 1);
      g.t = clip.cle - depuis + (depuis - jusque) * (0.5 * e * (2 - e) + 0.5 * monte * (2 - monte));
      g.w = clamp(g.w + dt / 0.09, 0, 0.95 - 0.35 * clamp(v / 6, 0, 1));
    } else if (g) {
      g.fini = true;
      g.fini0 = true;
      g.t += dt;
      g.w -= dt / (v > 2 ? 0.14 : 0.28);
      if (!debout) g.w -= dt / 0.08;
      if (g.w <= 0) g = this.geste = null;
    }

    const out = this.loco;
    let racineGeste = null;
    // Gardien sur ses appuis : la garde captée remplace le repos.
    // Ballon loin, il se redresse, mais seulement en faisant un pas : sur place, ses pieds glisseraient.
    // Loin de son but (entrée des équipes, joie), il se tient comme les autres.
    const eveil = (1 - clamp((d - 38) / 14, 0, 1)) * clamp((Math.abs(x) - 18) / 8, 0, 1);
    if (saut) this.eveil = eveil;
    else if (v > 0.6) this.eveil += clamp(eveil - this.eveil, -dt * 3, dt * 3);
    // Ballon au pied (sortie de but, coup franc, passe en retrait), il va frapper : droit, bras le long du corps. Après la frappe, la garde revient doucement.
    this.frappeur = this.tireur ? 1 : saut ? 0 : Math.max(0, this.frappeur - dt * 0.25);
    const garde = this.tireur ? 0 : gardien && debout && frame[k + F.SPEED] < 4 ? (1 - clamp((v - 1.2) / 2.3, 0, 1)) * this.eveil : marque ? 0.95 * (1 - clamp((v - 1.4) / 2, 0, 1)) : 0;
    const prend = dt * (this.frappeur > 0 ? 1.7 : 5);
    this.wGarde += clamp(garde - this.wGarde, -dt * 5, prend);
    const bas = Math.min(garde, 1 - clamp((v - 0.4) / 1.8, 0, 1));
    this.wAppui += clamp(bas - this.wAppui, -dt * 5, prend);
    if (saut) { this.wGarde = garde; this.wAppui = bas; }
    if (this.wGarde > 0) {
      this.lire(this.gestes.garde, Math.abs((this.temps % 2.2) - 1.1), this.tmp);
      this.melanger(out, this.tmp, this.wGarde, this.wAppui);
    }
    // Arbitre : bras levé, avec ou sans carton.
    if (i === 22) {
      if (this.carton > 0) {
        this.lire(this.gestes.carton, Math.min(this.carton, 1.3), this.tmp);
        this.melanger(out, this.tmp, clamp(this.carton / 0.25, 0, 1), 0);
      }
    }
    if (g && g.w > 0) {
      this.lire(this.gestes[g.nom], g.t, this.act);
      if (g.etat === 'tackle') this.tourner(this.act, 0);      // le tacle part des hanches ouvertes du marquage, sans à-coup
      // Le déplacement du geste ne s'ajoute que si la simulation ne déplace pas le joueur.
      const part = (1 - clamp((v - 0.5) / 3, 0, 1)) * (g.etat === 'mains' ? 0.4 : 1);
      this.act.p.x *= part; this.act.p.z *= part;
      // Lancé, les jambes continuent de courir : seul le haut du corps suit le geste après le contact.
      const apres = clamp((g.t - this.gestes[g.nom].cle - (g.leve || 0) - 0.03) / 0.15, 0, 1);
      if (g.etat === 'arme') {
        // Lancé, l'autre jambe continue de courir pendant que celle qui frappe s'arme.
        this.melanger(out, this.act, g.w, g.w * (1 - clamp((v - 0.5) / 2, 0, 1)), g.w * (1 - 0.55 * clamp((v - 1) / 4, 0, 1)), this.jambeDuGeste(g));
      } else this.melanger(out, this.act, g.w, g.w * (1 - apres * clamp((v - 0.6) / 1.2, 0, 1)));
      racineGeste = g;
    }
    if (i < 22 && !gardien) this.sansACoup(out, g, dt, saut);

    // ---- États sans geste capté.
    const calculer = !CAPTES[etat] && !debout;
    // Vu pour la première fois en plein geste (changement de plan) : il y est déjà, il n'y vient pas depuis la position debout.
    this.wCalc = saut ? (calculer ? 1 : 0) : clamp(this.wCalc + (calculer ? (etat === 'parade' ? 12 : etat === 'dive' || etat === 'header' || etat === 'claim' ? 22 : etat === 'hold' ? 6 : 10) : -8) * dt, 0, 1);
    // Joie : bras levés ou saut, poing en l'air ; un sur trois fait l'avion tant qu'il court.
    const joie = etat === 'celebrate';
    this.avion = joie && i % 3 === 0 ? saut ? (v > 1.2 ? 1 : 0) : clamp((this.avion ?? 0) + (v > 1.2 ? 4 : -4) * dt, 0, 1) : 0;
    if (joie) {
      const saute = i % 3 !== 2 && v < 1;
      const clip = this.gestes[saute ? 'joie_saut' : 'joie'];
      const tj = (t + i * 0.13) % (clip.duree * 2);
      this.lire(clip, saute ? tj % clip.duree : Math.min(tj, clip.duree * 2 - tj), this.calc);
      // Bras levés sur place : les jambes et l'élan du saut, les bras restent en l'air.
      if (!saute && v < 1) {
        const bond = this.gestes.joie_saut;
        this.lire(bond, tj % bond.duree, this.tmp);
        this.melanger(this.tmp, this.calc, 1, 0);
        const c = this.calc; this.calc = this.tmp; this.tmp = c;
      }
      this.calc.p.x = 0; this.calc.p.z = 0;
      if (this.avion > 0) { this.calculee(acteur.pose, this.tmp); this.melanger(this.calc, this.tmp, this.avion); }
      this.melanger(out, this.calc, this.wCalc, this.wCalc * (1 - clamp((v - 0.5) / 1.5, 0, 1)));
    } else {
      if (etat === 'dive' && Math.abs(frame[k + F.AZ]) > 0.5) this.calculee(this.plongeon({ ...acteur.pose }, frame, k, frame[GESTE_AT + i / 11]), this.calc);
      else if (etat === 'slide' || etat === 'fall') this.calculee(this.auSol({ ...acteur.pose }, etat, t, frame[k + F.DUR] || 1), this.calc);
      else if (etat === 'header') this.calculee(this.tete({ ...acteur.pose }, frame, k), this.calc);
      else if (etat === 'claim') this.calculee(this.saisie({ ...acteur.pose }, frame, k), this.calc);
      else if (calculer) this.calculee(acteur.pose, this.calc);
      // Ballon en main : seuls les bras et le buste changent, les jambes restent celles du déplacement.
      if (this.wCalc > 0) this.melanger(out, this.calc, this.wCalc, etat === 'hold' ? 0 : this.wCalc);
    }

    // Geste d'humeur : il s'arrête dès que le ballon revient ou qu'il faut courir pour de bon.
    const hu = this.humeur;
    if (hu) {
      hu.t += dt;
      if (hu.t < hu.duree - 0.35 && (!debout || prep > 0 || marque || v > 3.8 || (d < 2.2 && this.mort <= 0))) hu.duree = hu.t + 0.35;
      const e = clamp(Math.min(hu.t / 0.3, (hu.duree - hu.t) / 0.35), 0, 1);
      if (hu.t >= hu.duree) this.humeur = null;
      else { this.lire(this.gestes.attentes[i & 1][hu.nom], this.temps, this.tmp); this.bras2(out, this.tmp, e * e * (3 - 2 * e)); }
    }

    // Partenaire commandé : bras levé quand il part, main basse qui réclame le ballon quand il vient.
    const appel = gardien ? 0 : frame[k + F.APPEL], leve = appel !== 0 && Math.abs(appel) < (appel < 0 ? 1.8 : 1.25) && (etat === 'loco' || etat === 'ready');
    if (leve) this.bras = appel < 0 ? -1 : 1;
    this.wBras = saut ? 0 : clamp(this.wBras + (leve ? 7 : -4.5) * dt, 0, 1);
    if (this.wBras > 0) {
      const e = this.wBras * this.wBras * (3 - 2 * this.wBras);
      // Il part : bras tendu vers le ciel. Il vient : bras levé devant lui, la main ouverte vers le porteur.
      this.leverBras(out, 'R', e, this.bras > 0 ? 2.8 : 2.15, 0.2, this.bras > 0 ? 0.12 : 0.3);
    }

    // Un changement : ils se tapent dans la main en se croisant ; le quatrième arbitre tient son panneau au-dessus de la tête.
    const main = (i === SORTANT || i === frame[SCENE_AT]) && debout ? frame[SCENE_AT + 1] : 0;
    if (main > 0) this.leverBras(out, frame[SCENE_AT] < 11 ? 'L' : 'R', main * main * (3 - 2 * main), 1.3, 0.3, 0.35);
    if (i === QUATRIEME) for (const c of COTES) this.leverBras(out, c, 1, 2.5, -0.06, 0.4);

    // Au sortir d'un geste au sol, la dernière pose se fond dans la suivante : on le voit se relever.
    if (etat !== this.etatPrec) {
      if (!saut && AU_SOL.has(this.etatPrec)) {
        for (let b = 0; b < this.bones.length; b++) this.avant.q[b].copy(this.fin.q[b]);
        this.avant.p.copy(this.fin.p);
        this.fondu = 1;
        this.wCalc = calculer ? 1 : 0;
      }
      if (etat !== 'header') this.yTete = null;
      if (etat !== 'claim') this.yPrise = null;
      this.etatPrec = etat;
    }
    if (this.fondu > 0) {
      this.fondu = Math.max(0, this.fondu - dt / 0.36);
      this.melanger(out, this.avant, this.fondu * this.fondu * (3 - 2 * this.fondu));
    }
    // Ce qu'il fait vient-il de changer ? Alors un saut de pose est un vrai saut ; en pleine foulée, un genou se plie aussi vite que cela.
    const fait = `${etat} ${g ? g.etat + g.nom + (g.fini ? 1 : 0) : ''}`; this.depuis = fait === this.faisait ? this.depuis + 1 : 0; this.faisait = fait;
    const joue = etat !== 'loco' && etat !== 'ready' && frame[k + F.CONTACT] > t;
    if (RACCORD.duree > 0) this.raccorder(out, dt, saut, this.depuis < (joue ? 2 : 5) ? RACCORD.seuil : RACCORD.plein, joue ? frame[k + F.CONTACT] - t : 9);
    if (i < 22 && !gardien) this.retenir(out, dt, saut);
    for (let b = 0; b < this.bones.length; b++) this.fin.q[b].copy(out.q[b]);
    this.fin.p.copy(out.p);

    // ---- Pose et place du personnage.
    const E = this.root.scale.x;
    for (let b = 0; b < this.bones.length; b++) this.bones[b].quaternion.copy(out.q[b]);
    this.bones[0].position.set(out.p.x, out.p.y, out.p.z);
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, Math.PI / 2 - this.cap, 0);
    this.root.placer();

    this.root.userData.cap = this.cap;
    const touche = this.preparerTouche(frame, k, dt, !gardien && i < 22 && etat === 'loco' && (!g || g.etat === 'arme' || g.fini), arrive, out);
    this.approche(frame, racineGeste, dt, k, etat === 'header');
    if (etat === 'dive' && Math.abs(frame[k + F.AZ]) > 0.5) this.tomber(frame[k + F.T], frame[k + F.DUR] || 1, dt); else if (this.retombee) this.lever(dt, saut);

    // ---- Appuis : un pied posé ne bouge plus.
    const libre = calculer && etat !== 'hold' || this.fondu > 0.25;
    // Pas chassés du gardien et du défenseur qui marque : un pied reste planté pendant que l'autre se replace, jamais les deux à la fois.
    const chasse = (gardien || marque) && debout && !g && this.wGarde > 0.05 && v < 3;
    // La jambe qui frappe est libre pendant tout l'élan et l'accompagnement.
    let frappe = -1;
    if (g && g.w > 0.1 && g.etat !== 'mains') {
      const u = g.t - this.gestes[g.nom].cle;
      if (u > -0.4 && u < 0.3) frappe = this.jambeDuGeste(g);
    }
    if (touche) frappe = touche.s;
    const P = v3();
    const E2 = this.root.scale.x, sol = this.sol * E2, auPas = etat === 'loco' && v < 2.4 && !chasse && (!g || g.fini) && this.wDebout < 0.35 && this.fondu <= 0.05;
    if (!libre) this.plier(dt, sol, E2, chasse);
    COTES.forEach((c, s) => {
      this.orteil(c, P);
      const avant = this.pied[s];
      this.pied[s] = { x: P.x, z: P.z };
      // Le ballon roule devant : un pied en l'air passe à côté, jamais au travers.
      const evite = !gardien && !libre && !(g && !g.fini && g.etat !== 'arme' && s === this.jambeDuGeste(g));
      if (evite) this.eviter(c, s, frame, touche && s === touche.s ? 1 - touche.w : 1, P);
      if (s === frappe) { this.verrou[s] = null; if (P.y < sol) this.jambe(c, cv(P).setY(sol), 1); return; }
      const dit = !libre && ((out.appuis >> s) & 1 || chasse), autre = this.verrou[1 - s];
      let ver = this.verrou[s];
      if (dit && !ver && P.y - sol < (chasse ? 0.12 : 0.04)) ver = this.verrou[s] = { x: P.x, z: P.z, w: 1, actif: true };
      if (ver) {
        const pas = Math.hypot(P.x - ver.x, P.z - ver.z);
        const hanche = ou(this.bones[this.idx[`${c} Thigh`]]);
        const trop = chasse ? pas > 0.4 || pas > 0.13 && !(autre && !autre.actif) : pas > 0.22;
        if (!dit || trop || Math.hypot(hanche.x - ver.x, hanche.y - sol, hanche.z - ver.z) > 1.05 * E2) ver.actif = false;
        // Au pas, le pied qui part rejoint sa jambe à ras de l'herbe : en course, il se lève franchement.
        if (!ver.actif) ver.part ??= auPas;
        if (!ver.actif) ver.w -= dt / 0.1;
        if (ver.w <= 0) this.verrou[s] = ver = null;
      }
      if (ver) {
        const pas = Math.hypot(P.x - ver.x, P.z - ver.z);
        const leve = ver.actif ? 0 : Math.sqrt(Math.sin(Math.PI * ver.w)) * clamp(pas * 0.8, 0.065, 0.11);
        const but = v3(P.x + (ver.x - P.x) * ver.w, (ver.actif ? sol : Math.max(P.y, sol)) + leve, P.z + (ver.z - P.z) * ver.w);
        if (ver.part) { const w = ver.w * ver.w * (3 - 2 * ver.w); but.set(P.x + (ver.x - P.x) * w, Math.max(P.y, sol + 0.055 * Math.min(1, (1 - ver.w) * 2.5)), P.z + (ver.z - P.z) * w); }
        this.jambe(c, but, 1);
        // L'appui qui se relâche ne ramène pas le pied dans le ballon.
        if (evite && !ver.actif) { this.orteil(c, P); this.eviter(c, s, frame, 1, P); }
      } else if (!libre) {
        // Pied en l'air : il ne rase pas l'herbe s'il se déplace, et ne la traverse jamais.
        const vite = avant && dt > 0 ? Math.hypot(P.x - avant.x, P.z - avant.z) / dt : 0;
        const mini = sol + 0.055 * clamp((vite - 0.1) / 0.4, 0, 1);
        if (P.y < mini) this.jambe(c, cv(P).setY(mini), 1);
      } else if (P.y < sol * 0.9) this.jambe(c, cv(P).setY(sol * 0.9), 1);
    });

    // ---- Le pied va au ballon à l'image de contact.
    if (racineGeste && !g.fini && g.etat !== 'arme' && g.etat !== 'controle' && g.etat !== 'mains') this.versBallon(frame, g, t, dt);
    else if (racineGeste && g.etat === 'controle' && !g.fini0 && g.age < g.contact + 0.12) this.versBallon(frame, g, g.age, dt);

    if (touche) this.toucher(touche, frame, k, dt);
    if (!gardien) this.elancer(dt, saut, racineGeste && !g.fini && g.etat !== 'arme' && g.etat !== 'mains' && Math.abs((g.etat === 'controle' ? g.age : t) - g.contact + dt / 2) < 1.6 * dt ? this.jambeDuGeste(g) : -1);
    // Le ballon tout contre une jambe qui ne le joue pas : elle s'en écarte.
    if (!gardien && !libre) COTES.forEach((c, s) => { if (touche && s === touche.s && touche.w > 0.2 || g && !g.fini && g.etat !== 'arme' && s === this.jambeDuGeste(g)) return; this.eviter(c, s, frame, 1, this.orteil(c, P)); });
    if (!gardien) this.genoux(dt, saut);
    if (this.aMesurer.length) { for (const f of this.aMesurer) f(); this.aMesurer.length = 0; }
    if (i < 22 && !gardien && d < 1.6 && etat === 'loco') this.mesurerJambes(frame, touche);

    // ---- Les mains vont au ballon : plongeon, arrêt, ballon tenu, touche.
    if (gardien) {
      // Battu, ou couché dans les pieds quand le ballon part sur le côté : il ne l'a pas.
      const battu = frame[k + F.APPEL] < 1 || (etat === 'dive' && Math.abs(frame[k + F.AZ]) <= 0.5 && vient && Math.abs(vient.cote) > 0.6);
      const couche = etat === 'dive' && Math.abs(frame[k + F.AZ]) <= 0.5 && d < 2.2;
      const geste = frame[GESTE_AT + i / 11], versDroite = frame[k + F.SIDE] * Math.cos(frame[k + F.FACING]) >= 0;
      const seul = tenu ? -1 : etat === 'parade' && geste !== GESTE.MAINS ? (versDroite ? 1 : 0) : etat === 'dive' && !couche && (geste === GESTE.BAS || geste === GESTE.HAUT) ? ((geste === GESTE.BAS) === versDroite ? 1 : 0) : -1;
      if (tenu || couche || etat === 'relance') this.tend.w = 0;
      const lancer = etat === 'relance' && frame[k + F.AY] < 2 ? clamp(t / (frame[k + F.CONTACT] || 0.2), 0, 1) : 0;
      const pied = etat === 'lob' && !tenu && t < (frame[k + F.CONTACT] || 0) && d < 0.95 && frame[BALL_AT + 1] > 0.9 && !frame[BALL_AT + 3] && !frame[BALL_AT + 4] && !frame[BALL_AT + 5] ? tombe(t, dt, frame[k + F.CONTACT]) : -1;
      const vu = this.ballonVu = this.porter(frame, tenu, dt, lancer, frame[k + F.AY], pied, Math.atan2(frame[k + F.AZ], frame[k + F.AX]));
      if (tenu) this.mains(vu, 1, lancer > 0 || etat !== 'hold' || this.prise.t < 0.3 ? 1.75 : 1.3, 1 - clamp((lancer - 0.2) / 0.25, 0, 1));
      else if (etat === 'relance' && frame[k + F.AY] === 2 && t < 0.3) this.mains(vu ? cv(vu) : v3(bx, Math.max(0.2, frame[BALL_AT + 1]), bz), 1 - clamp((t - 0.13) / 0.14, 0, 1), 1.75);      // il accompagne le ballon jusqu'au sol
      else if (couche) this.mains(battu && vient ? this.aCote(vient.p) : v3(bx, Math.max(0.12, frame[BALL_AT + 1]), bz), clamp(t / 0.09, 0, 1) * clamp((0.45 - t) / 0.1, 0, 1), 1.75);      // couché dans les pieds : les mains devant
      else {
        // Le ballon arrive : les deux mains, une seule ou la jambe y sont en même temps que lui, puis l'accompagnent un instant.
        const T = this.tend;
        // Debout, il ne tend pas les bras vers un tir qui passe hors de sa portée : il va plonger.
        const aPortee = vient && (Math.abs(vient.cote) < 0.55 * E || Math.hypot(frame[BALL_AT + 3], frame[BALL_AT + 4], frame[BALL_AT + 5]) < 9);
        if (vient && (etat === 'dive' || etat === 'claim' || etat === 'parade' || (g && g.etat === 'mains' && aPortee))) {
          T.p.copy(battu ? this.aCote(vient.p) : vient.p).sub(this.root.position); T.qui = seul; T.battu = battu; T.poings = etat === 'claim' && geste === GESTE.POINGS; T.age = 0; T.debout = debout;
          const pied = etat === 'parade' && (geste === GESTE.PIED || vient.p.y < 0.55); if (pied && !T.pied) T.w = 0;      // des mains au pied : la jambe part de là où elle est
          T.pied = pied;
          T.corps = etat === 'parade' && !T.pied && Math.abs(vient.cote) < 0.2 * E;      // sur le buste : il fait barrage, rien ne se tend
          const w = clamp(1 - (vient.dans - 0.04) / (seul < 0 ? 0.2 : 0.16), 0, 1); T.w = T.pied && !saut ? Math.min(w, T.w + dt / 0.075) : w; T.portee = debout ? 1.3 : 1.7;
        } else if (T.w > 0) { T.age += dt; if (T.age > 0.04) T.w = Math.max(0, T.w - dt / 0.16); }
        if (T.w > 0 && !T.corps) {
          const but = cv(T.p).add(this.root.position), e = T.qui < 0 ? T.w : T.w * T.w * (3 - 2 * T.w), manque = T.qui < 0 ? this.mains(but, e, T.portee, 1, T.poings) : this.tendre(but, e, T.qui, T.pied);
          // Ce qui manque encore au bout des doigts : le corps s'allonge d'autant, sans bond. Battu, il ne l'aura pas.
          if (!T.battu && manque && vient && !(T.debout && Math.abs(vient.cote) > 0.5 * E)) { T.manque.copy(this.decal).add(manque); const max = (T.debout ? 0.35 : T.qui < 0 ? 0.45 : 0.58) * E; if (T.manque.length() > max) T.manque.setLength(max); }
        }
      }
      if (tenu || couche || this.tend.w <= 0 || this.tend.battu || this.tend.corps) this.tend.manque.set(0, 0, 0);
      // Aucune main ne va plus vite qu'une vraie main : d'un geste à l'autre, elle s'y rend, elle n'y saute pas.
      COTES.forEach((c, s) => {
        const main = this.bones[this.idx[`${c} Hand`]], P = ou(main).sub(this.root.position), av = this.mainsAvant[s];
        if (!saut && dt > 0 && this.mainsVues) { const pas = cv(P).sub(av), max = VITE_MAIN * (this.tend.battu ? 2 : 1) * dt; if (pas.length() > max) { P.copy(av).add(pas.setLength(max)); this.membre(this.bones[this.idx[`${c} UpperArm`]], this.bones[this.idx[`${c} Forearm`]], main, cv(P).add(this.root.position)); P.copy(ou(main)).sub(this.root.position); } }
        // Couché, la main repose sur l'herbe, elle n'y entre pas.
        if (P.y + this.root.position.y < 0.05) { this.membre(this.bones[this.idx[`${c} UpperArm`]], this.bones[this.idx[`${c} Forearm`]], main, cv(P).setY(0.05 - this.root.position.y).add(this.root.position)); P.copy(ou(main)).sub(this.root.position); }
        av.copy(P);
      });
      this.mainsVues = true;
      this.esquiver(frame, dt, saut, frame[k + F.APPEL] > 0 && frame[k + F.APPEL] < 1 && (etat === 'dive' || etat === 'parade'));
      // Écart entre les mains et le ballon à l'instant de la prise.
      const milieu = COTES.reduce((m, c) => m.add(ou(this.bones[this.idx[`${c} Hand`]]).multiplyScalar(0.5)), v3());
      if (!tenu) this.pres = couche ? milieu.distanceTo(v3(bx, frame[BALL_AT + 1], bz)) : vient ? Math.min(vient.dans < 0.1 ? this.pres ?? 9 : 9, milieu.distanceTo(vient.p)) : 9;
      else if (this.pres < 9) { this.mesures.prises.push(this.pres); if (this.mesures.prises.length > 50) this.mesures.prises.shift(); this.pres = 9; }
    } else if (etat === 'fall' && this.cheville > 0) {
      // La main du dessus va sur le tibia, juste au-dessus de la cheville.
      const but = ou(this.bones[this.idx['L Foot']]).lerp(ou(this.bones[this.idx['L Calf']], P), 0.22); but.y += 0.07 * E;
      const main = this.bones[this.idx['L Hand']];
      this.membre(this.bones[this.idx['L UpperArm']], this.bones[this.idx['L Forearm']], main, ou(main).lerp(but, this.cheville));
    } else if (etat === 'throw' && tientTouche(frame, k, i)) this.mains(v3(bx, frame[BALL_AT + 1], bz), this.wCalc);

    // Écart entre le front et le ballon à l'image du contact de la tête.
    if (etat === 'header' && this.pointTete && frame[k + F.CONTACT] > 0 && Math.abs(t - frame[k + F.CONTACT]) <= Math.max(dt, 0.0001) * 0.75) {
      const T = ou(this.bones[this.idx.Head]);
      const b = this.pointTete;
      this.mesures.tetes.push(Math.hypot(T.x + Math.cos(this.cap) * 0.05 - b.x, T.y + 0.09 * E - b.y, T.z + Math.sin(this.cap) * 0.05 - b.z));
      if (this.mesures.tetes.length > 50) this.mesures.tetes.shift();
    }

    // ---- Mesure du glissement réel, telle qu'on le voit : de combien se déplace un pied tant qu'il
    // touche l'herbe (la jambe qui frappe exceptée). Indépendante des drapeaux du mouvement capté.
    COTES.forEach((c, s) => {
      this.orteil(c, P);
      const haut = P.y - this.sol * E;
      if (libre || s === frappe || haut > (this.appui[s] ? 0.045 : 0.025)) { this.appui[s] = null; return; }
      const a = this.appui[s] || (this.appui[s] = { x: P.x, z: P.z });
      this.mesures.glissement = Math.max(this.mesures.glissement, Math.hypot(P.x - a.x, P.z - a.z));
    });
    this.root.finir(this.bones);
  }

  // Conduite de balle : la simulation annonce chaque touche un dixième de seconde avant le contact.
  // On choisit le pied le mieux placé, et il va au ballon pendant que l'autre porte le corps.
  preparerTouche(frame, k, dt, possible, arrive, out) {
    const pied = frame[k + F.PIED], b = BALL_AT, avant = pied > 0 ? pied : pied <= -0.12 && arrive >= 0 && arrive < 0.1 && frame[b + 1] < 0.6 ? arrive : -1;
    let T = this.touche;
    if (!possible || (avant < 0 && pied <= -TOUCHE_APRES)) { if (T) this.touche = null; return null; }
    // Où sera le ballon par rapport au corps à l'instant du contact.
    const dans = Math.max(0, avant), E = this.root.scale.x;
    if (avant >= 0 || (pied > -0.001 - dt && T && !T.faite)) {
      if (!T || T.faite) T = this.touche = { s: -1, w: 0, x: 0, z: 0, y: 0, faite: false, loin: 0, vers: new THREE.Vector3(), age: 0 };
      T.x = frame[b] + (frame[b + 3] - this.vx) * dans - this.x; T.z = frame[b + 2] + (frame[b + 5] - this.vz) * dans - this.z; T.y = frame[b + 1];
    }
    if (!T) return null;
    if (T.s < 0) {
      const cout = COTES.map((c, s) => {
        const P = this.orteil(c, v3()), cote = (s ? -1 : 1) * (-(T.x) * Math.sin(this.cap) + T.z * Math.cos(this.cap));
        // Un pied qui porte le corps ne bouge pas ; croiser les jambes est le dernier recours.
        return Math.hypot(P.x - this.x - T.x, P.z - this.z - T.z) + ((out.appuis >> s) & 1 ? 0.22 : 0) + Math.max(0, cote) * 1.1;
      });
      T.s = cout[0] <= cout[1] ? 0 : 1;
    }
    const l = Math.hypot(T.x, T.z);
    T.vers.set(T.x / (l || 1), 0, T.z / (l || 1));
    // Portée comptée depuis la hanche de la jambe choisie : croisée, elle va moins loin.
    const H = ou(this.bones[this.idx[`${COTES[T.s]} Thigh`]]);
    T.loin = clamp(Math.hypot(T.x - H.x + this.x, T.z - H.z + this.z) - 0.46 * E, 0, 0.45);
    const but = avant >= 0 ? clamp(1 - avant / 0.1, 0, 1) : clamp(1 + pied / TOUCHE_APRES, 0, 1);
    T.w = avant >= 0 ? Math.max(T.w, but) : but;
    if (avant < 0) T.faite = true;
    return T;
  }

  // Le bout du pied vise le bord du ballon, du côté du corps.
  toucher(T, frame, k, dt) {
    const c = COTES[T.s], ballon = this.ballonTouche.set(this.x + T.x, T.y + 0.05, this.z + T.z), P = this.orteil(c, v3());
    if (T.y > 1.1) return;
    const vers = v3(this.root.position.x - ballon.x, 0, this.root.position.z - ballon.z).normalize().multiplyScalar(0.6);
    vers.x += (P.x - ballon.x) * 0.6; vers.z += (P.z - ballon.z) * 0.6;
    if (vers.lengthSq() < 1e-6) vers.set(1, 0, 0);
    const cible = vers.normalize().multiplyScalar(0.085).add(ballon);
    cible.y = Math.max(this.sol * this.root.scale.x + 0.055, T.y - 0.04);       // le pied frappe le ballon, il ne racle pas l'herbe
    const e = T.w * T.w * (3 - 2 * T.w);
    // Il se lève d'abord, puis il va au ballon : un pied qui portait le corps ne traîne pas dans l'herbe.
    this.jambe(c, cible.set(P.x + (cible.x - P.x) * e, Math.max(P.y + (cible.y - P.y) * e, this.sol * this.root.scale.x + 0.055 * Math.min(1, e * 12)), P.z + (cible.z - P.z) * e), 1);
    const pied = frame[k + F.PIED];
    if (pied <= 0 && pied > -dt * 0.75 && !T.mesure) this.aMesurer.push(() => {
      T.mesure = true;
      const bout = this.orteil(c, v3()), cheville = ou(this.bones[this.idx[`${c} Foot`]]);
      const proche = new THREE.Line3(cheville, bout).closestPointToPoint(ballon, true, v3());
      this.mesures.touches.push(Math.hypot(proche.x - ballon.x, proche.z - ballon.z, proche.y - T.y));
      if (this.mesures.touches.length > 400) this.mesures.touches.shift();
    });
  }

  /** Le pied le plus près du ballon ; le droit, sauf si le gauche l'est nettement plus. */
  plusPres(frame) { const d = COTES.map((c) => { const P = ou(this.bones[this.idx[`${c} Foot`]]); return Math.hypot(P.x - frame[BALL_AT], P.z - frame[BALL_AT + 2]); }); return d[0] < d[1] - 0.15 ? 0 : 1; }

  // Le temps manque : le pied n'attend pas la fin de son élan, il va droit au ballon.
  presse(c, cible, reste) {
    const A = this.piedsVus?.[COTES.indexOf(c)]; if (!A?.vu || reste < 0) return false;
    const T = this.orteil(c, v3()).sub(ou(this.bones[this.idx[`${c} Foot`]])).add(A.p).add(this.root.position);
    return T.distanceTo(cible) > PIED.presse * reste;
  }

  // Un pied s'élance : il prend de la vitesse, il ne se retrouve pas au ballon d'une image à l'autre.
  elancer(dt, saut, frappe) {
    const L = this.piedsVus ??= COTES.map(() => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), v: 0, vu: false }));
    COTES.forEach((c, s) => {
      const A = L[s], os = this.bones[this.idx[`${c} Foot`]], P = ou(os).sub(this.root.position);
      // Un pied posé reste où il est.
      if (this.verrou[s]?.actif && !saut && dt > 0 && P.distanceTo(A.p) < 13 * dt) { A.d.copy(P).sub(A.p).divideScalar(dt); A.v = Math.min(A.d.length(), PIED.libre); A.d.setLength(A.v); A.p.copy(P); return; }
      if (saut || !A.vu) { A.p.copy(P); A.d.set(0, 0, 0); A.v = 0; A.vu = true; return; }
      if (!(dt > 0)) return;
      const pas = cv(P).sub(A.p), l = pas.length(), max = (s === frappe ? PIED.frappe : Math.min(PIED.vite, Math.max(A.v, PIED.libre) + PIED.elan * dt)) * dt;
      // Ni trop vite, ni demi-tour sur place : il freine avant de repartir.
      const avant = A.d.multiplyScalar(dt), vire = s === frappe ? 9 : cv(pas).sub(avant).length() / (PIED.vire * dt * dt);
      if (l > max) pas.multiplyScalar(max / l);
      if (s !== frappe && vire > 1) pas.sub(avant).setLength(Math.min(pas.length(), PIED.vire * dt * dt)).add(avant);
      if (l > max || s !== frappe && vire > 1) {
        const T = this.orteil(c, v3()), but = cv(pas).add(A.p).add(this.root.position); but.y = Math.max(but.y, Math.min(ou(os).y, 0.07));
        this.jambe(c, T.add(but).sub(ou(os)), 1); P.copy(ou(os)).sub(this.root.position);
      }
      A.d.copy(P).sub(A.p).divideScalar(dt); A.v = A.d.length(); A.p.copy(P);
    });
  }

  // Le pied passe sous la hanche : le genou ne se retourne pas d'une image à l'autre, il pivote autour de la jambe, qui garde ses deux bouts.
  genoux(dt, saut) {
    const L = this.genouxVus ??= COTES.map(() => new THREE.Vector3());
    COTES.forEach((c, s) => {
      const cuisse = this.bones[this.idx[`${c} Thigh`]], mollet = this.bones[this.idx[`${c} Calf`]], pied = this.bones[this.idx[`${c} Foot`]], H = ou(cuisse), K = ou(mollet), u = ou(pied).sub(H).normalize();
      if (!saut && dt > 0 && this.genouxLa) {
        const perp = (p) => { const w = cv(p).sub(H); return w.addScaledVector(u, -w.dot(u)); }, a = perp(cv(L[s]).add(this.root.position)), b = perp(K), rayon = b.length(), permis = PIED.genou * dt / Math.max(rayon, 0.05);
        if (rayon > 0.02 && a.length() > 0.02 && permis < Math.PI) {
          const angle = Math.atan2(cv(b).cross(a).dot(u), b.dot(a));      // de là où il est vers là où il était
          if (Math.abs(angle) > permis) {
            const assiette = tourne(pied), monde = axe(u, angle - Math.sign(angle) * permis).multiply(tourne(cuisse));
            cuisse.quaternion.copy(tourne(cuisse.parent).invert().multiply(monde)); cuisse.suivre(this.root.scale.x);
            pied.quaternion.copy(tourne(mollet).invert().multiply(assiette)); pied.suivre(this.root.scale.x);
          }
        }
      }
      L[s].copy(ou(mollet)).sub(this.root.position);
    });
    this.genouxLa = true;
  }

  // Gardien battu : ni une jambe ni un bras ne reste sur la route du ballon. Chaque membre s'en écarte juste assez, par le plus court, puis revient.
  esquiver(frame, dt, saut, battu) {
    const L = this.esquives ??= [0, 1, 2, 3].map(() => ({ e: new THREE.Vector3(), av: new THREE.Vector3(), vu: false })), B = BALL_AT;
    for (let n = 0; n < 4; n++) {
      const M = L[n], e = M.e, c = COTES[n & 1], bras = n > 1, A = ou(this.bones[this.idx[`${c} ${bras ? 'Forearm' : 'Calf'}`]]), Z = ou(this.bones[this.idx[`${c} ${bras ? 'Hand' : 'Foot'}`]]), but = v3(), T = v3(), loin = bras ? ESQUIVE.main : ESQUIVE.rayon, ras = loin - ESQUIVE.jeu;
      // Le bras compte avec ses doigts, dans le prolongement ; `levier` : de combien leur bout avance quand la main avance de 1.
      const levier = bras ? 1 + DOIGTS / (A.distanceTo(Z) || 1) : 1, pointer = () => T.copy(Z).sub(A).multiplyScalar(levier).add(A);
      pointer();
      if (saut) { e.set(0, 0, 0); M.vu = false; }
      const w = v3(frame[B + 3], frame[B + 4], frame[B + 5]); if (M.vu && dt > 0) w.sub(cv(Z).sub(M.av).divideScalar(dt)); M.av.copy(Z); M.vu = dt > 0 || M.vu;      // le ballon, vu de cette main ou de ce pied
      if (!battu && e.lengthSq() < 1e-6) { e.set(0, 0, 0); continue; }
      if (battu) {
        const w2 = w.lengthSq() || 1, ux = T.x - A.x, uy = T.y - A.y, uz = T.z - A.z, l2 = ux * ux + uy * uy + uz * uz || 1; let pres = loin, bout = 1;
        for (let q = -1; q <= 6; q++) {      // du ballon d'il y a un instant à celui de tout à l'heure
          const s = q < 0 ? -0.0125 : q * ESQUIVE.devant / 6, x = frame[B] + w.x * s, y = frame[B + 1] + HAUT_VU + w.y * s, z = frame[B + 2] + w.z * s;
          const u = clamp(((x - A.x) * ux + (y - A.y) * uy + (z - A.z) * uz) / l2, 0, 1), dx = A.x + ux * u - x, dy = A.y + uy * u - y, dz = A.z + uz * u - z, d = Math.hypot(dx, dy, dz);
          if (d < pres) { const f = (dx * w.x + dy * w.y + dz * w.z) / w2; but.set(dx - w.x * f, dy - w.y * f, dz - w.z * f); bout = clamp(u * levier, 0.4, 1.2); pres = d; }      // de côté : on s'écarte de sa route, pas le long d'elle
        }
        if (pres < loin) { const l = but.length(); if (frame[B + 1] < 0.3) but.y = Math.abs(but.y) + 0.05; if (but.lengthSq() < 1e-4) but.set(0, 1, 0); but.setLength(Math.max(0, loin - l) / bout); }      // ballon au sol : par-dessus
      }
      const pas = cv(but).sub(e), max = (but.lengthSq() > e.lengthSq() ? ESQUIVE.vite : ESQUIVE.retour) * dt; if (pas.length() > max) pas.setLength(max); e.add(pas);
      const aller = (x, y, z) => { if (bras) this.membre(this.bones[this.idx[`${c} UpperArm`]], this.bones[this.idx[`${c} Forearm`]], this.bones[this.idx[`${c} Hand`]], v3(Z.x + x, Math.max(0.05, Z.y + y), Z.z + z)); else { const P = this.orteil(c, v3()); this.jambe(c, v3(P.x + x, Math.max(0.055, P.y + y), P.z + z), 1); } ou(this.bones[this.idx[`${c} ${bras ? 'Forearm' : 'Calf'}`]], A); ou(this.bones[this.idx[`${c} ${bras ? 'Hand' : 'Foot'}`]], Z); pointer(); };
      if (e.lengthSq() >= 1e-6) aller(e.x, e.y, e.z);
      // S'il y est encore : il passe juste à côté, quoi qu'il arrive. C'est le ballon de cette image-ci, d'un bout à l'autre.
      for (let tour = 0; battu && tour < 4; tour++) {
        const ux = T.x - A.x, uy = T.y - A.y, uz = T.z - A.z, l2 = ux * ux + uy * uy + uz * uz || 1, d = v3(); let pres = ras, bout = 1;
        for (let q = 0; q < 5; q++) {
          const s = q / 4 * dt, x = frame[B] - frame[B + 3] * s, y = frame[B + 1] + HAUT_VU, z = frame[B + 2] - frame[B + 5] * s, u = clamp(((x - A.x) * ux + (y - A.y) * uy + (z - A.z) * uz) / l2, 0, 1), dx = A.x + ux * u - x, dy = A.y + uy * u - y, dz = A.z + uz * u - z, l = Math.hypot(dx, dy, dz);
          if (l < pres) { pres = l; bout = clamp(u * levier, 0.4, 1.2); d.set(dx, dy, dz); }
        }
        if (pres >= ras) break;
        if (pres < 0.01) d.set(0, 1, 0); d.setLength((ras - pres + 0.01) / bout); e.add(d); aller(d.x, d.y, d.z);
      }
    }
  }

  // Écarte un pied du ballon, de côté, juste ce qu'il faut.
  eviter(c, s, frame, poids, P) {
    const b = BALL_AT, haut = frame[b + 1];
    if (haut > 0.5 || poids <= 0) return;
    const A = ou(this.bones[this.idx[`${c} Foot`]]);
    const bx = frame[b], bz = frame[b + 2], ux = P.x - A.x, uz = P.z - A.z, l2 = ux * ux + uz * uz || 1e-6;
    const u = clamp(((bx - A.x) * ux + (bz - A.z) * uz) / l2, 0, 1.25), x = A.x + ux * u, z = A.z + uz * u;
    const dx = x - bx, dz = z - bz, d = Math.hypot(dx, dz);
    if (d >= ECART_BALLON || A.y > 0.55) return;
    const nx = -Math.sin(this.cap), nz = Math.cos(this.cap), cote = dx * nx + dz * nz, long = Math.sqrt(Math.max(0, d * d - cote * cote));
    const sens = Math.abs(cote) > 0.03 ? Math.sign(cote) : (s ? 1 : -1);
    const manque = (Math.sqrt(Math.max(0, ECART_BALLON * ECART_BALLON - long * long)) - Math.abs(cote)) * poids;
    if (manque <= 0) return;
    // Pied posé sur le chemin du ballon : il se soulève et fait un petit pas de côté.
    const ver = this.verrou[s];
    if (ver && ver.actif) { if (d > ECART_BALLON * 0.75) return; ver.actif = false; }
    this.jambe(c, v3(P.x + nx * sens * manque, P.y, P.z + nz * sens * manque), 1);
    this.orteil(c, P);
  }

  // Mesure permanente : de combien l'axe d'une jambe s'approche du centre du ballon hors des touches.
  mesurerJambes(frame, touche) {
    const b = v3(frame[BALL_AT], frame[BALL_AT + 1] + 0.05, frame[BALL_AT + 2]);
    COTES.forEach((c, s) => {
      // La jambe qui joue le ballon le touche : c'est voulu.
      if (touche && s === touche.s && touche.w > 0.2) return;
      if (this.geste && s === this.jambeDuGeste(this.geste) && this.geste.etat !== 'arme') return;
      const G = ou(this.bones[this.idx[`${c} Calf`]]), A = ou(this.bones[this.idx[`${c} Foot`]]), T = this.orteil(c, v3());
      const d = Math.min(new THREE.Line3(G, A).closestPointToPoint(b, true, v3()).distanceTo(b), new THREE.Line3(A, T).closestPointToPoint(b, true, v3()).distanceTo(b));
      const M = this.mesures.jambes;
      M.n++; M.min = Math.min(M.min, d); if (d < 0.1) M.dedans++;
    });
  }

  versBallon(frame, g, t, dt) {
    const c = COTES[this.jambeDuGeste(g)];
    const ecart = t - g.contact;
    const w = ecart < 0 ? clamp(1 + ecart / 0.1, 0, 1) : clamp(1 - ecart / 0.09, 0, 1);
    const cle = `${g.nom}:${g.contact}`;
    if (this.chute) { this.ballonContact.copy(this.chute.bout); this.clePrec = cle; }       // il dégage : le ballon l'attend au bout de sa chute
    else if (ecart <= 0.001 || this.clePrec !== cle) {
      // À l'image du contact, le ballon est peut-être déjà parti : le pied frappe là où il était, il ne court pas derrière.
      const B = v3(frame[BALL_AT], frame[BALL_AT + 1], frame[BALL_AT + 2]), V = this.vBallon ??= new THREE.Vector3();
      if (this.clePrec === cle && dt > 0 && ecart > -dt * 0.75 && B.distanceTo(cv(this.ballonContact).addScaledVector(V, dt)) > 0.2) this.ballonContact.addScaledVector(V, dt * 0.5); else this.ballonContact.copy(B);
      V.set(frame[BALL_AT + 3], frame[BALL_AT + 4], frame[BALL_AT + 5]); this.clePrec = cle;
    }
    if (!(w > 0)) return;
    const ballon = this.ballonContact;
    const P = this.orteil(c, v3());
    if (Math.hypot(ballon.x - P.x, ballon.z - P.z) > (ecart <= dt * 0.75 ? 1.4 : 1) || ballon.y > 1.2) return;      // jambe armée loin derrière : elle part quand même
    // Le bout du pied vise le bord du ballon, du côté d'où il vient.
    const vers = v3(P.x - ballon.x, 0, P.z - ballon.z);
    if (vers.lengthSq() < 1e-6) vers.set(0, 0, 1);
    const cible = vers.normalize().multiplyScalar(0.075).add(ballon);
    cible.y = Math.max(0.03, ballon.y - 0.03);
    this.jambe(c, cible, this.presse(c, cible, -ecart) ? 1 : w);
    if (Math.abs(ecart) <= Math.max(dt, 0.0001) * 0.75) this.aMesurer.push(() => {
      const bout = this.orteil(c, v3());
      const cheville = ou(this.bones[this.idx[`${c} Foot`]]);
      const proche = new THREE.Line3(cheville, bout).closestPointToPoint(ballon, true, v3());
      this.mesures.contacts.push({ geste: g.nom, pied: proche.distanceTo(ballon), bout: bout.distanceTo(ballon) });
      if (this.mesures.contacts.length > 50) this.mesures.contacts.shift();
    });
  }
}
