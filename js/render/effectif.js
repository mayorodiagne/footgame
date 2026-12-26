// Ce que les 23 personnages détaillés ont en commun : maillages, textures, tenues.
// Une seule texture de corps par tenue ; le teint, les chaussures, le nom et le numéro de chacun
// sont posés par la carte graphique, ce qui évite une grande image par joueur.
import * as THREE from '../../vendor/three.module.js';
import { buildSquad } from '../sim/teams.js';
import { dansLeTemps, dossierEquipe } from '../equipes.js';
import { tenueArbitre } from '../tenues.js';

const RACINE = new URL('../../', import.meta.url), COMMUN = 'assets/perso/';

// Carrure selon le poste, jamais selon la personne : les visages et les corps sont fictifs.
const CARRURE = { GK: 'costaud', RB: 'fin', CB: 'costaud', LB: 'normal', DM: 'normal', CM: 'fin', RW: 'fin', ST: 'normal', LW: 'fin' };
const CHAUSSURES = [0x141414, 0xe8e8e8, 0xd8ff2a, 0xff3d6e, 0x2f7bff, 0xff7a1a];
// Les images des tenues d'une équipe pour ce match : domicile ou extérieur, et le gardien.
const tenues = (e) => [`${e.code}/${e.corps ?? 'corps'}`, `${e.code}/corps_gk`];
const CASES = 5, COTE = 256;          // planche des noms et numéros : 5 × 5 cases

// Un corps, des gestes et une bibliothèque de visages et de cheveux pour tout le monde ; chaque équipe
// apporte ses onze têtes et ses tenues. Une image d'équipe se nomme « sen/tete03 », une image commune « corps_n ».
const lire = async (f, type) => {
  const r = await fetch(new URL(f, RACINE));
  if (!r.ok) throw new Error(`${f} : ${r.status}`);
  return r[type]();
};
// Les maillages (3,7 Mo) viennent l'un après l'autre, sur une seule connexion : les autres servent au public et aux sons.
let file = Promise.resolve();
const aLaSuite = (f) => { const p = file.then(f); file = dansLeTemps(p, 60000).catch(() => {}); return p; };      // un fichier muet ne retient pas les suivants
// Ce qui est déjà demandé ou reçu ; un échec s'oublie, pour être redemandé à la prochaine affiche.
const recus = new Map();
const une = (cle, demander) => {
  if (!recus.has(cle)) { const p = demander(); recus.set(cle, p); p.catch(() => { if (recus.get(cle) === p) recus.delete(cle); }); }
  return recus.get(cle);
};
// Chaque maillage garde le fichier où il se trouve.
const situer = (maillages, b) => { for (const m of maillages) if (m) m.bin = b; };

const chargerCommun = () => une('commun', async () => {
  const [modele, bin, gestes, gbin] = await Promise.all([lire(`${COMMUN}perso.json`, 'json'), aLaSuite(() => lire(`${COMMUN}perso.bin`, 'arrayBuffer')), lire(`${COMMUN}gestes.json`, 'json'), lire(`${COMMUN}gestes.bin`, 'arrayBuffer')]);
  situer(Object.values(modele.corps).flat(), bin); situer(modele.arbitre.niveaux.flatMap(Object.values), bin);
  return { modele, gestes, gbin };
});

const chargerTetes = (code) => une(`${code}/`, async () => {
  const f = `${dossierEquipe(code)}perso/tetes`, [{ tetes }, bin] = await Promise.all([lire(`${f}.json`, 'json'), aLaSuite(() => { if (!recus.has(`${code}/`)) throw new Error('une autre affiche a été choisie'); return lire(`${f}.bin`, 'arrayBuffer'); })]);
  for (const t of tetes) { situer(t.niveaux.flatMap(Object.values), bin); t.texture = `${code}/${t.texture}`; }
  return tetes;
});

const chargerImage = (nom) => une(nom, async () => {
  const i = new Image(), [a, b] = nom.split('/');
  i.src = new URL(b ? `${dossierEquipe(a)}perso/${b}.jpg` : `${COMMUN}${nom}.jpg`, RACINE).href;
  await i.decode();
  return i;
});

/** Tout ce qu'il faut pour habiller cette affiche ; ce qui est déjà là n'est pas redemandé. */
export async function chargerEffectif(equipes) {
  const [commun, ...tetes] = await Promise.all([chargerCommun(), ...equipes.map((e) => chargerTetes(e.code))]);
  const noms = new Set([tenueArbitre(equipes).image, 'corps_n', 'masque_champ', 'masque_gardien', ...equipes.flatMap(tenues)]);
  for (const t of [...tetes.flat(), commun.modele.arbitre]) { noms.add(t.texture); noms.add(t.normale); if (t.poils) { noms.add(t.poils); noms.add(`${t.poils}_a`); } }
  const images = {};
  await Promise.all([...noms].map(async (nom) => { images[nom] = await chargerImage(nom); }));
  return { equipes, commun, tetes, images };
}

/** Oublie les fichiers des équipes qui ne jouent pas : la mémoire ne grandit pas d'une affiche à l'autre. */
export function oublierSauf(codes) {
  for (const cle of [...recus.keys()]) { const [code, reste] = cle.split('/'); if (reste !== undefined && !codes.includes(code)) recus.delete(cle); }
}

export class Effectif {
  constructor({ commun }) {
    Object.assign(this, commun);
    this.textures = {};
    this.geometries = new Map();
    this.images = {};
    this.planche = { value: null };
    // La peau des corps est peinte dans une teinte de référence : on la remplace par celle de la tête.
    this.refPeau = new THREE.Color().setRGB(...this.modele.refPeau, THREE.SRGBColorSpace);
  }

  /** Les onze d'une nouvelle affiche ; l'arbitre et ce qui est commun ne changent pas. */
  equiper({ equipes, tetes, images }) {
    this.equipes = equipes; this.images = images;
    this.modele.tetes = [...tetes.flat(), this.modele.arbitre];
    this.fiches = this.composer();
    this.planche.value?.dispose();
    this.planche.value = this.plancheDesNoms();
  }

  /** Rend à la carte graphique ce qui appartient à une équipe partie, et les tenues qu'on ne porte plus. */
  liberer(equipes) {
    const codes = equipes.map((e) => e.code), portees = [tenueArbitre(equipes).image, ...equipes.flatMap(tenues)];
    const inutile = (nom) => (nom.includes('/') && !codes.includes(nom.split('/')[0])) || (/(^|\/)corps(_ext|_gk|_arb.*)?$/.test(nom) && !portees.includes(nom));
    for (const nom of Object.keys(this.textures)) if (inutile(nom)) { this.textures[nom].dispose(); delete this.textures[nom]; delete this.images[nom]; }
    const gardees = new Set([...Object.values(this.modele.corps).flat(), ...this.modele.tetes.filter((t) => t === this.modele.arbitre || codes.includes(t.texture.split('/')[0])).flatMap((t) => t.niveaux.flatMap(Object.values))]);
    for (const [m, geo] of this.geometries) if (!gardees.has(m)) { geo.dispose(); this.geometries.delete(m); }
  }

  composer() {
    const fiches = [];
    for (let i = 0; i < 23; i++) {
      const arbitre = i === 22, equipe = this.equipes[i < 11 ? 0 : 1], gardien = !arbitre && i % 11 === 0;
      const joueur = arbitre ? null : buildSquad(equipe)[i % 11];
      fiches.push({
        i, arbitre, gardien,
        tete: this.modele.tetes[i],
        carrure: arbitre ? 'normal' : CARRURE[joueur.role],
        tenue: arbitre ? tenueArbitre(this.equipes).image : tenues(equipe)[+gardien],
        masque: gardien ? 'masque_gardien' : 'masque_champ',
        chaussures: arbitre ? 0x141414 : CHAUSSURES[(i * 7) % CHAUSSURES.length],
        nom: arbitre ? '' : joueur.short, numero: arbitre ? '' : String(joueur.number),
        encre: arbitre ? '#000000' : (gardien ? equipe.gkKit : equipe.kit).number,
        taille: arbitre ? 1.82 : joueur.look.height,
      });
    }
    return fiches;
  }

  texture(nom, couleur) {
    if (!this.textures[nom]) {
      const t = new THREE.Texture(this.images[nom]);
      if (couleur) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      t.needsUpdate = true;
      this.textures[nom] = t;
    }
    return this.textures[nom];
  }

  // Noms et numéros en blanc sur noir ; l'encre est choisie au moment du dessin.
  plancheDesNoms() {
    const c = document.createElement('canvas');
    c.width = c.height = CASES * COTE;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const f of this.fiches) {
      const x = (f.i % CASES + 0.5) * COTE, y = Math.floor(f.i / CASES) * COTE;
      g.font = '800 46px "Arial Narrow", Arial, sans-serif';
      g.fillText(f.nom.toUpperCase(), x, y + 34, COTE - 30);
      g.font = '800 178px "Arial Narrow", Arial, sans-serif';
      g.fillText(f.numero, x, y + 158, COTE - 70);
    }
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }

  geometrie(m) {
    if (!this.geometries.has(m)) {
      const geo = new THREE.BufferGeometry();
      const vue = (Type, [debut, n]) => new Type(m.bin, debut, n);
      geo.setAttribute('position', new THREE.BufferAttribute(vue(Float32Array, m.position), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(vue(Int8Array, m.normal), 3, true));
      geo.setAttribute('uv', new THREE.BufferAttribute(vue(Float32Array, m.uv), 2));
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(vue(Uint8Array, m.os), 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(vue(Uint16Array, m.poids), 4, true));
      geo.setIndex(new THREE.BufferAttribute(vue(Uint16Array, m.index), 1));
      this.geometries.set(m, geo);
    }
    return this.geometries.get(m);
  }

  // `lueur` : part de sa propre couleur rendue à la peau, pour qu'elle ne se noie pas dans l'ombre.
  materiaux(f) {
    const lueur = { value: 0 };
    const corps = new THREE.MeshLambertMaterial({ map: this.texture(f.tenue, true), normalMap: this.texture('corps_n') });
    const u = {
      masque: { value: this.texture(f.masque) }, planche: this.planche, lueur,
      teint: { value: new THREE.Color().setRGB(...f.tete.teint, THREE.SRGBColorSpace) }, refPeau: { value: this.refPeau },
      chaussures: { value: new THREE.Color(f.chaussures) }, encre: { value: new THREE.Color(f.encre) },
      place: { value: new THREE.Vector2(f.i % CASES, CASES - 1 - Math.floor(f.i / CASES)) },
    };
    corps.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 vTissu; varying float vCol;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTissu = vec4(position, normal.z);\nvCol = position.y > 1.3 && length(position.xz) < 0.17 ? clamp(-normal.y, 0.0, 1.0) : 0.0;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vTissu;
        varying float vCol;
        uniform sampler2D masque, planche;
        uniform vec3 teint, refPeau, chaussures, encre;
        uniform vec2 place;
        uniform float lueur;
        // Texte lu dans la case du joueur ; rien hors de la zone.
        float ecrit(vec2 p) {
          float t = texture2D(planche, (place + clamp(p, 0.01, 0.99)) / ${CASES}.0).r;
          return t * step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
        }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 zone = texture2D(masque, vMapUv);
        diffuseColor.rgb *= mix(vec3(1.0), teint / refPeau, zone.r);
        diffuseColor.rgb *= mix(vec3(1.0), chaussures * 3.2, zone.g);
        diffuseColor.rgb *= 1.0 - 0.85 * smoothstep(0.05, 0.6, vCol);              // l'intérieur du col est dans l'ombre
        float dos = ecrit(vec2(0.5 - vTissu.x / 0.32, (vTissu.y - 1.07) / 0.33)) * step(vTissu.w, -0.1);
        // Le numéro seul (bas de la case), repris en petit sur la poitrine et le short.
        vec2 q1 = vec2(0.5 + (vTissu.x + 0.062) / 0.15, 0.38 + (vTissu.y - 1.23) / 0.15);
        vec2 q2 = vec2(0.5 + (vTissu.x + 0.108) / 0.12, 0.38 + (vTissu.y - 0.745) / 0.12);
        float devant = (ecrit(q1) * step(q1.y, 0.76) + ecrit(q2) * step(q2.y, 0.76)) * step(0.1, vTissu.w);
        diffuseColor.rgb = mix(diffuseColor.rgb, encre, clamp(dos + devant, 0.0, 1.0));`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * lueur * mix(0.3, 1.0, zone.r);');
    };
    corps.customProgramCacheKey = () => 'joueur-corps';
    const briller = (m, cle) => {
      m.onBeforeCompile = (s) => {
        s.uniforms.lueur = lueur;
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float lueur;')
          .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * lueur;')
          // La peau brille un peu, pas les cheveux.
          .replace('#include <specularmap_fragment>', 'float specularStrength = smoothstep(0.012, 0.045, dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)));');
      };
      m.customProgramCacheKey = () => cle;
      return m;
    };
    // Un léger reflet sur le visage : c'est lui qui donne son volume à une peau foncée.
    const tete = briller(new THREE.MeshPhongMaterial({ map: this.texture(f.tete.texture, true), normalMap: this.texture(f.tete.normale), specular: 0x2c2a28, shininess: 14 }), 'joueur-tete');
    const cheveux = f.tete.poils ? briller(new THREE.MeshLambertMaterial({
      map: this.texture(f.tete.poils, true), alphaMap: this.texture(`${f.tete.poils}_a`), alphaTest: 0.4, side: THREE.DoubleSide,
    }), 'joueur-poils') : null;
    return { corps, tete, cheveux, lueur };
  }

  // Mémoire graphique des textures des personnages (octets, niveaux réduits compris).
  poidsTextures() {
    let total = this.planche.value.image.width * this.planche.value.image.height;
    for (const nom in this.textures) total += this.images[nom].width * this.images[nom].height;
    return Math.round(total * 4 * 4 / 3);
  }
}
