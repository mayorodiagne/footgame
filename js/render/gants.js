// Les gardiens en figurine, quand les vrais personnages manquent : de grands gants lisibles (paume, pouce, doigts), et des bras
// qui vont au ballon, l'entourent et ne le lâchent plus jusqu'à la relance, debout, en l'air ou couché.
import * as THREE from '../../vendor/three.module.js';
import { ACT } from '../sim/constants.js';
import { GESTE } from '../sim/parades.js';
import { BALL_AT, F, GESTE_AT } from './snapshot.js';

const HAUT = 0.29, AVANT = 0.28;          // bras et avant-bras de la figurine (m)
const BALLON = 0.16;                      // rayon du ballon tel qu'il est dessiné
const TAILLE = 1.25;
const CHUTE = 1.4;                        // des mains au pied, sur les trois images d'un dégagement éclair (m)
const A_COTE = 0.44;                      // battu, ses mains s'arrêtent à cette distance du ballon (m)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), doux = (u) => u * u * (3 - 2 * u);

// `sens` : +1, la paume regarde vers +z (main gauche) ; -1, main droite. Les doigts pendent vers -y, un peu refermés.
function geometrie(fusion, sens) {
  const mettre = (g, x, y, z, rx = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z * sens), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx * sens, 0, rz)), new THREE.Vector3(1, 1, 1))); return g; };
  const paume = new THREE.SphereGeometry(1, 9, 7); paume.scale(0.062, 0.068, 0.034);
  const L = [mettre(new THREE.CylinderGeometry(0.052, 0.044, 0.07, 9), 0, 0, 0), mettre(paume, 0, -0.075, 0), mettre(new THREE.CapsuleGeometry(0.019, 0.05, 2, 6), 0.068, -0.082, 0.024, -0.5, 0.7)];
  for (let d = 0; d < 4; d++) {
    const x = (d - 1.5) * 0.029, long = d === 0 || d === 3 ? 0.032 : 0.042;
    L.push(mettre(new THREE.CapsuleGeometry(0.0165, long, 2, 6), x, -0.145, 0.008, -0.3), mettre(new THREE.CapsuleGeometry(0.0155, long * 0.8, 2, 6), x, -0.188, 0.032, -0.85));
  }
  const g = fusion(L); g.scale(TAILLE, TAILLE, TAILLE);
  return g;
}

/** Dégagement : où en est le ballon entre les mains (0) et le pied (1), à l'image d'après. Un geste très bref se répartit sur toutes ses images, sans bond. */
export function tombe(t, dt, contact) { if (contact < 0.09) return clamp(t / contact, 0, 1); const u = clamp((t + dt) / contact, 0, 1); return u * (0.6 + 0.4 * u); }

export class GantsSimples {
  constructor(group, fusion) {
    this.mains = [1, -1].map((sens) => {
      const im = new THREE.InstancedMesh(geometrie(fusion, sens), new THREE.MeshLambertMaterial({ color: 0xffffff }), 2);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.visible = false;
      group.add(im); return im;
    });
    this.manque = new THREE.Vector3();
    this.G = [0, 1].map(() => ({ prise: -1, de: new THREE.Vector3(), vu: new THREE.Vector3(), lache: 0, ecart: new THREE.Vector3(), tient: false, elan: new THREE.Vector3(), coude: [new THREE.Vector3(), new THREE.Vector3()], poignet: [new THREE.Vector3(), new THREE.Vector3()], ecarts: [9, 9] }));
    const V = () => new THREE.Vector3();
    this.t = { S: V(), T: V(), P: V(), K: V(), d: V(), n: V(), x: V(), y: V(), z: V(), lat: V(), av: V(), b: V(), p: V(), f: V(), m: new THREE.Matrix4() };
    this.nul = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  cacher(n) { for (const im of this.mains) im.setMatrixAt(n, this.nul); this.G[n].prise = -1; this.G[n].tient = false; this.G[n].lache = 0; this.G[n].elan.set(0, 0, 0); }

  /** Où sont le coude et le poignet dans la pose de la figurine : point de départ des bras. */
  noter(n, cote, avant, main) { this.G[n].coude[cote].setFromMatrixPosition(avant); this.G[n].poignet[cote].setFromMatrixPosition(main); }

  // Segment qui pend de `a` vers `b`, à l'échelle E ; `av` : l'avant du corps.
  segment(a, b, av, E) {
    const { x, y, z, m } = this.t;
    y.subVectors(a, b).normalize(); x.copy(av).addScaledVector(y, -av.dot(y));
    if (x.lengthSq() < 1e-4) x.set(y.y, -y.x, 0);
    x.normalize(); z.crossVectors(x, y);
    return m.makeBasis(x.multiplyScalar(E), y.multiplyScalar(E), z.multiplyScalar(E)).setPosition(a);
  }

  /** Les deux bras du gardien `n` (acteur `i`), une fois le buste posé. */
  poser(n, i, parts, torse, E, frame, k, dt) {
    const g = this.G[n], { S, T, P, K, d, x, y, z, lat, av, b, p, f, m } = this.t;
    b.set(frame[BALL_AT], frame[BALL_AT + 1], frame[BALL_AT + 2]);
    const vx = frame[BALL_AT + 3], vy = frame[BALL_AT + 4], vz = frame[BALL_AT + 5], arrete = !vx && !vy && !vz;
    const etat = frame[k + F.ACTION], t = frame[k + F.T], loin = Math.hypot(b.x - frame[k], b.z - frame[k + 1]);
    const lancer = etat === ACT.RELANCE && frame[k + F.AY] < 2 ? clamp(t / (frame[k + F.CONTACT] || 0.2), 0, 1) : 0;
    const tenu = arrete && loin < 0.95 && (etat === ACT.DIVE || etat === ACT.HOLD || etat === ACT.CLAIM || (etat === ACT.RELANCE && frame[k + F.AY] < 2) || (etat === ACT.NONE && b.y > 0.9));
    const pied = etat === ACT.LOB && arrete && loin < 0.95 && b.y > 0.9 && t < (frame[k + F.CONTACT] || 0) ? tombe(t, dt, frame[k + F.CONTACT]) : -1;
    torse.extractBasis(av, y, lat); av.normalize(); lat.normalize();

    if (tenu) {
      // Contre la poitrine, porté par le buste : le ballon le suit debout comme couché.
      p.set(0.33, 0.27, 0).applyMatrix4(torse);
      if (g.prise < 0) { g.prise = 0; if (g.vu.distanceTo(p) < 2.5) g.de.copy(g.vu); else g.de.copy(p); }
      const e = doux(clamp(g.prise / 0.24, 0, 1)); g.prise += dt;
      p.lerp(g.de, 1 - e);
      if (lancer > 0) { d.subVectors(g.poignet[1], g.coude[1]).normalize(); T.copy(g.poignet[1]).addScaledVector(d, 0.1 * E).addScaledVector(lat, -BALLON); p.lerp(T, doux(clamp(lancer / 0.5, 0, 1))); }
      // Jamais plus loin que les bras ne peuvent aller.
      S.set(0, 0.5, 0).applyMatrix4(torse); d.subVectors(p, S); const l = d.length(), max = 0.6 * E;
      if (l > max && lancer <= 0) p.copy(S).addScaledVector(d, (l + (max - l) * clamp(g.prise / 0.08, 0, 1)) / l);
      p.y = Math.max(p.y, BALLON);
      g.vu.copy(p); g.tient = true; g.lache = 0;
    } else if (pied >= 0) {
      // Dégagement : il lâche le ballon, qui tombe devant lui jusqu'au pied qui part.
      if (g.chute === undefined) g.chute = g.de.copy(g.vu);
      p.set(frame[k] + frame[k + F.AX] * 0.62 * E, 0.46 * E, frame[k + 1] + frame[k + F.AZ] * 0.62 * E);
      // Dégagement éclair, ballon tenu haut : il tombe un peu plus près des mains, sans jamais sauter.
      d.subVectors(p, g.de); const long = d.length(); if (long > CHUTE) p.copy(g.de).addScaledVector(d, CHUTE / long);
      g.vu.copy(g.de).lerp(p, pied); g.tient = true; g.prise = -1;
    } else {
      if (g.tient) { g.ecart.subVectors(g.vu, b); g.lache = g.ecart.length() < 2.2 ? 0.12 : 0; }
      g.chute = undefined;
      g.tient = false; g.prise = -1; g.lache = Math.max(0, g.lache - dt);
      g.vu.copy(b).addScaledVector(g.ecart, g.lache / 0.12);
    }

    // Vers où tendre les bras : le ballon tenu, ou l'endroit où il va passer dans le quart de seconde.
    let w = 0;
    if (tenu) { w = 1; p.copy(g.vu); }
    else if (pied >= 0) { w = 1 - clamp(pied / 0.4, 0, 1); p.copy(g.vu); }
    else if (etat === ACT.RELANCE && frame[k + F.AY] === 2) { w = 1 - clamp((t - 0.13) / 0.14, 0, 1); p.copy(g.vu); }
    else if (!arrete || b.y > 0.3) {
      S.set(0, 0.45, 0).applyMatrix4(torse); let pres = 9, quand = 0;      // en plongeon, la main va au-devant du ballon : un point plus loin sur sa route ne compte que s'il est bien plus près
      for (let q = 0; q <= 8; q++) { const s = q * 0.03, X = b.x + vx * s, Y = Math.max(BALLON, b.y + vy * s - 4.9 * s * s), Z = b.z + vz * s, l = Math.hypot(X - S.x, Y - S.y, Z - S.z); if (l < pres - (s > 0 && etat === ACT.DIVE && pres < 1.5 * E ? 0.25 : 0)) { pres = l; quand = s; p.set(X, Y, Z); } }
      if (frame[k + F.APPEL] > 0) w = clamp(((etat === ACT.DIVE || etat === ACT.CLAIM ? 1.75 : 1.15) * E - pres) / 0.25, 0, 1) * clamp(1 - (quand - 0.04) / 0.2, 0, 1);
      if (frame[k + F.APPEL] < 1 && w > 0) { d.subVectors(S, p); d.x = 0; p.addScaledVector(d.normalize(), A_COTE * E); }      // battu : le ballon passe à côté
    }

    // Une seule main, comme les vrais personnages (humain.js) : celle du bas au ras du sol, celle du dessus en lucarne. Du pied, aucune.
    const geste = frame[GESTE_AT + n], versDroite = frame[k + F.SIDE] * Math.cos(frame[k + F.FACING]) >= 0 ? 1 : 0;
    let seule = -1;
    if (!tenu && etat === ACT.DIVE && (geste === GESTE.BAS || geste === GESTE.HAUT)) seule = geste === GESTE.BAS ? versDroite : 1 - versDroite;
    else if (!tenu && etat === ACT.PARADE) seule = geste === GESTE.PIED || p.y < 0.55 ? 2 : versDroite;

    let mains = 0; this.manque.set(0, 0, 0);
    for (let c = 0; c < 2; c++) {
      const cote = c ? 1 : -1, droit = c ? 1 : 1 - clamp((lancer - 0.2) / 0.25, 0, 1), poids = seule < 0 || seule === c ? w * droit : 0;
      S.set(0, 0.5, cote * 0.235).applyMatrix4(torse);
      T.copy(p); d.subVectors(p, S).normalize(); if (seule < 0) T.addScaledVector(lat, cote * BALLON * 0.95).addScaledVector(d, -0.07 * E); else T.addScaledVector(d, -BALLON - 0.05 * E);
      P.copy(g.poignet[c]).lerp(T, poids); if (poids > 0.3) { mains++; this.manque.add(P); }
      d.subVectors(P, S); const a = HAUT * E, r = AVANT * E, l = clamp(d.length(), Math.abs(a - r) + 0.01, (a + r) * 0.999); d.normalize(); P.copy(S).addScaledVector(d, l);
      if (poids > 0.3) this.manque.sub(P);
      // Le coude reste du côté où la pose le mettait ; à défaut, vers le bas et le dehors.
      K.subVectors(g.coude[c], S); K.addScaledVector(d, -K.dot(d));
      if (K.lengthSq() < 4e-4) { K.copy(lat).multiplyScalar(cote).addScaledVector(av, -0.3); K.addScaledVector(d, -K.dot(d)); }
      K.normalize(); const q = (a * a + l * l - r * r) / (2 * l); K.multiplyScalar(Math.sqrt(Math.max(0, a * a - q * q))).addScaledVector(d, q).add(S);
      (c ? parts.upperR : parts.upperL).setMatrixAt(i, this.segment(S, K, av, E));
      (c ? parts.foreR : parts.foreL).setMatrixAt(i, this.segment(K, P, av, E));
      // La main : paume vers le ballon, doigts autour ; au repos, dans l'axe de l'avant-bras.
      f.subVectors(P, K).normalize(); y.copy(lat).multiplyScalar(-cote);
      if (poids > 0) { x.subVectors(p, P).normalize(); y.lerp(x, poids).normalize(); }
      f.addScaledVector(y, -f.dot(y)); if (f.lengthSq() < 0.02) f.copy(av).addScaledVector(y, -av.dot(y)); f.normalize();
      z.copy(y).multiplyScalar(c ? -1 : 1); T.copy(f).negate(); x.crossVectors(T, z);
      this.mains[c].setMatrixAt(n, m.makeBasis(x.multiplyScalar(E), T.multiplyScalar(E), z.multiplyScalar(E)).setPosition(P));
      (c ? parts.handR : parts.handL).setMatrixAt(i, this.nul);
      // Du milieu de la paume à la surface du ballon : mesuré par les tests.
      g.ecarts[c] = P.addScaledVector(f, 0.09 * E).distanceTo(g.vu) - BALLON;
    }
    // Ce qui manque au bout des doigts : le corps s'allonge d'autant à l'image suivante, sans bond (players.js). Battu, il ne l'aura pas.
    const va = !tenu && mains > 0 && frame[k + F.APPEL] > 0 && (etat === ACT.DIVE || etat === ACT.CLAIM || etat === ACT.PARADE);
    if (va) this.manque.divideScalar(mains).add(g.elan); else this.manque.set(0, 0, 0);
    const max = (etat === ACT.PARADE ? 0.35 : 0.75) * E; if (this.manque.length() > max) this.manque.setLength(max);
    d.subVectors(this.manque, g.elan); const pas = (va ? 11 : 2.5) * dt; if (d.length() > pas) d.setLength(pas); g.elan.add(d);
    return g.tient || g.lache > 0 ? g.vu : null;
  }

  montrer(oui) { for (const im of this.mains) { im.visible = oui; if (oui) im.instanceMatrix.needsUpdate = true; } }
}
