// Ballon, pluie, repères des joueurs contrôlés et flèche de visée.
import * as THREE from '../../vendor/three.module.js';
import { BALL_R } from '../sim/constants.js';
import { ballTexture, radialTexture } from './textures.js';
import { BALL_AT } from './snapshot.js';

export const SEAT_COLORS = [0xffd400, 0x22e5ff];

export class BallRenderer {
  constructor(scene) {
    // Ballon légèrement grossi pour rester lisible à distance.
    this.scale = 1.45;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * this.scale, 20, 14), new THREE.MeshLambertMaterial({ map: ballTexture(), emissive: 0x2a2a2a }));
    scene.add(this.mesh);
    const sg = new THREE.PlaneGeometry(1, 1);
    sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.75)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
    this.shadow.renderOrder = 2;
    scene.add(this.shadow);
    this.axis = new THREE.Vector3();
    this.q = new THREE.Quaternion();
  }

  // `vu` : place du ballon dans les mains d'un gardien, sinon celle de la simulation.
  update(frame, dt, vu = null) {
    const b = BALL_AT;
    const x = vu ? vu.x : frame[b], y = vu ? vu.y : frame[b + 1], z = vu ? vu.z : frame[b + 2];
    this.mesh.position.set(x, y + (vu ? 0 : BALL_R * (this.scale - 1)), z);
    const vx = frame[b + 3], vz = frame[b + 5];
    const s = Math.hypot(vx, vz);
    if (s > 0.05) {
      this.axis.set(vz / s, 0, -vx / s);
      this.q.setFromAxisAngle(this.axis, (s / (BALL_R * this.scale)) * dt * 0.6);
      this.mesh.quaternion.premultiply(this.q);
    }
    const h = Math.min(1, y / 8);
    const size = 0.55 + h * 0.9;
    this.shadow.scale.set(size, 1, size);
    this.shadow.position.set(x + y * 0.12, 0.016, z - y * 0.06);
    this.shadow.material.opacity = 1 - h * 0.6;
  }
}

export class Markers {
  constructor(scene) {
    this.items = [];
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.72, 32), new THREE.MeshBasicMaterial({ color: SEAT_COLORS[i], transparent: true, opacity: 0.95, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 3;
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 4), new THREE.MeshBasicMaterial({ color: SEAT_COLORS[i] }));
      arrow.rotation.x = Math.PI;
      const hint = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.44, 24), new THREE.MeshBasicMaterial({ color: SEAT_COLORS[i], transparent: true, opacity: 0.45, depthWrite: false }));
      hint.rotation.x = -Math.PI / 2;
      const shape = new THREE.Shape();
      shape.moveTo(0.9, -0.14); shape.lineTo(3.4, -0.14); shape.lineTo(3.4, -0.45); shape.lineTo(4.4, 0);
      shape.lineTo(3.4, 0.45); shape.lineTo(3.4, 0.14); shape.lineTo(0.9, 0.14);
      const aim = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: SEAT_COLORS[i], transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
      aim.rotation.x = -Math.PI / 2;
      const aimGroup = new THREE.Group();
      aimGroup.add(aim);
      // Receveur visé pendant l'appui : trois arcs francs qui tournent autour de lui, sur un disque.
      const cible = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const arc = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.98, 14, 1, k * Math.PI * 2 / 3, 1.35), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }));
        arc.rotation.x = -Math.PI / 2; arc.renderOrder = 3;
        cible.add(arc);
      }
      const disque = new THREE.Mesh(new THREE.CircleGeometry(0.66, 24), new THREE.MeshBasicMaterial({ color: SEAT_COLORS[i], transparent: true, opacity: 0.5, depthWrite: false }));
      disque.rotation.x = -Math.PI / 2; disque.renderOrder = 3;
      cible.add(disque);
      for (const o of [ring, arrow, hint, aimGroup, cible]) { o.visible = false; scene.add(o); }
      this.items.push({ ring, arrow, hint, aim: aimGroup, cible });
    }
    // Partenaire commandé, ou gardien qu'on fait sortir : un losange, avec un chevron vers où il va.
    this.ordres = [0, 1, 2, 3].map((n) => {
      const g = new THREE.Group(), mat = (opacity) => new THREE.MeshBasicMaterial({ color: SEAT_COLORS[n & 1], transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
      const losange = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.92, 4), mat(0.95));
      losange.rotation.x = -Math.PI / 2;
      const forme = new THREE.Shape();
      forme.moveTo(1.15, -0.42); forme.lineTo(1.75, 0); forme.lineTo(1.15, 0.42); forme.lineTo(1.35, 0); forme.closePath();
      const chevron = new THREE.Mesh(new THREE.ShapeGeometry(forme), mat(0.9));
      chevron.rotation.x = -Math.PI / 2;
      losange.renderOrder = chevron.renderOrder = 3;
      g.add(losange, chevron); g.visible = false; g.chevron = chevron;
      scene.add(g);
      return g;
    });
    // Point visé dans le but : penaltys, et tirs pendant l'appui. Un par joueur.
    this.targets = SEAT_COLORS.map((color) => {
      const t = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.34, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
      t.rotation.y = Math.PI / 2; t.visible = false; t.renderOrder = 10;
      scene.add(t);
      return t;
    });
    this.t = 0;
  }

  hide() {
    for (const it of this.items) { it.ring.visible = false; it.arrow.visible = false; it.hint.visible = false; it.aim.visible = false; it.cible.visible = false; }
    for (const t of this.targets) t.visible = false;
    for (const o of this.ordres) o.visible = false;
  }

  // Joueur du siège `i` (gardien ou partenaire) à qui l'on donne un ordre ; `dx, dz` : là où il va, ou rien.
  ordre(i, gardien, x, z, dx = 0, dz = 0) {
    const o = this.ordres[i + (gardien ? 2 : 0)], l = Math.hypot(dx, dz);
    o.visible = true;
    o.position.set(x, 0.027, z);
    o.rotation.y = l > 0.1 ? -Math.atan2(dz, dx) : 0;
    o.chevron.visible = l > 0.1;
    if (l > 0.1) o.chevron.position.set(0.08 * Math.sin(this.t * 9), 0, 0);
  }

  // `sur` : l'appui est en cours, ce joueur recevra la passe.
  place(i, x, z, hintX, hintZ, aimX, aimZ, arrow = true, sur = false) {
    const it = this.items[i];
    it.ring.visible = true; it.arrow.visible = arrow;
    it.ring.position.set(x, 0.025, z);
    it.arrow.position.set(x, 2.55 + Math.sin(this.t * 4) * 0.08, z);
    it.hint.visible = hintX !== null && !sur;
    it.cible.visible = hintX !== null && sur;
    if (it.cible.visible) { it.cible.position.set(hintX, 0.024, hintZ); it.cible.rotation.y = this.t * 2.2; }
    if (it.hint.visible) it.hint.position.set(hintX, 0.022, hintZ);
    it.aim.visible = aimX !== null;
    if (aimX !== null) {
      it.aim.position.set(x, 0.03, z);
      it.aim.rotation.y = -Math.atan2(aimZ, aimX);
    }
  }

  update(dt) { this.t += dt; }
}

export class Rain {
  constructor(scene, count = 2600) {
    const pos = new Float32Array(count * 6);
    const end = new Float32Array(count * 2);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < count; i++) {
      const x = rnd() * 90 - 45, y = rnd() * 28, z = rnd() * 80 - 40;
      pos.set([x, y, z, x, y, z], i * 6);
      end.set([0, 1], i * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('end', new THREE.BufferAttribute(end, 1));
    this.uniforms = { time: { value: 0 }, center: { value: new THREE.Vector3() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `
        attribute float end;
        uniform float time;
        uniform vec3 center;
        varying float vA;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - time * 24.0, 28.0) + end * 0.75;
          p.x = mod(p.x - time * 3.0 - center.x + 45.0, 90.0) - 45.0 + center.x + end * 0.09;
          p.z = mod(p.z - center.z + 40.0, 80.0) - 40.0 + center.z;
          vA = 0.18 + end * 0.3;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        varying float vA;
        void main() { gl_FragColor = vec4(0.82, 0.88, 1.0, vA); }`,
    });
    this.lines = new THREE.LineSegments(geo, mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  update(dt, cx, cz) {
    if (!this.lines.visible) return;
    this.uniforms.time.value = (this.uniforms.time.value + dt) % 700;
    this.uniforms.center.value.set(cx, 0, cz);
  }
}
