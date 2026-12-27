// La foulée d'un joueur, du footing (4 m/s) au sprint (9 m/s) : angles de chaque articulation à un instant du cycle.
//
// À 4 m/s on trottine, buste presque droit, genoux bas. À 9 m/s le genou monte à hauteur de hanche, le talon vient à la
// fesse, le buste se penche, les bras battent deux fois plus large et le pied ne touche l'herbe qu'un dixième de seconde.
// Les valeurs suivent les mesures publiées de la course à pied ; rien n'est repris d'un jeu ni d'un joueur.
// Le pied gauche se pose à 0, le droit à 0,5. Angles en radians ; avant et haut sont positifs.
const RAD = Math.PI / 180, TAU = Math.PI * 2;
const mix = (a, b, w) => a + (b - a) * w;

// Allures de référence : vitesse (m/s), durée du cycle (s), part du cycle où un pied est posé.
export const ALLURES = [[4, 0.69, 0.285], [5.5, 0.63, 0.235], [7, 0.575, 0.205], [8.8, 0.51, 0.185]];

// Jambe en l'air : avancement du vol, footing, sprint (degrés).
const CUISSE = [[0, -18, -24], [0.09, -21, -30], [0.3, 4, 16], [0.5, 29, 54], [0.68, 43, 73], [0.85, 41, 57], [1, 31, 35]];
const GENOU = [[0, 18, 22], [0.15, 46, 70], [0.34, 86, 126], [0.5, 88, 126], [0.66, 66, 98], [0.82, 32, 50], [0.93, 15, 20], [1, 14, 18]];
const CHEVILLE = [[0, 34, 36], [0.12, 30, 32], [0.35, 16, 14], [0.6, 0, -4], [0.85, -5, -7], [1, -3, -2]];
// Pied posé : inclinaison de la semelle (talon levé), du contact à la poussée.
const SEMELLE = [[0, -5, -1], [0.14, 0, 4], [0.45, 3, 10], [0.65, 17, 25], [0.85, 44, 48], [1, 68, 70]];

// Courbe lisse par des points donnés, tangentes de Catmull-Rom.
function courbe(points, x, k) {
  let i = 0;
  while (i < points.length - 2 && x > points[i + 1][0]) i++;
  const p = (j) => { const q = points[Math.min(points.length - 1, Math.max(0, j))]; return [q[0], mix(q[1], q[2], k)]; };
  const [x0, y0] = p(i - 1), [x1, y1] = p(i), [x2, y2] = p(i + 1), [x3, y3] = p(i + 2), h = x2 - x1, t = (x - x1) / h;
  const m1 = (y2 - y0) / (x2 - x0 || 1) * h, m2 = (y3 - y1) / (x3 - x1 || 1) * h, t2 = t * t, t3 = t2 * t;
  return ((2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * y2 + (t3 - t2) * m2) * RAD;
}

// Force de l'allure : 0 en footing, 1 en sprint.
export const force = (v) => Math.min(1, Math.max(0, (v - 4) / 4.8));

// Une jambe à l'instant `f` de son propre cycle (0 : le pied se pose). `pose` : part du cycle au sol.
export function jambe(f, pose, k) {
  if (f < pose) return { sol: f / pose, semelle: courbe(SEMELLE, f / pose, k) };
  const w = (f - pose) / (1 - pose);
  return { vol: w, cuisse: courbe(CUISSE, w, k), genou: courbe(GENOU, w, k), cheville: courbe(CHEVILLE, w, k) };
}

// Le reste du corps. `f` : cycle du pied gauche.
export function corps(f, pose, k, out = {}) {
  const bras = mix(0.835, 0.745, k);                              // instant du cycle où la cuisse est le plus en avant
  const a = TAU * f, milieu = TAU * (f - pose / 2);
  out.lacet = -mix(6, 10, k) * RAD * Math.cos(a);                  // la hanche avance avec sa jambe
  out.roulis = mix(4.5, 5, k) * RAD * Math.cos(milieu);             // le bassin tombe du côté de la jambe en l'air
  out.tangage = mix(6, 13, k) * RAD + mix(1.5, 2, k) * RAD * Math.cos(2 * milieu);
  out.epaules = mix(9, 15, k) * RAD * Math.cos(a - 0.25);          // les épaules répondent aux hanches, un peu après
  out.buste = mix(13, 28, k) * RAD + 1.6 * RAD * Math.cos(2 * milieu - 0.6);
  out.balance = -mix(2.2, 1.6, k) * RAD * Math.cos(milieu - 0.3);  // il revient au-dessus du pied posé
  out.y = -mix(0.042, 0.028, k) * Math.cos(2 * milieu);            // au plus bas au milieu de l'appui, au plus haut en l'air
  for (const [c, d] of [['G', 0], ['D', Math.PI]]) {
    // Le bras part à l'opposé de sa jambe ; le coude s'ouvre en arrière et se ferme devant, avec un léger retard.
    const b = a + d - TAU * bras, avant = -Math.cos(b), retard = -Math.cos(b - 0.35);
    out[`bras${c}`] = (mix(-10, -9, k) + mix(28, 56, k) * avant + mix(2, 5, k) * Math.sin(2 * b)) * RAD;
    out[`coude${c}`] = (mix(84, 90, k) + mix(13, 20, k) * retard) * RAD;
    out[`ecart${c}`] = (mix(11, 13, k) - mix(3, 5, k) * avant) * RAD;
    out[`dedans${c}`] = (mix(16, 14, k) + mix(10, 14, k) * Math.max(0, avant)) * RAD;       // l'avant-bras rentre vers le milieu
    out[`main${c}`] = (10 - 12 * retard) * RAD;
  }
  return out;
}

// ---------------------------------------------------------------- Marche
// Trois allures : vitesse (m/s), durée du cycle (s), part du cycle au sol. Toujours un pied par terre, deux au passage d'un pas à l'autre.
// Le talon se pose d'abord, le pied se déroule, le talon se lève ; le genou de derrière se plie à 60° au plus et passe tout près du sol.
export const MARCHES = [[0.9, 1.2, 0.635], [1.4, 0.99, 0.6], [1.9, 0.84, 0.58]];
export const elanMarche = (v) => Math.min(1, Math.max(0, v - 0.9));

const CUISSE_M = [[0, -13, -16], [0.15, -1, -2], [0.35, 17, 20], [0.55, 26, 31], [0.75, 27, 34], [0.9, 23, 31], [1, 20, 27]];
const GENOU_M = [[0, 34, 40], [0.13, 52, 58], [0.29, 60, 65], [0.47, 51, 56], [0.66, 28, 32], [0.83, 9, 10], [0.94, 3, 4], [1, 5, 6]];
const CHEVILLE_M = [[0, 16, 20], [0.15, 6, 8], [0.38, -9, -9], [0.65, -10, -10], [0.85, -4, -4], [1, 0, 0]];
const TALON = 0.13, POUSSE = 0.48;

// Pied posé, `s` de 0 (talon) à 1 (orteils) : inclinaison de la semelle ; négative, elle tourne autour du talon ; positive, autour des orteils.
export function semelleMarche(s, k) {
  if (s < TALON) { const u = 1 - s / TALON; return -mix(15, 21, k) * RAD * u * u * (3 - 2 * u); }
  if (s < POUSSE) return 0;
  return mix(60, 68, k) * RAD * Math.pow((s - POUSSE) / (1 - POUSSE), 1.2);
}
export const jambeMarche = (w, k) => ({ cuisse: courbe(CUISSE_M, w, k), genou: courbe(GENOU_M, w, k), cheville: courbe(CHEVILLE_M, w, k) });

// Le reste du corps : le bassin est au plus haut sur une jambe, les épaules et les bras répondent aux hanches, bras presque tendus.
export function corpsMarche(f, pose, k, out = {}) {
  const a = TAU * f, milieu = TAU * (f - pose / 2);
  out.lacet = -mix(4, 6, k) * RAD * Math.cos(a);
  out.roulis = mix(2, 3, k) * RAD * Math.cos(milieu);
  out.tangage = mix(2.5, 4, k) * RAD;
  out.epaules = mix(6, 10, k) * RAD * Math.cos(a - 0.2);
  out.buste = mix(6, 9, k) * RAD + 0.8 * RAD * Math.cos(2 * milieu);
  out.balance = -1.4 * RAD * Math.cos(milieu - 0.2);
  out.y = mix(0.009, 0.015, k) * Math.cos(2 * milieu + 0.5);
  for (const [c, d] of [['G', 0], ['D', Math.PI]]) {
    const b = a + d - TAU * 0.03, avant = -Math.cos(b), retard = -Math.cos(b - 0.5);
    out[`bras${c}`] = (-4 + mix(14, 21, k) * avant) * RAD;
    out[`coude${c}`] = (mix(22, 28, k) + mix(8, 12, k) * retard) * RAD;
    out[`ecart${c}`] = (3 - 1.5 * avant) * RAD;
    out[`dedans${c}`] = (14 + 8 * Math.max(0, avant)) * RAD;
    out[`main${c}`] = (8 - 8 * retard) * RAD;
  }
  return out;
}

// ---------------------------------------------------------------- Figurines
// Les mêmes foulées pour les figurines des petits écrans : hanche, genou et hauteur du bassin, calculés une fois au
// chargement pour chaque allure, puis lus à chaque image. `cycle(v)` : distance parcourue en un cycle ; `J` : la jambe.
const PAS = 48, VITESSES = [[0.9, 0.635], [1.4, 0.6], [1.9, 0.58], [2.6, 0.36], [4, 0.31], [5.5, 0.26], [7, 0.225], [8.8, 0.2]];

export function foulesFigurine(cycle, J) {
  return VITESSES.map(([v, pose]) => {
    const marche = v < 2, k = marche ? elanMarche(v) : force(v), appui = cycle(v) * pose * (marche ? 0.92 : 0.97), devant = appui * (marche ? 0.37 : 0.39), L = J.cuisse + J.tibia;
    const T = { v, hanche: new Float32Array(PAS), genou: new Float32Array(PAS), y: new Float32Array(PAS) };
    const bosse = marche ? (f) => mix(0.009, 0.015, k) * Math.cos(2 * TAU * (f - pose / 2) + 0.5) : (f) => -mix(0.034, 0.026, k) * Math.cos(2 * TAU * (f - pose / 2));
    const cheville = (s, y) => { const w = marche ? Math.max(0, semelleMarche(s, k)) : courbe(SEMELLE, s, k); return [devant - appui * s + 0.17 * (1 - Math.cos(w)), 0.17 * Math.max(0, Math.sin(w)) + J.semelle - y]; };
    // Bassin aussi haut que la jambe posée le permet.
    let Y = J.haut;
    for (let i = 0; i <= 20; i++) { const s = i / 20, [z, y] = cheville(s, bosse(s * pose)); const m = L * 0.998; if (Math.abs(z) < m) Y = Math.min(Y, y + Math.sqrt(m * m - z * z)); }
    const pli2 = (s) => {
      const [z, y] = cheville(s, Y + bosse(s * pose)), d = Math.min(Math.hypot(z, y), L * 0.9995), dir = Math.atan2(z, -y), { cuisse: a, tibia: b } = J;
      return [dir + Math.acos(Math.min(1, (a * a + d * d - b * b) / (2 * a * d))), Math.PI - Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))))];
    };
    const doux = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); }, fin = pli2(1), debut = pli2(0);
    for (let i = 0; i < PAS; i++) {
      const f = i / PAS;
      if (f < pose) [T.hanche[i], T.genou[i]] = pli2(f / pose);
      else {
        const w = (f - pose) / (1 - pose), u = 1 - doux(w / (marche ? 0.6 : 0.5)), z = marche ? doux((w - 0.45) / 0.55) : doux((w - 0.5) / 0.5), [cuisses, genoux] = marche ? [CUISSE_M, GENOU_M] : [CUISSE, GENOU];
        const lu = (C) => [courbe(C, w, k), courbe(C, 0, k), courbe(C, 1, k)], [h, h0, h1] = lu(cuisses), [g, g0, g1] = lu(genoux);
        T.hanche[i] = h + (fin[0] - h0) * u + (debut[0] - h1) * z; T.genou[i] = Math.max(0.03, g + (fin[1] - g0) * u + (debut[1] - g1) * z);
      }
      T.y[i] = Y + bosse(f);
    }
    return T;
  });
}

/** Lit la foulée d'une figurine : `f` cycle du pied gauche. Écrit hanches, genoux et hauteur dans `s`. */
export function lireFigurine(tables, v, f, s) {
  let j = 0;
  while (j < tables.length - 2 && v > tables[j + 1].v) j++;
  const A = tables[j], B = tables[j + 1], w = Math.min(1, Math.max(0, (v - A.v) / (B.v - A.v)));
  const lu = (nom, g) => { const x = (((g % 1) + 1) % 1) * PAS, i = Math.floor(x) % PAS, n = (i + 1) % PAS, u = x - Math.floor(x); return mix(mix(A[nom][i], A[nom][n], u), mix(B[nom][i], B[nom][n], u), w); };
  s.hipL = lu('hanche', f); s.hipR = lu('hanche', f + 0.5); s.kneeL = -lu('genou', f); s.kneeR = -lu('genou', f + 0.5); s.y = lu('y', f);
}
