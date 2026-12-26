// Le choix des équipes, après le mode et avant les réglages. Deux grandes cartes : gauche et droite changent d'équipe,
// A, Entrée ou OK continue. Face à face, chacun choisit avec sa commande et valide pour lui.
import { affiche, camps, dernierChoix, equipes } from '../equipes.js';
import { ecart } from '../tenues.js';
import { saveSettings } from './storage.js';
import { ORDRES } from './menus.js';
import { deviceLabel, mainMenu, setupMenu } from './screens.js';

// Face à face, on n'attend pas sans fin : l'autre joueur n'a rien touché, ou n'a plus rien touché depuis longtemps (ms).
const ABSENT = 6000, PARTI = 10000;
const hexa = (n) => `#${n.toString(16).padStart(6, '0')}`;

// Un blason inventé, aux couleurs du drapeau.
function blason({ drapeau: { bandes, etoile } }) {
  const points = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 5.4 : 13; return `${(32 + Math.cos(a) * r).toFixed(1)},${(35 + Math.sin(a) * r).toFixed(1)}`; }).join(' ');
  return `<svg class="blason" viewBox="0 0 64 76" aria-hidden="true"><clipPath id="ecu"><path d="M4 7Q32 0 60 7V40Q58 62 32 73Q6 62 4 40Z"/></clipPath>
    <g clip-path="url(#ecu)">${bandes.map((c, i) => `<rect x="${i * 21.34}" width="21.5" height="76" fill="${c}"/>`).join('')}</g>${etoile ? `<polygon points="${points}" fill="${etoile}"/>` : ''}
    <path d="M4 7Q32 0 60 7V40Q58 62 32 73Q6 62 4 40Z" fill="none" stroke="#fff" stroke-width="3"/></svg>`;
}

function maillot({ kit, vedettes }) {
  const raies = kit.rayures === undefined ? '' : `<path d="M20 10.4V67H25V7.6ZM32.5 12.8V67H39.5V12.8ZM47 7.6V67H52V8.6Z" fill="${hexa(kit.rayures)}" stroke="none"/>`;
  return `<svg class="maillot" viewBox="0 0 72 72" aria-hidden="true"><g stroke="${ecart(kit.shirt, 0) < 20 ? 'rgba(255,255,255,.75)' : 'rgba(0,0,0,.45)'}" stroke-width="1.2" stroke-linejoin="round">
    <path d="M24 7L10 12L2 29L13 35L18 28V67H54V28L59 35L70 29L62 12L48 7Q36 17 24 7Z" fill="${hexa(kit.shirt)}"/>${raies}
    <path d="M2 29L13 35L15.5 31L4.5 25ZM70 29L59 35L56.5 31L67.5 25Z" fill="${hexa(kit.trim)}"/><path d="M24 7Q36 17 48 7L45 6Q36 13 27 6Z" fill="${hexa(kit.trim2)}"/></g>
    <text x="36" y="50" text-anchor="middle" font-size="25" font-weight="800" fill="${kit.number}">${vedettes[0]}</text></svg>`;
}

const vedette = (e, n) => { const p = e.onze.find((q) => q[2] === n); return `<span><i>${n}</i> ${p[1]}</span>`; };

export function equipesMenu(app, mode) {
  const S = app.settings.setup, L = equipes(), M = app.menus, duel = mode === 'duel' || (mode === 'shootout' && S.players === 2);
  const choix = app.choix ??= dernierChoix(S), pret = [false, false], vu = [0, 0], ouvert = performance.now();
  let sources = duel ? app.pendingSources(false) : [], places = [...sources];
  // Seul : l'adversaire réglé, même quand l'enfant passe par son équipe, et même s'il fait un tour au menu.
  let voulu = !duel && choix.includes(app.voulu) ? app.voulu : choix[1];
  if (duel) app.rebuildControls ||= () => {};          // chacun garde sa commande jusqu'au coup d'envoi
  const noms = duel ? ['Joueur 1', 'Joueur 2'] : ['Votre équipe', 'Adversaire'];

  const redessiner = () => M.rows.forEach((r) => r.item.type === 'carte' && M.render(r));
  // Le maillot que l'équipe portera vraiment contre celle d'en face.
  const tenue = (code) => affiche(camps(choix).codes).find((e) => e.code === code);
  const carte = (i, el) => {
    const e = L.find((x) => x.code === choix[i]), qui = duel ? deviceLabel(sources[i], app) : mode === 'coop' && !i ? 'À deux' : i ? 'L\'ordinateur' : '';
    el.style.setProperty('--c', e.couleur);
    return `<span class="qui">${noms[i]}${qui ? `<small>${qui}</small>` : ''}</span><b data-dir="-1" title="Équipe précédente">◀</b>${blason(e)}
      <span class="quoi"><strong class="value">${e.nom}</strong><span class="vedettes">${e.vedettes.map((n) => vedette(e, n)).join('')}</span></span>${maillot(tenue(e.code))}<b data-dir="1" title="Équipe suivante">▶</b>${pret[i] ? '<em class="pret">Prêt !</em>' : ''}`;
  };
  const changer = (i, dir) => {
    const o = 1 - i, k = L.findIndex((e) => e.code === choix[i]), voisine = (n) => L[(k + n + 2 * L.length) % L.length].code;
    vu[i] = performance.now();
    if (pret[i]) return;
    let c = voisine(dir);
    if (!duel && !i) {
      // Seul, sur sa carte : il peut prendre l'équipe d'en face, qui reçoit la sienne. S'il ne fait que passer, l'adversaire réglé revient au cran suivant.
      choix[1] = c === voulu ? choix[0] : voulu;
    } else if (c === choix[o]) {
      // L'équipe de l'autre : on passe à la suivante, son choix ne bouge pas. Avec deux équipes seulement, on échange.
      if (L.length > 2) c = voisine(2 * dir);
      else if (pret[o]) { app.avis(`${L.find((e) => e.code === c).nom} : déjà prise par le joueur ${o + 1}`); return; } else choix[o] = choix[i];
    }
    choix[i] = c;
    if (i) voulu = c;
    redessiner();
  };
  const continuer = () => {
    const { codes, team } = camps(choix);
    // Rien changé : le dernier choix reste écrit tel quel, même si l'une de ses équipes manque aujourd'hui.
    if (String(choix) !== String(dernierChoix(S))) S.equipes = [...choix];
    S.team = team; app.voulu = null;
    saveSettings(app.settings);
    app.afficher(codes);
    setupMenu(app, mode);
  };
  const retour = () => { app.voulu = duel ? null : voulu; mainMenu(app, mode); };
  // Seul, on continue. Face à face, quand l'autre est prêt aussi, ou manifestement pas là.
  const valider = (i) => {
    const o = 1 - i, t = performance.now();
    if (!duel || pret[o] || (pret[i] && t - (vu[o] || ouvert) > (vu[o] ? PARTI : ABSENT))) { continuer(); return; }
    if (!pret[i]) app.avis(`Joueur ${i + 1} : prêt. Au joueur ${o + 1} de choisir.`);
    vu[i] = t; pret[i] = true;
    redessiner();
  };
  // Une commande qui appartient à un joueur n'agit que sur sa carte. Les autres (flèches, télécommande, souris) suivent le cadre.
  const joueurDe = (e) => {
    if (e.type === 'nav') return sources.indexOf(`pad${e.index}`);
    const i = /^Key[WASDF]$/.test(e.code) ? sources.indexOf('kb1') : -1;
    if (i >= 0 && M.index === i) M.focus(1 - i);          // deux enfants sur un clavier : les flèches sont à l'autre joueur
    return i;
  };
  const capte = (e) => {
    const ordre = e.type === 'nav' ? e.dir : e.type === 'touche' ? ORDRES[e.code] : '';
    if (!ordre) return false;
    if (e.repete) return true;                            // une touche tenue ne fait qu'un pas
    const i = duel ? joueurDe(e) : -1;
    if (i < 0) return duel && e.type === 'nav';           // une troisième manette ne choisit pour personne
    if (ordre === 'left' || ordre === 'right') { changer(i, ordre === 'left' ? -1 : 1); app.audio.uiMove(); }
    else if (ordre === 'back') { if (pret[i]) { pret[i] = false; redessiner(); } else retour(); }
    else if (ordre === 'ok') { app.audio.uiSelect(); valider(i); }
    return true;
  };
  // Une manette arrive ou s'éteint : son joueur change de commande, l'autre ne perd rien.
  const padChange = (branchee) => {
    if (!duel) return;
    sources = app.pendingSources(false);
    const i = [0, 1].find((k) => sources[k] !== places[k]);
    if (i === undefined) return;
    places = [...sources]; pret[i] = false;
    app.avis(`Manette ${branchee ? 'branchée' : 'débranchée'}. Joueur ${i + 1} : ${deviceLabel(sources[i], app)}`, 5);
    redessiner();
  };

  const fleches = sources.indexOf('kb2');
  M.show({
    title: 'Choisissez les équipes', className: 'equipes', garde: true, focus: noms[!duel ? 0 : fleches < 0 ? 1 : fleches],      // face à face, le cadre attend celui qui a les flèches
    items: [
      ...[0, 1].map((i) => ({ id: noms[i], type: 'carte', rendre: (el) => carte(i, el), onChange: (dir) => changer(i, dir), onSelect: () => valider(i) })),
      { label: 'Continuer', primary: true, onSelect: continuer },
      { label: 'Retour', onSelect: retour },
    ],
    footer: duel ? 'Gauche et droite : changer d\'équipe · Chacun valide la sienne avec sa touche de passe, Entrée ou OK' : 'Gauche et droite : changer d\'équipe · Haut et bas : l\'autre équipe · Entrée, A ou OK : continuer',
    onBack: () => { if (pret.includes(true)) { pret.fill(false); redessiner(); } else retour(); },
    capte, padChange,
  });
}
