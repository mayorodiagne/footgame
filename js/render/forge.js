// Forge les cycles de course sur le squelette du joueur, une fois, au chargement : quatre allures, du footing au sprint,
// dans le même format que les mouvements captés. Pendant l'appui, le bout du pied recule exactement à la vitesse de la
// course : il ne glisse pas. En l'air, la jambe suit les angles de foulee.js.
import * as THREE from '../../vendor/three.module.js';
import { ALLURES, MARCHES, corps, corpsMarche, elanMarche, force, jambe, jambeMarche, semelleMarche } from './foulee.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), NX = new THREE.Vector3(-1, 0, 0);
const axe = (v, a) => new THREE.Quaternion().setFromAxisAngle(v, a);
const doux = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const TAU = Math.PI * 2;

// Longueurs et directions du squelette au repos, dans le repère du personnage.
function squelette(h) {
  const E = h.root.scale.x, P0 = h.bones.map((b) => b.getWorldPosition(new THREE.Vector3()).divideScalar(E)), I = h.idx;
  const de = (a, b) => P0[I[b]].clone().sub(P0[I[a]]), os = {};
  for (const c of ['L', 'R']) {
    os[c] = { hanche: de('Pelvis', `${c} Thigh`), cuisse: de(`${c} Thigh`, `${c} Calf`), tibia: de(`${c} Calf`, `${c} Foot`), pied: de(`${c} Foot`, `${c} Toe0`), bras: de(`${c} UpperArm`, `${c} Forearm`).length(), avant: de(`${c} Forearm`, `${c} Hand`).length() };
    os[c].a = os[c].cuisse.length(); os[c].b = os[c].tibia.length();
    // Au repos la jambe n'est pas tout à fait à la verticale : l'angle zéro, lui, l'est.
    const bas = new THREE.Vector3(0, -1, 0);
    os[c].droitC = new THREE.Quaternion().setFromUnitVectors(os[c].cuisse.clone().normalize(), bas); os[c].droitT = new THREE.Quaternion().setFromUnitVectors(os[c].tibia.clone().normalize(), bas);
  }
  return { os, de, P0 };
}

// Orientations dans le repère du personnage -> clip : chaque os par rapport à celui qui le porte, sans saut de signe.
function ecrire(h, rot, i, W) {
  const B = h.bones.length;
  for (let b = 0; b < B; b++) {
    const l = h.parent[b] < 0 ? W[b] : W[h.parent[b]].clone().invert().multiply(W[b]), a = (i * B + b) * 4, p = a - B * 4;
    const s = i && l.x * rot[p] + l.y * rot[p + 1] + l.z * rot[p + 2] + l.w * rot[p + 3] < 0 ? -32767 : 32767;
    rot[a] = l.x * s; rot[a + 1] = l.y * s; rot[a + 2] = l.z * s; rot[a + 3] = l.w * s;
  }
}

/** `h` : un personnage (os, orientations de repos) ; `fps` : images par seconde des clips. */
export function forgerFoulees(h, fps) {
  const { os } = squelette(h);
  return ALLURES.map(([v, T, pose]) => {
    const n = Math.round(T * fps), cycle = n / fps, avance = v * cycle, k = force(v), appui = avance * pose;
    const large = 0.085 - 0.035 * k, devant = appui * 0.46;                  // écart des pieds, et pose un peu devant la hanche
    const instants = Array.from({ length: n }, (_, i) => corps(i / n, pose, k));
    const bassinDe = (c) => axe(Y, c.lacet).multiply(axe(Z, c.roulis)).multiply(axe(X, c.tangage));
    // Bout du pied et cheville pendant l'appui, bassin à l'origine ; `s` de 0 (posé) à 1 (poussée).
    const cheville = (c, s, y, k2) => {
      const { semelle } = jambe(s * pose * 0.99999, pose, k2), cote = c === 'L' ? 1 : -1;
      return { semelle, p: new THREE.Vector3(cote * large, h.sol - y, devant - appui * s).sub(os[c].pied.clone().applyQuaternion(axe(X, semelle))) };
    };
    // Bassin aussi haut que les jambes le permettent : presque tendues à la pose et à la poussée.
    let Y0 = 1.02;
    const tendue = () => {
      for (let i = 0; i < n; i++) for (const [c, d] of [['L', 0], ['R', 0.5]]) {
        const f = (i / n + d) % 1;
        if (f >= pose) continue;
        const { p } = cheville(c, f / pose, Y0 + instants[i].y, k);
        if (p.distanceTo(os[c].hanche.clone().applyQuaternion(bassinDe(instants[i]))) > (os[c].a + os[c].b) * 0.99) return true;
      }
      return false;
    };
    while (tendue() && Y0 > 0.7) Y0 -= 0.002;
    // Angles de la jambe posée : le genou va devant.
    const poser = (c, s, corpsI) => {
      const { p, semelle } = cheville(c, s, Y0 + corpsI.y, k), H = os[c].hanche.clone().applyQuaternion(bassinDe(corpsI)), d = p.sub(H);
      const { a, b } = os[c], l = Math.min(d.length(), (a + b) * 0.9995), dir = Math.atan2(d.z, Math.hypot(d.y, 0)), ecart = Math.atan2(d.x, -d.y);
      const cuisse = dir + Math.acos((a * a + l * l - b * b) / (2 * a * l)), genou = Math.PI - Math.acos((a * a + b * b - l * l) / (2 * a * b));
      return { cuisse, genou, ecart, cheville: semelle + cuisse - genou, sol: true };
    };
    const lire = (c, f, i) => {
      if (f < pose) return poser(c, f / pose, instants[i]);
      const j = jambe(f, pose, k), w = j.vol, a = jambe(pose, pose, k), z = jambe(0.99999, pose, k);
      // La jambe quitte la pelouse et la retrouve sans à-coup : l'écart avec l'appui se perd en route.
      const at = (g) => corps((g + (c === 'L' ? 0 : 0.5)) % 1, pose, k), fin = poser(c, 1, at(pose)), debut = poser(c, 0, at(0));
      const r = {}, u = 1 - doux(w / 0.5), v2 = doux((w - 0.55) / 0.45);
      for (const q of ['cuisse', 'genou', 'cheville']) r[q] = j[q] + (fin[q] - a[q]) * u + (debut[q] - z[q]) * v2;
      r.genou = Math.max(0.05, r.genou);
      r.ecart = fin.ecart * u + debut.ecart * v2 + 0.03 * (c === 'L' ? 1 : -1) * Math.sin(Math.PI * w);
      return r;
    };
    const B = h.bones.length, rot = new Int16Array(n * B * 4), racine = new Float32Array(n * 3), appuis = new Uint8Array(n), W = new Array(B);
    for (let i = 0; i < n; i++) {
      const c = instants[i], bassin = bassinDe(c), torse = axe(Y, c.epaules).multiply(axe(Z, c.balance)).multiply(axe(X, c.buste)), tete = axe(X, 0.1 + 0.05 * k);
      const delta = {
        Pelvis: bassin, Spine: bassin.clone(), Spine1: bassin.clone().slerp(torse, 0.55), Spine2: torse,
        Neck: torse.clone().slerp(tete, 0.55), Head: tete,
      };
      for (const [m, cote, d, g] of [['L', 1, 0, 'G'], ['R', -1, 0.5, 'D']]) {
        const f = (i / n + d) % 1, j = lire(m, f, i), tibia = j.cuisse - j.genou, semelle = tibia - j.cheville;
        const cuisse = axe(Z, j.ecart).multiply(axe(NX, j.cuisse));
        delta[`${m} Thigh`] = cuisse.multiply(os[m].droitC); delta[`${m} Calf`] = axe(Z, j.ecart).multiply(axe(NX, tibia)).multiply(os[m].droitT);
        delta[`${m} Foot`] = axe(NX, semelle);
        // Talon levé, les orteils restent à plat ; en l'air, ils suivent le pied.
        delta[`${m} Toe0`] = axe(NX, j.sol ? Math.max(semelle, -0.12) : semelle * 0.8);
        if (j.sol) appuis[i] |= cote > 0 ? 1 : 2;
        brasDe(h, delta, torse, m, cote, c, g);
      }
      for (let b = 0; b < B; b++) W[b] = delta[h.noms[b]].multiply(h.W0[b]);
      ecrire(h, rot, i, W);
      racine[i * 3] = 0.012 * Math.cos(TAU * (i / n - pose / 2)); racine[i * 3 + 1] = Y0 + c.y; racine[i * 3 + 2] = 0;
    }
    return { images: n, fps, cycle, avance, duree: cycle, rot, racine, appuis, depart: 0, pied: 1, cle: 0, contact: [0, 0, 0], source: 'foulee.js' };
  });
}

// Dans ce squelette, les cuisses tiennent au bas de la colonne (Spine), pas au bassin : pour que les hanches tournent, les deux bougent ensemble.
/** La marche, trois allures : même principe, avec le déroulé du pied, du talon aux orteils. */
export function forgerMarches(h, fps) {
  const { os } = squelette(h);
  return MARCHES.map(([v, T, pose]) => {
    const n = Math.round(T * fps), cycle = n / fps, avance = v * cycle, k = elanMarche(v), appui = avance * pose, large = 0.075, devant = appui * 0.53;
    const instants = Array.from({ length: n }, (_, i) => corpsMarche(i / n, pose, k)), haut = h.sol - os.L.pied.y, TALON = new THREE.Vector3(0, haut, 0.05);
    const bassinDe = (c) => axe(Y, c.lacet).multiply(axe(Z, c.roulis)).multiply(axe(X, c.tangage));
    const cheville = (c, s, y) => {
      const w = semelleMarche(s, k), x = (c === 'L' ? 1 : -1) * large, z = devant - appui * s, pied = os[c].pied;
      // Talon posé, orteils en l'air : la cheville tourne autour du talon. Ensuite, autour du bout du pied.
      const p = w < 0 ? TALON.clone().applyQuaternion(axe(X, w)).add(new THREE.Vector3(x - pied.x, -y, z - pied.z - TALON.z)) : new THREE.Vector3(x, h.sol - y, z).sub(pied.clone().applyQuaternion(axe(X, w)));
      return { semelle: w, p };
    };
    let Y0 = 1.02;
    const tendue = () => {
      for (let i = 0; i < n; i++) for (const [c, d] of [['L', 0], ['R', 0.5]]) {
        const f = (i / n + d) % 1;
        if (f < pose && cheville(c, f / pose, Y0 + instants[i].y).p.distanceTo(os[c].hanche.clone().applyQuaternion(bassinDe(instants[i]))) > (os[c].a + os[c].b) * 0.998) return true;
      }
      return false;
    };
    while (tendue() && Y0 > 0.7) Y0 -= 0.002;
    const poser = (c, s, corpsI) => {
      const { p, semelle } = cheville(c, s, Y0 + corpsI.y), d = p.sub(os[c].hanche.clone().applyQuaternion(bassinDe(corpsI))), { a, b } = os[c], l = Math.min(d.length(), (a + b) * 0.9995);
      const cuisse = Math.atan2(d.z, Math.abs(d.y)) + Math.acos((a * a + l * l - b * b) / (2 * a * l)), genou = Math.PI - Math.acos((a * a + b * b - l * l) / (2 * a * b));
      return { cuisse, genou, ecart: Math.atan2(d.x, -d.y), cheville: semelle + cuisse - genou, s };
    };
    const lire = (c, f, i) => {
      if (f < pose) return poser(c, f / pose, instants[i]);
      const w = (f - pose) / (1 - pose), j = jambeMarche(w, k), a = jambeMarche(0, k), z = jambeMarche(1, k), at = (g) => corpsMarche((g + (c === 'L' ? 0 : 0.5)) % 1, pose, k), fin = poser(c, 1, at(pose)), debut = poser(c, 0, at(0));
      const r = {}, u = 1 - doux(w / 0.6), v2 = doux((w - 0.45) / 0.55);
      for (const q of ['cuisse', 'genou', 'cheville']) r[q] = j[q] + (fin[q] - a[q]) * u + (debut[q] - z[q]) * v2;
      r.genou = Math.max(0.05, r.genou); r.ecart = fin.ecart * u + debut.ecart * v2 + 0.02 * (c === 'L' ? 1 : -1) * Math.sin(Math.PI * w); r.s = -1;
      return r;
    };
    const B = h.bones.length, rot = new Int16Array(n * B * 4), racine = new Float32Array(n * 3), appuis = new Uint8Array(n), W = new Array(B);
    for (let i = 0; i < n; i++) {
      const c = instants[i], bassin = bassinDe(c), torse = axe(Y, c.epaules).multiply(axe(Z, c.balance)).multiply(axe(X, c.buste)), tete = axe(X, 0.04);
      const delta = { Pelvis: bassin, Spine: bassin.clone(), Spine1: bassin.clone().slerp(torse, 0.55), Spine2: torse, Neck: torse.clone().slerp(tete, 0.5), Head: tete };
      for (const [m, cote, d, g] of [['L', 1, 0, 'G'], ['R', -1, 0.5, 'D']]) {
        const j = lire(m, (i / n + d) % 1, i), tibia = j.cuisse - j.genou, semelle = tibia - j.cheville;
        delta[`${m} Thigh`] = axe(Z, j.ecart).multiply(axe(NX, j.cuisse)).multiply(os[m].droitC); delta[`${m} Calf`] = axe(Z, j.ecart).multiply(axe(NX, tibia)).multiply(os[m].droitT);
        delta[`${m} Foot`] = axe(NX, semelle); delta[`${m} Toe0`] = axe(NX, semelle > 0 ? semelle : j.s >= 0 ? Math.max(semelle, -0.12) : semelle * 0.7);
        // Le bout du pied ne bouge plus dès qu'il frôle l'herbe.
        if (j.s >= 0.08) appuis[i] |= cote > 0 ? 1 : 2;
        brasDe(h, delta, torse, m, cote, c, g);
      }
      for (let b = 0; b < B; b++) W[b] = delta[h.noms[b]].multiply(h.W0[b]);
      ecrire(h, rot, i, W);
      racine[i * 3] = 0.02 * Math.cos(TAU * (i / n - pose / 2)); racine[i * 3 + 1] = Y0 + c.y; racine[i * 3 + 2] = 0;
    }
    return { images: n, fps, cycle, avance, duree: cycle, rot, racine, appuis, depart: 0, pied: 1, cle: 0, contact: [0, 0, 0], source: 'foulee.js' };
  });
}

// Bras de course dans les repères du personnage : coude plié, main de la poche à la poitrine, à l'opposé de la jambe.
function brasDe(h, delta, torse, m, cote, c, g) {
  const epaule = torse.clone().multiply(axe(Z, cote * c[`ecart${g}`]));
  const bras = epaule.multiply(axe(NX, c[`bras${g}`]));
  delta[`${m} Clavicle`] = torse.clone().multiply(axe(Y, cote * -0.12 * c[`bras${g}`]));
  delta[`${m} UpperArm`] = bras.clone().multiply(h.pend[m].haut);
  const pli = bras.multiply(axe(Y, -cote * c[`dedans${g}`])).multiply(axe(NX, c[`coude${g}`]));
  delta[`${m} Forearm`] = pli.clone().multiply(h.pend[m].avant);
  delta[`${m} Hand`] = pli.multiply(axe(NX, c[`main${g}`])).multiply(h.pend[m].avant);
}

// Les captures de marche et de trot tiennent un bras trop haut : on garde leurs jambes et leur buste, et `bras(cycle)` rend
// aux bras un balancier détendu.
export function rendreLesBras(h, clip, bras) {
  const B = h.bones.length, l = new THREE.Quaternion(), W = Array.from({ length: B }, () => new THREE.Quaternion());
  for (let i = 0; i < clip.images; i++) {
    for (let b = 0; b < B; b++) { const a = (i * B + b) * 4; l.set(clip.rot[a], clip.rot[a + 1], clip.rot[a + 2], clip.rot[a + 3]).normalize(); if (h.parent[b] < 0) W[b].copy(l); else W[b].copy(W[h.parent[b]]).multiply(l); }
    const torse = W[h.idx.Spine2].clone().multiply(h.W0inv[h.idx.Spine2]), c = bras((i / clip.images - clip.depart + 1) % 1), delta = {};
    for (const [m, cote, g] of [['L', 1, 'G'], ['R', -1, 'D']]) brasDe(h, delta, torse, m, cote, c, g);
    for (const [nom, d] of Object.entries(delta)) W[h.idx[nom]] = d.multiply(h.W0[h.idx[nom]]);
    ecrire(h, clip.rot, i, W);
  }
}

// Bras de la marche (détendus, presque tendus) et du trot, aux mêmes repères que foulee.js.
export function balancier(devant, repos, ampleur, coude, plie, ecart) {
  const R = Math.PI / 180;
  return (f) => {
    const c = {};
    for (const [g, d] of [['G', 0], ['D', Math.PI]]) {
      const b = TAU * f + d - TAU * devant, avant = -Math.cos(b), retard = -Math.cos(b - 0.45);
      c[`bras${g}`] = (repos + ampleur * avant) * R; c[`coude${g}`] = (coude + plie * retard) * R; c[`ecart${g}`] = ecart * R; c[`dedans${g}`] = (14 + 8 * Math.max(0, avant)) * R; c[`main${g}`] = (8 - 8 * retard) * R;
    }
    return c;
  };
}

// ---------------------------------------------------------------- Attentes
// Un joueur arrêté n'est jamais immobile : il respire, passe son poids d'une jambe sur l'autre, regarde. Toutes les attentes
// ont les pieds au même endroit : on passe de l'une à l'autre sans que les semelles glissent.
const PIEDS = { L: [0.135, 0.05, 0.2], R: [-0.125, -0.05, -0.24] };       // écart, avance, ouverture

// Orientation d'un membre dont l'axe va vers `bas`, l'avant tourné vers `devant`.
function base(bas, devant) {
  const y = bas.clone().negate(), z = devant.clone().addScaledVector(y, -devant.dot(y)).normalize(), x = y.clone().cross(z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
// Milieu d'un membre à deux os, plié du côté de `vers`.
function pli(H, A, a, b, vers) {
  const d = A.clone().sub(H), l = Math.min(d.length(), (a + b) * 0.9995), dir = d.normalize(), cote = vers.clone().addScaledVector(dir, -vers.dot(dir)).normalize();
  const x = (a * a + l * l - b * b) / (2 * l);
  return H.clone().addScaledVector(dir, x).addScaledVector(cote, Math.sqrt(Math.max(0, a * a - x * x)));
}

/** `pose(t)` : bassin, buste, tête et bras à l'instant t (s) ; `duree` : la boucle ; `miroir` : l'autre jambe d'appui. */
function attente(h, S, pose, duree, miroir = 1, cadence = 10) {
  const n = Math.round(duree * cadence), B = h.bones.length, rot = new Int16Array(n * B * 4), racine = new Float32Array(n * 3), { os, de } = S, I = h.idx, bras0 = {};
  for (const c of ['L', 'R']) bras0[c] = new THREE.Vector3(c === 'L' ? 0.12 : -0.12, -1, 0).normalize();
  for (let i = 0; i < n; i++) {
    const p = pose(i / cadence), D = {}, W = new Array(B), lieu = {};
    D.Pelvis = axe(Y, (p.lacet || 0) * miroir).multiply(axe(Z, (p.roulis || 0) * miroir)).multiply(axe(X, p.tangage || 0));
    D.Spine2 = axe(Y, (p.epaules || 0) * miroir).multiply(axe(Z, (p.balance || 0) * miroir)).multiply(axe(X, p.buste || 0));
    D.Spine = D.Pelvis.clone().slerp(D.Spine2, 0.35); D.Spine1 = D.Pelvis.clone().slerp(D.Spine2, 0.7);
    D.Head = axe(Y, (p.regard || 0) * miroir).multiply(axe(X, p.nuque || 0)); D.Neck = D.Spine2.clone().slerp(D.Head, 0.5);
    lieu.Pelvis = new THREE.Vector3((p.x || 0) * miroir, p.y, p.z || 0);
    for (const [a, b] of [['Pelvis', 'Spine'], ['Spine', 'Spine1'], ['Spine1', 'Spine2']]) lieu[b] = de(a, b).applyQuaternion(D[a]).add(lieu[a]);
    for (const c of ['L', 'R']) {
      const cote = c === 'L' ? 1 : -1, moi = miroir > 0 ? c : c === 'L' ? 'R' : 'L', [px, pz, po] = PIEDS[moi], ouvre = po * miroir, pied = axe(Y, ouvre), devant = new THREE.Vector3(Math.sin(ouvre), 0, Math.cos(ouvre));
      const cheville = new THREE.Vector3(px * miroir, h.sol, pz).sub(os[c].pied.clone().applyQuaternion(pied)), H = os[c].hanche.clone().applyQuaternion(D.Pelvis).add(lieu.Pelvis), G = pli(H, cheville, os[c].a, os[c].b, devant);
      D[`${c} Thigh`] = base(G.clone().sub(H).normalize(), devant).multiply(os[c].droitC); D[`${c} Calf`] = base(cheville.clone().sub(G).normalize(), devant).multiply(os[c].droitT);
      D[`${c} Foot`] = pied; D[`${c} Toe0`] = pied.clone();
      const b = p.bras(moi, i / cadence);
      if (b.main) {
        // La main va à un endroit précis (hanche, genou, tête) ; le coude part du côté demandé.
        D[`${c} Clavicle`] = D.Spine2.clone().multiply(axe(Z, cote * (b.hausse || 0)));
        const E = de('Spine2', `${c} Clavicle`).applyQuaternion(D.Spine2).add(lieu.Spine2).add(de(`${c} Clavicle`, `${c} UpperArm`).applyQuaternion(D[`${c} Clavicle`]));
        const repere = b.sur === 'genou' ? G : b.sur === 'tete' ? de('Spine2', 'Neck').applyQuaternion(D.Spine2).add(lieu.Spine2).add(de('Neck', 'Head').applyQuaternion(D.Neck)) : lieu.Pelvis, tourne = b.sur === 'tete' ? D.Head : b.sur === 'genou' ? pied : D.Pelvis;
        const M = new THREE.Vector3(b.main[0] * cote, b.main[1], b.main[2]).applyQuaternion(tourne).add(repere), C = pli(E, M, os[c].bras, os[c].avant, new THREE.Vector3(b.coude[0] * cote, b.coude[1], b.coude[2]).applyQuaternion(D.Spine2));
        const haut = new THREE.Quaternion().setFromUnitVectors(bras0[c].clone().applyQuaternion(D.Spine2), C.clone().sub(E).normalize()).multiply(D.Spine2);
        const avant = new THREE.Quaternion().setFromUnitVectors(bras0[c].clone().applyQuaternion(haut), M.clone().sub(C).normalize()).multiply(haut);
        D[`${c} UpperArm`] = haut.multiply(h.pend[c].haut);
        D[`${c} Hand`] = avant.clone().multiply(axe(Y, cote * (b.vrille || 0))).multiply(axe(NX, b.poignet || 0)).multiply(axe(Z, cote * (b.casse || 0))).multiply(h.pend[c].avant);
        D[`${c} Forearm`] = avant.multiply(axe(Y, cote * (b.vrille || 0) * 0.5)).multiply(h.pend[c].avant);
      } else brasDe(h, D, D.Spine2, c, cote, { brasX: b.bras, coudeX: b.coude, ecartX: b.ecart, dedansX: b.dedans ?? 0.25, mainX: b.pli ?? 0.12 }, 'X');
    }
    for (let b = 0; b < B; b++) W[b] = D[h.noms[b]].clone().multiply(h.W0[b]);
    ecrire(h, rot, i, W);
    racine.set([lieu.Pelvis.x, lieu.Pelvis.y, lieu.Pelvis.z], i * 3);
  }
  void I;
  return { images: n, fps: cadence, cycle: duree, avance: 0, duree, rot, racine, appuis: new Uint8Array(n).fill(3), depart: 0, pied: 1, cle: 0, contact: [0, 0, 0], source: 'forge.js' };
}

/** Les attentes et les gestes d'humeur, pour une jambe d'appui (`miroir` 1) ou l'autre (-1). */
export function forgerAttentes(h, miroir) {
  const S = squelette(h), sin = (t, T, d = 0) => Math.sin(TAU * (t / T + d));
  const poids = (t, T) => Math.tanh(2.4 * sin(t, T)) / Math.tanh(2.4);         // il passe d'une jambe à l'autre, et y reste
  const pend = (e = 0) => (c, t) => ({ bras: 0.03 + (c === 'L' ? 0.05 : -0.02) + 0.02 * sin(t, 4, c === 'L' ? 0 : 0.3), ecart: 0.13 + e, coude: 0.3 + 0.03 * sin(t, 4, 0.2), dedans: 0.35 });
  const relax = (T) => (t) => {
    const w = poids(t, T), r = sin(t, 4);
    return { x: 0.036 * w, y: 0.878 - 0.004 * r, z: -0.005, roulis: 0.055 * w, balance: -0.03 * w, epaules: 0.04 * sin(t, T, 0.1), lacet: 0.05 * w, tangage: 0.02, buste: 0.045 + 0.012 * r, nuque: 0.03, bras: pend() };
  };
  const boucle = (pose, T, cadence) => attente(h, S, pose, T, miroir, cadence);
  return {
    // Prêt à jouer : sur l'avant des pieds, genoux souples, bras décollés du corps.
    repos: boucle((t) => {
      const w = poids(t, 8), r = sin(t, 2);
      return { x: 0.03 * w, y: 0.846 - 0.006 * r, z: -0.03, roulis: 0.03 * w, tangage: 0.1, buste: 0.19 + 0.012 * r, balance: -0.02 * w, epaules: 0.05 * sin(t, 8, 0.12), nuque: 0.06, bras: (c) => ({ bras: 0.12 + 0.05 * sin(t, 4, c === 'L' ? 0 : 0.4), ecart: 0.27, coude: 0.85 + 0.06 * sin(t, 4, 0.1), dedans: 0.5 }) };
    }, 8),
    relax: boucle(relax(8), 8),
    hanches: boucle((t) => ({ ...relax(8)(t), buste: 0.02 + 0.014 * sin(t, 4), bras: () => ({ main: [0.165, 0.1, 0.045], coude: [1, 0.05, -0.75], vrille: -0.9, poignet: 0.5, casse: 0.5 }) }), 8),
    // À bout de souffle, mains sur les genoux.
    genoux: boucle((t) => {
      const r = sin(t, 2);
      return { x: 0, y: 0.80 - 0.004 * r, z: -0.16, tangage: 0.55, buste: 0.86 + 0.03 * r, nuque: 0.52 + 0.04 * r, bras: () => ({ main: [0.02, 0.075, 0.035], sur: 'genou', coude: [0.9, 0.1, -0.5], poignet: -0.2 }) };
    }, 4),
    // Occasion manquée : les deux mains sur la tête.
    tete: boucle((t) => ({ ...relax(8)(t), buste: -0.05, nuque: 0.12, bras: () => ({ main: [0.075, 0.15, 0.0], sur: 'tete', coude: [1, 0.15, 0.25], hausse: 0.2, poignet: 0.7 }) }), 8),
    // Il proteste : bras ouverts, paumes vers le ciel.
    proteste: boucle((t) => { const r = sin(t, 1); return { ...relax(8)(t), epaules: 0, buste: 0.1, nuque: 0.02, bras: () => ({ main: [0.44, 0.27 + 0.035 * r, 0.33], coude: [0.4, -1, -0.5], hausse: 0.12, vrille: 1.5, poignet: 0.25 }) }; }, 1, 20),
    // Il encourage : il applaudit devant la poitrine.
    applaudit: boucle((t) => { const x = 0.05 + 0.13 * Math.abs(Math.sin(Math.PI * t * 3)); return { ...relax(8)(0), buste: 0.06, bras: (c) => ({ main: [x, 0.36 + (c === 'L' ? 0.025 : 0), 0.3], coude: [0.45, -1, -0.45], vrille: 0.2 }) }; }, 1, 24),
  };
}
