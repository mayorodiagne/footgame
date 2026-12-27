// Écrans de menu : navigation complète au clavier, à la souris et à la manette.
export const ORDRES = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right', Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', KeyF: 'ok', KeyK: 'ok',
  Escape: 'back', Backspace: 'back',
};
const RAFALE = 350, FIN = 900;    // écran gardé : un doigt qui tapote depuis l'écran d'avant ne change rien par erreur, une seconde au plus (ms)
const BOUGE = 6;                // une souris effleurée ne prend pas la main au clavier (pixels)
// Écran prudent (la pause) : il s'ouvre en plein jeu, sous des doigts encore occupés. La souris qui finit son geste (ms) ou qu'on frôle (pixels) n'y choisit rien.
const CALME = 700, FRANC = 40, REVEIL = 120;

export class Menus {
  constructor(root) {
    this.root = root;
    this.spec = null;
    this.index = 0;
    this.rows = [];
    this.neuves = new Set();        // touches pressées depuis l'ouverture de l'écran
    this.retour = -1e9;
    window.addEventListener('focus', () => { this.retour = performance.now(); });
    // Un clic à côté des lignes n'enlève pas le cadre à celle qui est choisie.
    root.addEventListener('mousedown', (e) => { if (this.spec?.prudent && !e.target.closest('.row')) e.preventDefault(); });
  }

  get open() { return !!this.spec; }

  show(spec, keepIndex = false) {
    const previous = keepIndex ? this.index : 0;
    this.spec = spec;
    this.tape = this.ouvert = performance.now();
    this.trajet = 0; this.depart = null; this.reveil = false;
    if (!keepIndex) this.neuves.clear();
    this.root.className = `menu ${spec.className || ''}`;
    this.root.hidden = false;
    this.root.innerHTML = '';
    const panel = document.createElement('div');
    panel.className = 'panel';
    this.root.appendChild(panel);
    if (spec.title) panel.insertAdjacentHTML('beforeend', `<h1>${spec.title}</h1>`);
    if (spec.subtitle) panel.insertAdjacentHTML('beforeend', `<p class="sub">${spec.subtitle}</p>`);
    if (spec.html) panel.insertAdjacentHTML('beforeend', `<div class="content">${spec.html}</div>`);
    const list = document.createElement('div');
    list.className = 'items';
    panel.appendChild(list);
    this.rows = (spec.items || []).map((item, i) => this.buildRow(list, item, i));
    if (spec.footer) panel.insertAdjacentHTML('beforeend', `<p class="footer">${spec.footer}</p>`);
    this.index = Math.min(previous, this.rows.length - 1);
    const voulu = spec.focus ? this.rows.findIndex((r) => r.el.dataset.id === spec.focus) : -1;
    this.focus(voulu >= 0 ? voulu : Math.max(0, this.index));
  }

  buildRow(list, item, i) {
    const row = document.createElement('div');
    row.className = `row ${item.type || 'button'} ${item.primary ? 'primary' : ''}`;
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.dataset.id = item.id || item.label;
    list.appendChild(row);
    const rec = { el: row, item };
    this.render(rec);
    // Une souris posée là quand l'écran s'ouvre ne prend pas la main : il faut qu'elle bouge.
    row.addEventListener('mousemove', (e) => { if (this.franche(e) && this.index !== i) this.focus(i); });
    // Le clic qui ramène la fenêtre au premier plan ne choisit pas la ligne qui se trouve dessous.
    row.addEventListener('mousedown', () => { this.reveil = !!this.spec.prudent && performance.now() - this.retour < REVEIL; });
    row.addEventListener('click', (e) => {
      if (performance.now() - this.ouvert < (this.spec.attente || 0)) { this.focus(this.index); return; }
      if (this.reveil) { this.reveil = false; this.focus(this.index); return; }
      const t = performance.now(), rafale = this.spec.garde && e.detail > 0 && t - this.tape < RAFALE && t - this.ouvert < FIN;
      this.tape = rafale ? t : -1e9;
      if (rafale) { this.focus(this.index); return; }
      this.focus(i);
      const arrow = e.target.closest('[data-dir]');
      if (arrow) this.change(rec, +arrow.dataset.dir);
      else if (item.type === 'choice') this.change(rec, 1);
      else if (item.type !== 'slider' && item.type !== 'carte') this.activate(rec);
    });
    row.addEventListener('input', (e) => {
      if (item.type === 'slider') { item.value = +e.target.value / 100; item.onChange(item.value); this.updateValue(rec); }
    });
    return rec;
  }

  render(rec) {
    const item = rec.item;
    if (item.type === 'carte') { rec.el.innerHTML = item.rendre(rec.el); return; }
    if (item.type === 'choice') {
      rec.el.innerHTML = `<span class="label">${item.label}</span><span class="choice"><b data-dir="-1">◀</b><span class="value"></span><b data-dir="1">▶</b></span>`;
    } else if (item.type === 'slider') {
      rec.el.innerHTML = `<span class="label">${item.label}</span><span class="choice"><input type="range" min="0" max="100" step="5" tabindex="-1"><span class="value"></span></span>`;
      rec.el.querySelector('input').value = Math.round(item.value * 100);
    } else {
      rec.el.innerHTML = `<span class="label">${item.label}</span>${item.hint ? `<small>${item.hint}</small>` : ''}`;
    }
    this.updateValue(rec);
  }

  updateValue(rec) {
    const item = rec.item;
    const v = rec.el.querySelector('.value');
    if (!v) return;
    if (item.type === 'slider') v.textContent = `${Math.round(item.value * 100)} %`;
    else {
      const opt = item.options.find((o) => o.value === item.value) || item.options[0];
      v.textContent = opt ? opt.label : '—';
    }
  }

  // La souris a-t-elle vraiment bougé ?
  franche(e) {
    if (!this.spec.prudent) { this.trajet += Math.abs(e.movementX) + Math.abs(e.movementY); return this.trajet > BOUGE; }
    if (performance.now() - this.ouvert < CALME) { this.depart = null; return false; }
    this.depart ||= [e.clientX, e.clientY];
    this.trajet = Math.max(this.trajet, Math.hypot(e.clientX - this.depart[0], e.clientY - this.depart[1]));
    return this.trajet > FRANC;
  }

  focus(i) {
    if (!this.rows.length) return;
    this.index = (i + this.rows.length) % this.rows.length;
    this.rows.forEach((r, k) => r.el.classList.toggle('focus', k === this.index));
    const el = this.rows[this.index].el;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' });
  }

  change(rec, dir) {
    const item = rec.item;
    if (item.type === 'slider') {
      item.value = Math.max(0, Math.min(1, Math.round((item.value + dir * 0.1) * 100) / 100));
      rec.el.querySelector('input').value = item.value * 100;
      item.onChange(item.value);
    } else if (item.type === 'choice') {
      const i = item.options.findIndex((o) => o.value === item.value);
      const next = item.options[(i + dir + item.options.length) % item.options.length];
      item.value = next.value;
      item.onChange(item.value);
    } else if (item.type === 'carte') item.onChange(dir);
    else return;
    if (rec.el.isConnected && item.type !== 'carte') this.updateValue(rec);
    this.onMove && this.onMove();
  }

  activate(rec) {
    if (rec.item.type === 'choice') { this.change(rec, 1); return; }
    if (rec.item.onSelect) { this.onSelectSound && this.onSelectSound(); rec.item.onSelect(); }
  }

  // Actions abstraites : up, down, left, right, ok, back.
  nav(action) {
    if (!this.spec) return false;
    const rec = this.rows[this.index];
    this.trajet = 0; this.depart = null;
    // Pause : « haut » depuis la première ligne ne saute pas à la dernière, « Quitter ».
    if (this.spec.prudent && action === 'up' && this.index === 0) return true;
    // Écran qui arrive tout seul (fin du match) : le bouton martelé pour jouer ne valide rien.
    if (this.spec.attente && (action === 'ok' || action === 'back') && performance.now() - this.ouvert < this.spec.attente) return true;
    if (action === 'up') { this.focus(this.index - 1); this.onMove && this.onMove(); }
    else if (action === 'down') { this.focus(this.index + 1); this.onMove && this.onMove(); }
    else if (action === 'left' && rec) this.change(rec, -1);
    else if (action === 'right' && rec) this.change(rec, 1);
    else if (action === 'ok' && rec) this.activate(rec);
    else if (action === 'back') { if (this.spec.onBack) this.spec.onBack(); }
    else return false;
    return true;
  }

  key(code, event) {
    let action = ORDRES[code];
    if (code === 'Tab') action = event.shiftKey ? 'up' : 'down';
    if (!action) return false;
    event.preventDefault();
    // Une touche tenue depuis l'écran d'avant, ou depuis le jeu, ne compte pas : il faut la relâcher.
    if (!event.repeat) this.neuves.add(code);
    else if (action === 'ok' || action === 'back' || !this.neuves.has(code)) return true;
    return this.nav(action);
  }

  hide() {
    this.spec = null;
    this.rows = [];
    this.root.hidden = true;
    this.root.innerHTML = '';
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }
}
