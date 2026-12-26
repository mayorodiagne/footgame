// La fiche d'une équipe (assets/equipes/<code>/equipe.js) est-elle complète ? Le jeu ne propose que celles qui le sont,
// et tools/equipes.mjs ne met que celles-là dans la liste.
const KIT = ['shirt', 'shorts', 'socks', 'trim', 'trim2', 'trim3'], MOTS = ['e', 'de_e', 'a_e', 'les', 'des', 'aux', 'adj', 'surnom'];
const COULEUR = /^#[0-9a-f]{6}$/i;
const nombres = (L, n = L.length) => L.length === n && n > 0 && L.every(Number.isFinite);
const textes = (o, cles) => cles.every((c) => typeof o[c] === 'string' && o[c]);

const REGLES = [
  ['nom, et sigle de trois lettres', (e) => textes(e, ['nom', 'court']) && e.court.length === 3],
  ['style : huit décalages de somme nulle', (e) => nombres(e.style, 8) && e.style.reduce((a, b) => a + b, 0) === 0],
  ['onze joueurs complets', (e) => e.onze.length === 11 && e.onze.every((p) => typeof p[0] === 'string' && textes(p, [1]) && nombres(p.slice(2), 5) && p[6] > 1.5 && p[6] < 2.1)],
  ['onze numéros différents', (e) => new Set(e.onze.map((p) => p[2])).size === 11],
  ['trois vedettes, par leur numéro', (e) => nombres(e.vedettes, 3) && new Set(e.vedettes).size === 3 && e.vedettes.every((n) => e.onze.some((p) => p[2] === n))],
  ['dons : par numéro, huit décalages de somme nulle', (e) => Object.entries(e.dons ?? {}).every(([n, d]) => e.onze.some((p) => p[2] === +n) && nombres(d, 8) && d.reduce((a, b) => a + b, 0) === 0)],
  ['tenues', (e) => [e.kit, e.gkKit, ...(e.exterieur ? [e.exterieur.kit] : [])].every((k) => nombres(KIT.map((c) => k[c])) && COULEUR.test(k.number) && (k.rayures === undefined || Number.isFinite(k.rayures)))],
  ['couleurs', (e) => COULEUR.test(e.couleur) && [e.carte, ...(e.exterieur ? [e.exterieur.carte] : [])].every((c) => COULEUR.test(c.fond) && (c.bord === '' || COULEUR.test(c.bord)))],
  ['drapeau', (e) => e.drapeau.bandes.length === 3 && e.drapeau.bandes.every((c) => COULEUR.test(c))],
  ['mots des commentateurs', (e) => textes(e.mots, MOTS)],
  ['tribunes', ({ tribunes: t }) => textes(t, ['tifo']) && nombres(t.hauts) && nombres(t.peaux) && nombres(t.echarpe, 3) && nombres(t.banc.peaux) && nombres([t.banc.haut])],
  ['chants', (e) => nombres(Object.values(e.chants))],
];

/** Ce qui manque ou cloche dans une fiche ; liste vide si l'équipe peut jouer. */
export function manques(e, code) {
  if (!e || typeof e !== 'object') return ['fiche illisible'];
  const mal = e.code === code ? [] : [`code « ${e.code} » dans le dossier « ${code} »`];
  for (const [quoi, juste] of REGLES) { let ok = false; try { ok = juste(e); } catch { /* une rubrique entière manque */ } if (!ok) mal.push(quoi); }
  return mal;
}
