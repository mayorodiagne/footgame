// Repères du terrain d'entraînement : portes de plots à franchir, et partenaire à servir.
import * as THREE from '../../vendor/three.module.js';
import { PORTE } from '../sim/entrainement.js';
import { STRIDE } from './snapshot.js';

const PORTES = 6, ORANGE = 0xff7a1a, OR = 0xffd400, FAITE = 0x46e38a;

export class Reperes {
  constructor(scene) {
    const cone = new THREE.ConeGeometry(0.24, 0.6, 14), sol = new THREE.PlaneGeometry(PORTE * 2 - 0.5, 0.16);
    cone.translate(0, 0.3, 0); sol.rotateX(-Math.PI / 2); sol.rotateY(Math.PI / 2);
    this.portes = Array.from({ length: PORTES }, () => {
      const g = new THREE.Group(), plot = new THREE.MeshLambertMaterial({ color: ORANGE }), trait = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false });
      for (const s of [-1, 1]) { const c = new THREE.Mesh(cone, plot); c.position.z = s * PORTE; g.add(c); }
      const t = new THREE.Mesh(sol, trait);
      t.position.y = 0.024; t.renderOrder = 3; g.add(t);
      g.plot = plot; g.trait = trait; g.visible = false;
      scene.add(g);
      return g;
    });
    this.cible = new THREE.Group();
    const anneau = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.38, 36), new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.95, depthWrite: false }));
    anneau.rotation.x = -Math.PI / 2; anneau.position.y = 0.026; anneau.renderOrder = 3;
    const fleche = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.6, 4), new THREE.MeshBasicMaterial({ color: ORANGE }));
    fleche.rotation.x = Math.PI; fleche.position.y = 3;
    this.cible.add(anneau, fleche); this.cible.fleche = fleche; this.cible.visible = false;
    scene.add(this.cible);
    this.t = 0;
  }

  // `atelier` : null hors de l'entraînement.
  update(dt, atelier, frame) {
    this.t += dt;
    this.portes.forEach((g, i) => {
      const p = atelier?.portes[i];
      g.visible = !!p;
      if (!p) return;
      const suivante = i === atelier.etape;
      g.position.set(p.x, 0, p.z);
      g.plot.color.setHex(p.faite ? FAITE : suivante ? OR : ORANGE);
      g.trait.color.setHex(p.faite ? FAITE : suivante ? OR : 0xffffff);
      g.trait.opacity = suivante ? 0.65 + 0.3 * Math.sin(this.t * 6) : 0.3;
    });
    const c = atelier ? atelier.cible : -1;
    this.cible.visible = c >= 0;
    if (c < 0) return;
    this.cible.position.set(frame[c * STRIDE], 0, frame[c * STRIDE + 1]);
    this.cible.fleche.position.y = 3 + 0.12 * Math.sin(this.t * 5);
  }
}
