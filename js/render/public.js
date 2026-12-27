// Les gens du stade : de vrais personnages (Microsoft Rocketbox), allégés et mis en pose par tools/public.py.
// De près, ils sont en 3D et passent d'une pose à l'autre sur la carte graphique ; de loin, chacun est une
// image prise de ces mêmes personnages au chargement. Les deux suivent le même comportement (COMPORTEMENT).
import * as THREE from '../../vendor/three.module.js';
import { mergeGeometries } from './players.js';

const DOSSIER = new URL('../../assets/public/', import.meta.url);
export const SPECTATEURS = 12;                       // les 4 suivants : stadiers, entraîneur, photographe
export const POSE = { ASSIS: 0, DEBOUT: 4, PHOTO: 12 };
const VUES = [0, 0.61, 1.22];                         // face, 35° et 70° ; le miroir donne l'autre côté
const CASE = [80, 106], PLANCHE = 2048, COLONNES = 25, LARGE = 1.5, HAUT = 2.15;
const BANDE = 256;                                  // hauteur d'une bande de la planche (pixels)
const POSES_IMAGE = 13;                             // les douze premières, puis « tête dans les mains, assis » (13)

let charge = null;
export function chargerPublic() {
  charge ??= (async () => {
    const image = async (nom, espace) => {
      const t = await new THREE.TextureLoader().loadAsync(new URL(nom, DOSSIER).href);
      t.colorSpace = espace; t.anisotropy = 4;
      return t;
    };
    const [index, bin, couleur, masque] = await Promise.all([
      fetch(new URL('public.json', DOSSIER)).then((r) => r.json()), fetch(new URL('public.bin', DOSSIER)).then((r) => r.arrayBuffer()),
      image('public.jpg', THREE.SRGBColorSpace), image('public_masque.png', THREE.NoColorSpace)]);
    const P = index.poses.length;
    const gens = index.gens.map((g) => {
      const n = g.sommets, pos = new Int16Array(bin, g.position, P * n * 3), nor = new Int8Array(bin, g.normale, P * n * 3);
      const d = new Float32Array(n * P * 2 * 4);
      for (let p = 0; p < P; p++) {
        for (let i = 0; i < n; i++) {
          const s = (p * n + i) * 3, a = (p * 2 * n + i) * 4, b = ((p * 2 + 1) * n + i) * 4;
          for (let k = 0; k < 3; k++) { d[a + k] = pos[s + k] * index.echelle; d[b + k] = nor[s + k] / 127; }
        }
      }
      const poses = new THREE.DataTexture(d, n, P * 2, THREE.RGBAFormat, THREE.FloatType);
      poses.needsUpdate = true;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(d.slice(POSE.DEBOUT * 2 * n * 4, (POSE.DEBOUT * 2 + 1) * n * 4), 4));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, g.uv, n * 2), 2));
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, g.index, g.triangles * 3), 1));
      return { poses, geo, triangles: g.triangles, prise: g.prise };
    });
    return { gens, couleur, masque };
  })().catch((e) => { charge = null; throw e; });          // un échec s'oublie : il sera redemandé
  return charge;
}

// iData : hasard propre à chacun, camp, sorte (0 public, 1 virage qui chante, 2 + pose : personne à son poste), angle.
const COMPORTEMENT = `
  attribute vec4 iData;
  attribute vec3 iColor, iSkin;
  uniform float time, ex0, ex1, olaPos, olaAmp;
  uniform vec2 chant, temps;                        // par camp : chante-t-il, et à quel temps de la mesure (sur 8)
  // Deux paires de poses (assis, debout), le passage de l'une à l'autre, et le saut.
  void comportement(out vec4 poses, out vec3 parts, out float saut) {
    float hasard = iData.x, h1 = fract(hasard * 7.31), h2 = fract(hasard * 13.17), h3 = fract(hasard * 29.13), h4 = fract(hasard * 47.7);
    bool premier = iData.y < 0.5;
    float ex = premier ? ex0 : ex1, virage = iData.z > 0.5 && iData.z < 1.5 ? 1.0 : 0.0;
    saut = 0.0;
    float lent = fract(time * (0.05 + h2 * 0.05) + hasard * 13.0);
    poses.xy = vec2(0.0, 1.0);
    parts.x = smoothstep(0.55, 0.62, lent) * (1.0 - smoothstep(0.9, 0.97, lent));
    if (iData.z > 1.5) {
      poses = vec4(iData.z - 2.0); parts = vec3(0.0); return;
    }
    if (ex > 0.24 && h3 > 0.55) { poses.xy = vec2(2.0, 3.0); parts.x = 0.5 + 0.5 * sin(time * (11.0 + h1 * 5.0) + hasard * 60.0); }
    float da = abs(mod(iData.w - olaPos + 3.14159, 6.28318) - 3.14159);
    float vague = max(0.0, 1.0 - da * 3.2) * olaAmp;
    float ardeur = ex + virage * 0.22;
    float leve = max(smoothstep(0.0, 0.14, ardeur * 1.7 - 0.36 - h1 * 0.85), smoothstep(0.15, 0.4, vague));
    float brandit = max(smoothstep(0.0, 0.1, ardeur * 1.8 - 0.75 - h2 * 0.9), step(0.3, vague));
    float chante = (premier ? chant.x : chant.y) * step(h4, virage > 0.5 ? 0.92 : 0.3), mesure = premier ? temps.x : temps.y;
    poses.zw = vec2(4.0, 4.0); parts.y = 0.0;
    if (ex < 0.06) {                                 // on vient d'encaisser : consternation
      leve = step(h1, 0.5);                          // debout ou assis : la tête dans les mains, ou les bras tombés
      poses.xy = vec2(h2 < 0.7 ? 13.0 : 0.0); poses.zw = vec2(h2 < 0.7 ? 9.0 : 4.0); parts.x = 0.0;
    } else if (brandit > 0.5) {
      if (h3 < 0.24) { poses.zw = vec2(10.0, 11.0); parts.y = 0.5 + 0.5 * sin(time * 3.0 + hasard * 40.0); }
      else if (h3 > 0.8) { poses.zw = vec2(5.0, 6.0); parts.y = 0.5 + 0.5 * sin(time * (12.0 + h2 * 4.0) + hasard * 60.0); }
      else { poses.zw = h3 < 0.62 ? vec2(7.0, 8.0) : vec2(6.0, 8.0); parts.y = 0.5 + 0.5 * sin(time * (7.0 + h3 * 4.0) + hasard * 40.0); }
      saut = step(0.5, ex) * step(h4, 0.75) * abs(sin(time * (4.0 + hasard * 1.5) + hasard * 6.28)) * 0.2;
    } else if (chante > 0.5) {                       // bras levés sur les paroles, mains sur les temps de la réponse
      leve = 1.0;
      if (mesure < 3.7) { poses.zw = h3 < 0.35 ? vec2(10.0, 11.0) : vec2(7.0, 8.0); parts.y = 0.5 - 0.5 * cos(mesure * 3.14159); }
      else {
        float d = min(min(abs(mesure - 4.0), abs(mesure - 5.0)), min(min(abs(mesure - 6.0), abs(mesure - 6.5)), abs(mesure - 7.0)));
        poses.zw = vec2(5.0, 6.0); parts.y = 1.0 - smoothstep(0.04, 0.2, d + (h2 - 0.5) * 0.05);
      }
    } else if (h3 > 0.4) { poses.zw = vec2(5.0, 6.0); parts.y = 0.5 + 0.5 * sin(time * (11.0 + h2 * 5.0) + hasard * 60.0); }
    parts.z = leve;
  }`;

const FRAG_COULEUR = `
  uniform sampler2D couleur, masque;
  varying vec2 vUv;
  varying vec3 vTon, vPeau;
  vec4 teinter() {
    vec4 m = texture2D(masque, vUv);
    vec3 c = texture2D(couleur, vUv).rgb;           // vêtement du haut et peau sont stockés en gris clair (0,342 en linéaire)
    return vec4(mix(mix(c, c / 0.342 * vPeau, m.g), c / 0.342 * vTon, m.r), m.b);
  }`;

export class Public {
  constructor(renderer, donnees, uniformes) {
    this.donnees = donnees;
    this.uniformes = Object.assign(uniformes, { chant: { value: new THREE.Vector2() }, temps: { value: new THREE.Vector2() } });
    this.planche = this.photographier(renderer);
    this.matImage = new THREE.ShaderMaterial({
      uniforms: { ...uniformes, planche: { value: this.planche.texture } },
      vertexShader: `${COMPORTEMENT}
        attribute vec4 iPos;                         // siège et taille
        attribute vec3 iFace;                        // vers la pelouse (x, z) et personnage
        varying vec2 vUv; varying vec3 vTon, vPeau; varying float vBas, vChoix;
        void main() {
          vec4 poses; vec3 parts; float saut;
          comportement(poses, parts, saut);
          vec2 paire = parts.z > 0.5 ? poses.zw : poses.xy;
          float pose = (parts.z > 0.5 ? parts.y : parts.x) > 0.5 ? paire.y : paire.x;
          pose = min(pose, 12.0);
          vec2 vers = normalize(cameraPosition.xz - iPos.xz);
          float cosinus = dot(vers, iFace.xy), sinus = iFace.x * vers.y - iFace.y * vers.x;
          float vue = cosinus > 0.955 ? 0.0 : cosinus > 0.62 ? 1.0 : 2.0;
          float n = iFace.z * ${POSES_IMAGE * VUES.length}.0 + pose * ${VUES.length}.0 + vue;
          vec2 coin = vec2(mod(n, ${COLONNES}.0), floor(n / ${COLONNES}.0));
          vec2 dans = 0.02 + 0.96 * uv;                // une marge : les cases voisines ne débordent pas
          vUv = (coin + vec2(sinus > 0.0 ? 1.0 - dans.x : dans.x, dans.y)) * vec2(${(CASE[0] / PLANCHE).toFixed(6)}, ${(CASE[1] / PLANCHE).toFixed(6)});
          vTon = iColor; vPeau = iSkin; vBas = uv.y; vChoix = fract(iData.x * 61.7);
          vec3 p = iPos.xyz + vec3(vers.y, 0.0, -vers.x) * (dans.x - 0.5) * ${LARGE.toFixed(2)} * iPos.w;
          p.y += dans.y * ${HAUT.toFixed(2)} * iPos.w + saut;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D planche; uniform float ambient, sun;
        varying vec2 vUv; varying vec3 vTon, vPeau; varying float vBas, vChoix;
        void main() {
          vec4 t = texture2D(planche, vUv);
          float brut = t.a;
          t.a = (t.a - 0.5) / max(fwidth(t.a), 0.0001) + 0.5;
          if (t.a < 0.1) discard;
          t.rgb /= max(brut, 0.05);                    // les bords ne se mêlent pas au vide
          // Le reste : cheveux et chaussures tels quels, pantalons bleus, noirs ou beiges.
          vec3 reste = vBas < 0.42 ? (vChoix < 0.5 ? vec3(0.5, 0.68, 1.1) : vChoix < 0.8 ? vec3(0.32, 0.33, 0.38) : vec3(1.05, 0.85, 0.62)) : vec3(0.9, 0.85, 0.82);
          vec3 c = t.r * t.r * 2.0 * (reste * max(0.0, 1.0 - t.g - t.b) + vPeau * t.b + vTon * t.g);
          gl_FragColor = vec4(c * (ambient + sun * 0.62) * mix(0.5, 1.0, smoothstep(0.0, 0.42, vBas)), min(t.a, 1.0));
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide, alphaToCoverage: true,
    });
    this.quad = new THREE.PlaneGeometry(1, 1);
    this.mats = donnees.gens.map((g) => new THREE.ShaderMaterial({
      uniforms: { ...uniformes, poses: { value: g.poses }, couleur: { value: donnees.couleur }, masque: { value: donnees.masque } },
      vertexShader: `${COMPORTEMENT}
        uniform sampler2D poses;
        uniform float ambient, sun;
        varying vec2 vUv; varying vec3 vTon, vPeau; varying float vJour, vBas, vChoix;
        vec3 lire(float p, int l) { return texelFetch(poses, ivec2(gl_VertexID, int(p) * 2 + l), 0).xyz; }
        void main() {
          vec4 q; vec3 parts; float saut;
          comportement(q, parts, saut);
          vec3 p = mix(mix(lire(q.x, 0), lire(q.y, 0), parts.x), mix(lire(q.z, 0), lire(q.w, 0), parts.y), parts.z);
          vec3 n = mix(mix(lire(q.x, 1), lire(q.y, 1), parts.x), mix(lire(q.z, 1), lire(q.w, 1), parts.y), parts.z);
          float souffle = sin(time * 1.6 + iData.x * 40.0);
          p.x += souffle * 0.012 * p.y; p.y += saut;
          n = normalize(mat3(instanceMatrix) * n);
          vJour = (ambient + sun * max(0.0, dot(n, normalize(vec3(0.25, 0.85, 0.35)))) + 0.12 * sun * n.y) * mix(0.55, 1.0, smoothstep(0.0, 0.9, p.y));
          vUv = uv; vTon = iColor; vPeau = iSkin; vBas = position.y; vChoix = iData.z > 1.5 ? 0.0 : fract(iData.x * 61.7);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `${FRAG_COULEUR}
        varying float vJour, vBas, vChoix;
        void main() {
          vec4 c = teinter();
          if (c.a < 0.45) discard;
          // Le même pantalon existe en plusieurs teintes : tel quel, sombre, sable ou bleu.
          vec3 toile = vChoix < 0.4 ? vec3(1.0) : vChoix < 0.62 ? vec3(0.42, 0.44, 0.5) : vChoix < 0.82 ? vec3(1.35, 1.12, 0.8) : vec3(0.62, 0.78, 1.25);
          vec4 zone = texture2D(masque, vUv);
          c.rgb *= mix(vec3(1.0), toile, (1.0 - smoothstep(0.9, 1.0, vBas)) * smoothstep(0.1, 0.16, vBas) * (1.0 - max(zone.r, zone.g)));
          gl_FragColor = vec4(c.rgb * vJour, 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
    }));
  }

  // La carte graphique a oublié la planche : on la refait, sur la même matière.
  repeindre(renderer) { this.planche = this.photographier(renderer); this.matImage.uniforms.planche.value = this.planche.texture; }

  // Chaque spectateur dans chaque pose, sous trois angles, dans une seule image. Le lissage des bords demande huit fois
  // la place de l'image : on la peint par bandes, chacune recopiée sur la planche, et rien de ce qui a servi n'est gardé.
  photographier(renderer) {
    const options = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, colorSpace: THREE.NoColorSpace };
    const cible = new THREE.WebGLRenderTarget(PLANCHE, PLANCHE, { ...options, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const bande = new THREE.WebGLRenderTarget(PLANCHE, BANDE, { ...options, samples: 4, generateMipmaps: false });
    cible.texture.anisotropy = 2;
    const scene = new THREE.Scene(), jetable = [], depart = { value: 0 };      // première ligne de la bande
    for (let g = 0; g < SPECTATEURS; g++) {
      const { geo, poses } = this.donnees.gens[g], ig = new THREE.InstancedBufferGeometry();
      ig.index = geo.index; ig.setAttribute('position', geo.attributes.position); ig.setAttribute('uv', geo.attributes.uv);
      const cases = [];
      for (let p = 0; p < POSES_IMAGE; p++) for (let v = 0; v < VUES.length; v++) { const n = (g * POSES_IMAGE + p) * VUES.length + v; cases.push(p === 12 ? 13 : p, VUES[v], n % COLONNES, Math.floor(n / COLONNES)); }
      ig.setAttribute('iCase', new THREE.InstancedBufferAttribute(new Float32Array(cases), 4));
      ig.instanceCount = cases.length / 4;
      const mat = new THREE.ShaderMaterial({
        uniforms: { poses: { value: poses }, couleur: { value: this.donnees.couleur }, masque: { value: this.donnees.masque }, depart },
        vertexShader: `
          attribute vec4 iCase; uniform sampler2D poses; uniform float depart;
          varying vec2 vUv, vCase; varying vec3 vTon, vPeau; varying float vJour;
          void main() {
            vec3 p = texelFetch(poses, ivec2(gl_VertexID, int(iCase.x) * 2), 0).xyz, n = texelFetch(poses, ivec2(gl_VertexID, int(iCase.x) * 2 + 1), 0).xyz;
            float c = cos(iCase.y), s = sin(iCase.y);
            p.xz = mat2(c, -s, s, c) * p.xz; n.xz = mat2(c, -s, s, c) * n.xz;
            vCase = vec2(p.x / ${LARGE.toFixed(2)} + 0.5, (p.y - 0.05 * p.z) / ${HAUT.toFixed(2)} + 0.03);
            vJour = 0.62 + 0.42 * max(0.0, n.y) + 0.12 * n.x + 0.1 * n.z;
            vUv = uv;
            vec2 e = ((iCase.zw + vCase) * vec2(${CASE[0]}.0, ${CASE[1]}.0) - vec2(0.0, depart)) / vec2(${PLANCHE}.0, ${BANDE}.0);
            gl_Position = vec4(e * 2.0 - 1.0, 0.5 - p.z * 0.2, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D couleur, masque; varying vec2 vUv, vCase; varying float vJour;
          void main() {
            vec4 m = texture2D(masque, vUv);
            if (m.b < 0.45 || vCase.x < 0.035 || vCase.x > 0.965 || vCase.y < 0.0 || vCase.y > 0.965) discard;
            vec3 c = texture2D(couleur, vUv).rgb;
            float teint = step(0.5, max(m.r, m.g));
            float l = dot(c, vec3(0.3, 0.59, 0.11)) * mix(1.0, 1.0 / 0.342, teint) * vJour;
            gl_FragColor = vec4(sqrt(min(l * 0.5, 1.0)), step(0.5, m.r), step(0.5, m.g) * (1.0 - step(0.5, m.r)), 1.0);
          }`,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ig, mat);
      mesh.frustumCulled = false; scene.add(mesh); jetable.push(mat);
    }
    const avant = renderer.getRenderTarget(), fond = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), ombres = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    const copie = new THREE.ShaderMaterial({
      uniforms: { bande: { value: bande.texture }, depart }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: 'void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D bande; uniform float depart; void main() { gl_FragColor = texelFetch(bande, ivec2(gl_FragCoord.xy - vec2(0.0, depart)), 0); }',
    });
    const calque = new THREE.Scene(), feuille = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), copie), oeil = new THREE.Camera(), efface = renderer.autoClear;
    feuille.frustumCulled = false; calque.add(feuille);
    renderer.setClearColor(0x808080, 0);
    cible.scissorTest = true;
    for (depart.value = 0; depart.value < PLANCHE; depart.value += BANDE) {
      renderer.autoClear = true;
      renderer.setRenderTarget(bande); renderer.render(scene, oeil);
      cible.texture.generateMipmaps = depart.value + BANDE >= PLANCHE;      // une fois, la planche finie
      cible.scissor.set(0, depart.value, PLANCHE, BANDE);
      renderer.autoClear = false;
      renderer.setRenderTarget(cible); renderer.render(calque, oeil);
    }
    renderer.autoClear = efface;
    renderer.setRenderTarget(avant); renderer.setClearColor(fond, alpha); renderer.shadowMap.enabled = ombres;
    bande.dispose(); feuille.geometry.dispose(); copie.dispose(); jetable.forEach((m) => m.dispose());
    return cible;
  }

  // Une personne : { x, y, z, nx, nz, camp, genre, sorte, hasard, taille, ton, peau, angle }
  images(liste) {
    const n = liste.length, g = new THREE.InstancedBufferGeometry();
    g.index = this.quad.index; g.setAttribute('position', this.quad.attributes.position); g.setAttribute('uv', this.quad.attributes.uv);
    const pos = new Float32Array(n * 4), face = new Float32Array(n * 3);
    const boite = new THREE.Box3(), v = new THREE.Vector3();
    liste.forEach((p, i) => { pos.set([p.x, p.y, p.z, p.taille], i * 4); face.set([p.nx, p.nz, p.genre], i * 3); boite.expandByPoint(v.set(p.x, p.y, p.z)); boite.expandByPoint(v.set(p.x, p.y + 2.4, p.z)); });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 4)); g.setAttribute('iFace', new THREE.InstancedBufferAttribute(face, 3));
    this.commun(g, liste);
    g.instanceCount = n;
    g.boundingSphere = boite.getBoundingSphere(new THREE.Sphere());
    return new THREE.Mesh(g, this.matImage);
  }

  commun(g, liste) {
    const n = liste.length, data = new Float32Array(n * 4), ton = new Float32Array(n * 3), peau = new Float32Array(n * 3);
    liste.forEach((p, i) => { data.set([p.hasard, p.camp, p.sorte, p.angle ?? 0], i * 4); ton.set(p.ton, i * 3); peau.set(p.peau, i * 3); });
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(data, 4));
    g.setAttribute('iColor', new THREE.InstancedBufferAttribute(ton, 3));
    g.setAttribute('iSkin', new THREE.InstancedBufferAttribute(peau, 3));
  }

  // L'appareil et le tabouret de chaque photographe, là où son personnage les attend.
  materiel(liste) {
    const boite = (x, y, z, l, h, p) => { const b = new THREE.BoxGeometry(l, h, p); b.translate(x, y, z); return b; };
    const objets = [[(p) => p.oeil, mergeGeometries([boite(0, 0, 0.02, 0.15, 0.11, 0.08), boite(0, -0.005, 0.15, 0.09, 0.09, 0.2)])], [(p) => p.siege, mergeGeometries([boite(0, 0, 0, 0.34, 0.05, 0.3), boite(0, -0.2, 0, 0.05, 0.4, 0.05)])]];
    const groupe = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), haut = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
    for (const [ou, geo] of objets) {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x15161a }), liste.length);
      liste.forEach((p, i) => { q.setFromAxisAngle(haut, Math.atan2(p.nx, p.nz)); v.fromArray(ou(this.donnees.gens[p.genre].prise)).multiplyScalar(p.taille).applyQuaternion(q); mesh.setMatrixAt(i, m.compose(v.add({ x: p.x, y: p.y, z: p.z }), q, s.setScalar(p.taille))); });
      mesh.computeBoundingSphere(); groupe.add(mesh);
    }
    return groupe;
  }

  // Les mêmes personnes en 3D : un maillage par personnage.
  corps(liste) {
    const groupe = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), haut = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < this.donnees.gens.length; k++) {
      const l = liste.filter((p) => p.genre === k);
      if (!l.length) continue;
      const src = this.donnees.gens[k].geo, g = new THREE.BufferGeometry();
      g.index = src.index; g.setAttribute('position', src.attributes.position); g.setAttribute('uv', src.attributes.uv);
      this.commun(g, l);
      const mesh = new THREE.InstancedMesh(g, this.mats[k], l.length);
      l.forEach((p, i) => mesh.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(haut, Math.atan2(p.nx, p.nz)), s.setScalar(p.taille))));
      mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 2;
      groupe.add(mesh);
    }
    return groupe;
  }
}
