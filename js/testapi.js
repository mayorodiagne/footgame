// Interface de test : window.__game (état, pas à pas, vitesse, graine, placement, touches).
import { Match } from './sim/match.js';
import { captureFrame } from './render/snapshot.js';

export function installTestApi(app) {
  const api = {
    app,
    get match() { return app.match; },
    state() {
      const m = app.match;
      return {
        screen: app.state, demo: app.demo, menu: app.menus.spec ? app.menus.spec.className || 'menu' : null,
        phase: m.phase, period: m.period, clock: m.clock, score: m.score.slice(), over: m.over, winner: m.winner,
        setPiece: m.phase === 'setpiece' ? { type: m.sp.type, team: m.sp.team, taker: m.sp.taker } : null,
        ball: { x: m.ball.x, y: m.ball.y, z: m.ball.z, vx: m.ball.vx, vy: m.ball.vy, vz: m.ball.vz },
        owner: m.owner, holder: m.holder, possTeam: m.possTeam, steps: m.steps,
        seats: m.seats.map((s) => ({ team: s.team, pid: s.pid, charge: s.charge, source: app.input.sources[s.index] })),
        players: m.players.map((p) => ({ id: p.id, team: p.team, role: p.role, x: p.x, z: p.z, action: p.action, sentOff: p.sentOff, stamina: p.stamina })),
        so: { score: m.so.score.slice(), taken: m.so.taken.slice(), turn: m.so.turn },
        stats: structuredClone(m.stats),
      };
    },
    // Démarre directement un match (sans menus ni entrée des joueurs).
    start(mode = 'solo', { sources, ...options } = {}) {
      const two = mode === 'duel' || mode === 'coop';
      app.startMatch(mode, sources || (two ? ['kb1', 'kb2'] : ['all']), { skipIntro: true, ...options });
    },
    aiVsAi(options = {}) {
      app.startMatch('solo', ['all'], { skipIntro: true, humans: [], ...options });
    },
    setSeed(seed) { app.seed = seed; },
    setSpeed(x) { app.speed = x; },
    setManual(on) { app.manual = !!on; app.acc = 0; },
    // Avance de n pas avec les touches actuellement enfoncées.
    step(n = 1) {
      for (let i = 0; i < n && !app.match.over; i++) {
        if (app.state === 'replay') app.endReplay();
        app.simStep(app.demo ? [] : null);
      }
      captureFrame(app.match, app.prev);
      return app.match.steps;
    },
    press(code) { app.input.down.add(code); app.input.memoire.presser(code); },
    release(code) { app.input.down.delete(code); app.input.memoire.lever(code); },
    releaseAll() { app.input.clear(); },
    setBall(x, y, z, vx = 0, vy = 0, vz = 0) {
      const m = app.match;
      m.ball.reset(x, z, y);
      m.ball.kick(vx, vy, vz);
      m.prevBX = x; m.prevBZ = z;
      m.owner = -1; m.holder = -1; m.pass.active = false; m.shot.active = false;
    },
    setPlayer(team, slot, x, z) {
      const p = app.match.players[team * 11 + slot];
      p.x = x; p.z = z; p.vx = 0; p.vz = 0; p.action = 0;
    },
    events(from = 0) {
      const m = app.match;
      const out = [];
      for (let s = Math.max(from, m.eventSeq - 1000); s < m.eventSeq; s++) { const e = m.eventAt(s); if (e) out.push({ ...e }); }
      return out;
    },
    commentary() { return app.commentator.log.map((l) => ({ ...l })); },
    fps() {
      const n = Math.min(app.frameCount, app.frameTimes.length);
      const list = Array.from(app.frameTimes.slice(0, n)).sort((a, b) => a - b);
      const avg = list.reduce((s, v) => s + v, 0) / (n || 1);
      return { frames: n, fps: 1000 / avg, medianMs: list[n >> 1], p95Ms: list[Math.floor(n * 0.95)], maxMs: list[n - 1] };
    },
    resetFps() { app.frameCount = 0; },
    info() { const i = app.renderer.renderer.info; return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, crowd: app.renderer.crowd.count }; },
    // Match entier simulé sans affichage (reproductible à graine égale).
    simulate(config) {
      const m = new Match(config);
      let n = 0;
      while (!m.over && n < 60 * 60 * 30) { m.step(); n++; }
      return { steps: n, score: m.score, over: m.over, ball: [m.ball.x, m.ball.y, m.ball.z], events: m.eventSeq };
    },
  };
  window.__game = api;
}
