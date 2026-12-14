// Mirelight Covenant — canvas front-end. All rules live in logic.js;
// this file owns drawing, input, animation and synthesized sound.
'use strict';
const L = window.MireLogic;
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 800;
const TILE = 64, BX = 28, BY = 116;           // battlefield origin
const PX = 820, PW = 432;                     // right panel
const params = new URLSearchParams(location.search);
const SEED = parseInt(params.get('seed') || '20261214', 10) || 20261214;
const STAGE = params.get('stage') || '';

const PAL = {
  ink: '#0a1c22', panel: 'rgba(13,34,40,0.92)', panelEdge: '#8a6b3a',
  parchment: '#f3e5c3', dim: '#c9b98f', faint: '#8fa3a0',
  amber: '#ffb84d', amberHi: '#ffd98a', teal: '#3fd0c0', tealDark: '#177e74',
  rust: '#e4572e', rustDark: '#8f2f1a', blood: '#c73e3a',
  move: 'rgba(63,208,192,0.34)', moveEdge: 'rgba(140,255,240,0.85)',
  range: 'rgba(228,87,46,0.20)', rangeEdge: 'rgba(255,140,90,0.8)',
};

const S = {
  screen: 'title',          // title | briefing | battle | ledger
  mission: 0,
  game: null,
  cursor: { x: 1, y: 4 },
  hover: null,
  inspectId: null,
  busy: false,              // animation / AI in flight
  floaters: [], particles: [], projectiles: [],
  shake: 0, t: 0, muted: false, help: false,
  campaign: { dealt: 0, taken: 0, healed: 0, kills: 0, losses: 0, rounds: 0 },
  message: '',
};
window.MIRELIGHT = S;

// ---------- deterministic decoration hash ----------
function hash(x, y, n) {
  let h = (x * 374761393 + y * 668265263 + n * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------- sound (synthesized, no assets) ----------
let AC = null;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* silent */ } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur, type, vol, slideTo, delay) {
  if (S.muted) return;
  const ac = audio(); if (!ac) return;
  const t0 = ac.currentTime + (delay || 0);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(vol || 0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noiseBurst(dur, vol, delay) {
  if (S.muted) return;
  const ac = audio(); if (!ac) return;
  const t0 = ac.currentTime + (delay || 0);
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  const g = ac.createGain(); g.gain.value = vol || 0.15;
  src.connect(f).connect(g).connect(ac.destination); src.start(t0);
}
const sfx = {
  click: () => tone(660, 0.07, 'triangle', 0.08),
  step: () => noiseBurst(0.05, 0.05),
  swing: () => noiseBurst(0.14, 0.12),
  hit: () => { noiseBurst(0.18, 0.2); tone(140, 0.22, 'sawtooth', 0.1, 60); },
  bow: () => tone(900, 0.16, 'sine', 0.09, 240),
  heal: () => { tone(523, 0.35, 'sine', 0.09); tone(784, 0.45, 'sine', 0.09, null, 0.12); },
  death: () => tone(220, 0.6, 'triangle', 0.13, 55),
  shrine: () => { tone(659, 0.4, 'sine', 0.08); tone(988, 0.5, 'sine', 0.07, null, 0.1); },
  victory: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.55, 'triangle', 0.11, null, i * 0.16)),
  defeat: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.6, 'triangle', 0.11, null, i * 0.2)),
  turn: () => tone(440, 0.09, 'triangle', 0.06),
};

// ---------- game flow ----------
function newBattle(mission, seed) {
  S.mission = mission;
  S.game = L.createGame(mission, seed || SEED + mission * 7919);
  for (const u of S.game.units) { u.rx = u.x; u.ry = u.y; u.flash = 0; u.bob = hash(u.id, 3, 7) * 6.28; }
  S.inspectId = null; S.busy = false; S.floaters = []; S.projectiles = [];
  S.message = 'The lanterns are lit. ' + (L.active(S.game) ? L.active(S.game).name + ' moves first.' : '');
  const a = L.active(S.game);
  if (a) S.cursor = { x: a.x, y: a.y };
  S.screen = 'battle';
  maybeAi();
}
function activeUnit() { return S.game ? L.active(S.game) : null; }
function playerTurn() {
  const a = activeUnit();
  return S.screen === 'battle' && S.game.phase === 'battle' && a && a.side === 'player' && !S.busy;
}
function finishIfEnded() {
  const g = S.game;
  if (g.phase === 'battle') return false;
  for (const k of Object.keys(S.campaign)) {
    if (k === 'rounds') S.campaign.rounds += g.round;
    else S.campaign[k] += g.stats[k] || 0;
  }
  S.screen = 'ledger';
  if (g.phase === 'victory') sfx.victory(); else sfx.defeat();
  return true;
}
function afterActivation() {
  if (finishIfEnded()) return;
  L.endActivation(S.game);
  if (finishIfEnded()) return;
  const a = activeUnit();
  if (a) { S.cursor = { x: a.x, y: a.y }; S.inspectId = a.id; }
  maybeAi();
}
function maybeAi() {
  if (S.screen !== 'battle' || !S.game || S.game.phase !== 'battle') return;
  const a = activeUnit();
  if (!a || a.side !== 'enemy') return;
  S.busy = true;
  setTimeout(() => runAi(a), 520);
}
function runAi(unit) {
  if (S.screen !== 'battle' || !unit.alive) { S.busy = false; return; }
  const plan = L.planTurn(S.game, unit);
  const doAction = () => {
    if (plan.targetId && S.game.phase === 'battle') {
      const target = L.byId(S.game, plan.targetId);
      if (target && target.alive) { strike(unit, target, () => { S.busy = false; afterActivation(); }); return; }
    }
    S.busy = false; afterActivation();
  };
  if (plan.moveTo) {
    const path = L.pathTo(S.game, unit, plan.moveTo.x, plan.moveTo.y);
    const res = L.applyMove(S.game, unit, plan.moveTo.x, plan.moveTo.y);
    animatePath(unit, path, () => {
      if (res.healed) addFloater(unit, '+' + res.healed, PAL.teal);
      doAction();
    });
  } else doAction();
}
function animatePath(unit, path, done) {
  if (!path || !path.length) { unit.rx = unit.x; unit.ry = unit.y; done && done(); return; }
  S.busy = true;
  let i = 0;
  const step = () => {
    if (i >= path.length) { S.busy = false; done && done(); return; }
    const from = { x: unit.rx, y: unit.ry }, to = path[i++];
    sfx.step();
    tween(150, (k) => { unit.rx = from.x + (to.x - from.x) * k; unit.ry = from.y + (to.y - from.y) * k; }, step);
  };
  step();
}
const tweens = [];
function tween(dur, fn, done) { tweens.push({ t0: performance.now(), dur, fn, done }); }
function strike(attacker, target, done) {
  S.busy = true;
  const ranged = L.dist(attacker, target) > 1;
  const finish = () => {
    const res = L.applyAction(S.game, attacker, target);
    target.flash = 1;
    if (res.kind === 'heal') { sfx.heal(); addFloater(target, '+' + res.amount, '#7dffb0'); burst(target, '#7dffb0', 14); }
    else {
      sfx.hit(); S.shake = res.killed ? 7 : 3.5;
      addFloater(target, '-' + res.amount, res.killed ? PAL.amberHi : '#ff9a7a');
      burst(target, res.killed ? PAL.amber : PAL.rust, res.killed ? 30 : 14);
      if (res.killed) { sfx.death(); S.message = target.name + ' falls into the blackwater.'; }
    }
    S.message = S.game.log[0] || S.message;
    setTimeout(() => { S.busy = false; done && done(); }, 340);
  };
  if (ranged) {
    if (attacker.cls === 'archer' || attacker.cls === 'spitter') sfx.bow(); else tone(300, 0.3, 'sine', 0.08, 900);
    S.projectiles.push({
      x0: attacker.rx, y0: attacker.ry, x1: target.rx, y1: target.ry,
      t0: performance.now(), dur: 300, heal: target.side === attacker.side,
      color: target.side === attacker.side ? '#7dffb0' : (attacker.side === 'player' ? PAL.amberHi : '#b6ff5e'),
      done: finish,
    });
  } else {
    sfx.swing();
    const dx = Math.sign(target.rx - attacker.rx) * 0.32, dy = Math.sign(target.ry - attacker.ry) * 0.32;
    const ox = attacker.rx, oy = attacker.ry;
    tween(130, (k) => { attacker.rx = ox + dx * k; attacker.ry = oy + dy * k; }, () => {
      finish();
      tween(160, (k) => { attacker.rx = ox + dx * (1 - k); attacker.ry = oy + dy * (1 - k); });
    });
  }
}
function addFloater(unit, text, color) {
  S.floaters.push({ x: unit.rx, y: unit.ry, text, color, t0: performance.now() });
}
function burst(unit, color, n) {
  for (let i = 0; i < n; i++) {
    S.particles.push({
      x: BX + (unit.rx + 0.5) * TILE, y: BY + (unit.ry + 0.45) * TILE,
      vx: (Math.random() - 0.5) * 3.4, vy: -Math.random() * 2.6 - 0.4,
      life: 1, color, r: 1.6 + Math.random() * 2.6,
    });
  }
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight, font) {
  ctx.font = (weight || '') + ' ' + size + 'px ' + (font || 'Georgia, serif');
  ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, lh, size, color) {
  ctx.font = size + 'px Georgia, serif';
  const words = str.split(' '); let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) {
      text(line.trim(), x, yy, size, color); line = ''; yy += lh;
    }
    line += w + ' ';
  }
  if (line.trim()) { text(line.trim(), x, yy, size, color); yy += lh; }
  return yy;
}
function panel(x, y, w, h) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
  rr(x, y, w, h, 12); ctx.fillStyle = PAL.panel; ctx.fill();
  ctx.restore();
  rr(x, y, w, h, 12); ctx.strokeStyle = PAL.panelEdge; ctx.lineWidth = 1.6; ctx.stroke();
  rr(x + 5, y + 5, w - 10, h - 10, 9);
  ctx.strokeStyle = 'rgba(255,205,130,0.18)'; ctx.lineWidth = 1; ctx.stroke();
}
const tileXY = (x, y) => [BX + x * TILE, BY + y * TILE];

function drawTerrain(g, dim) {
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const ch = g.map[y][x];
    const [px, py] = tileXY(x, y);
    const v = hash(x, y, 1);
    // base marsh
    const base = ['#24483c', '#274e3e', '#214236', '#2a5240'][Math.floor(v * 4)];
    ctx.fillStyle = base; ctx.fillRect(px, py, TILE, TILE);
    if (ch === '~' || ch === '#') {
      const grad = ctx.createLinearGradient(px, py, px, py + TILE);
      if (ch === '#') { grad.addColorStop(0, '#0d2b3d'); grad.addColorStop(1, '#081e2e'); }
      else { grad.addColorStop(0, '#1c5560'); grad.addColorStop(1, '#14424e'); }
      ctx.fillStyle = grad; ctx.fillRect(px, py, TILE, TILE);
      ctx.strokeStyle = ch === '#' ? 'rgba(120,190,220,0.20)' : 'rgba(150,230,230,0.35)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        const wy = py + 14 + i * 18 + Math.sin(S.t / 700 + x + i * 2) * 2;
        ctx.beginPath();
        ctx.moveTo(px + 7 + hash(x, y, i) * 10, wy);
        ctx.quadraticCurveTo(px + 26, wy - 5, px + 42, wy);
        ctx.quadraticCurveTo(px + 52, wy + 4, px + 58, wy - 1);
        ctx.stroke();
      }
      if (ch === '#') { // drowned lantern glow far below
        const gl = ctx.createRadialGradient(px + 32, py + 36, 2, px + 32, py + 36, 26);
        gl.addColorStop(0, 'rgba(255,184,77,0.20)'); gl.addColorStop(1, 'rgba(255,184,77,0)');
        ctx.fillStyle = gl; ctx.fillRect(px, py, TILE, TILE);
      }
    }
    if (ch === '^') {
      ctx.fillStyle = '#5d6157';
      ctx.beginPath();
      ctx.moveTo(px + 4, py + 56); ctx.lineTo(px + 18, py + 18); ctx.lineTo(px + 38, py + 8);
      ctx.lineTo(px + 58, py + 26); ctx.lineTo(px + 60, py + 56); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#767b6c';
      ctx.beginPath();
      ctx.moveTo(px + 18, py + 18); ctx.lineTo(px + 38, py + 8); ctx.lineTo(px + 46, py + 30);
      ctx.lineTo(px + 28, py + 38); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(20,26,22,0.5)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(px + 30, py + 40); ctx.lineTo(px + 40, py + 54); ctx.stroke();
      text('▲', px + 32, py + 22, 11, 'rgba(255,217,138,0.9)', 'center');
    }
    if (ch === 'r' || ch === '.') {
      // grass blades / reeds
      const n = ch === 'r' ? 15 : 6;
      for (let i = 0; i < n; i++) {
        const gx = px + 5 + hash(x, y, 10 + i) * 54;
        const gy = py + TILE - 4 - hash(x, y, 40 + i) * 12;
        const tall = ch === 'r' ? 26 + hash(x, y, 70 + i) * 24 : 9 + hash(x, y, 70 + i) * 9;
        const sway = Math.sin(S.t / 900 + x * 1.7 + i) * 2.4;
        ctx.strokeStyle = ch === 'r' ? (i % 3 ? '#7fa653' : '#a8bf6a') : '#3d6b4c';
        ctx.lineWidth = ch === 'r' ? 2.2 : 1.6;
        ctx.beginPath(); ctx.moveTo(gx, gy);
        ctx.quadraticCurveTo(gx + sway, gy - tall * 0.6, gx + sway * 1.7, gy - tall); ctx.stroke();
        if (ch === 'r' && i % 4 === 0) { // reed head
          ctx.fillStyle = '#c9a45c';
          ctx.beginPath(); ctx.ellipse(gx + sway * 1.7, gy - tall - 3, 2.4, 5.5, 0.2, 0, 6.29); ctx.fill();
        }
      }
    }
    if (ch === 'T') {
      ctx.strokeStyle = '#2c2118'; ctx.lineCap = 'round';
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(px + 32, py + 62); ctx.quadraticCurveTo(px + 28, py + 34, px + 34, py + 14); ctx.stroke();
      ctx.lineWidth = 4.5;
      for (const [ex, ey] of [[12, 12], [52, 8], [16, 30], [54, 28]]) {
        ctx.beginPath(); ctx.moveTo(px + 32, py + 26);
        ctx.quadraticCurveTo(px + (32 + ex) / 2, py + ey + 8, px + ex, py + ey); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(90,140,110,0.5)';
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.ellipse(px + 12 + hash(x, y, i) * 40, py + 8 + hash(x, y, 9 + i) * 22, 7, 4, hash(x, y, i) * 3, 0, 6.29);
        ctx.fill();
      }
    }
    if (ch === '*') {
      const pulse = 0.75 + Math.sin(S.t / 420) * 0.25;
      const gl = ctx.createRadialGradient(px + 32, py + 30, 2, px + 32, py + 30, 44);
      gl.addColorStop(0, 'rgba(255,205,110,' + 0.55 * pulse + ')');
      gl.addColorStop(1, 'rgba(255,184,77,0)');
      ctx.fillStyle = gl; ctx.fillRect(px - 8, py - 8, TILE + 16, TILE + 16);
      ctx.fillStyle = '#4a3a26'; ctx.fillRect(px + 28, py + 34, 8, 24);       // post
      ctx.fillStyle = '#6b5433'; ctx.fillRect(px + 20, py + 12, 24, 5);        // cap
      rr(px + 23, py + 17, 18, 20, 3); ctx.fillStyle = '#ffca6a'; ctx.fill();
      ctx.strokeStyle = '#3a2c18'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px + 32, py + 17); ctx.lineTo(px + 32, py + 37); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(6,20,24,0.42)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }
  if (dim) { ctx.fillStyle = 'rgba(5,18,24,' + dim + ')'; ctx.fillRect(BX, BY, g.w * TILE, g.h * TILE); }
}

const CLASS_ART = {
  warden:  { cloak: '#1d7a6e', trim: '#ffd98a', skin: '#e8b98d' },
  archer:  { cloak: '#4c7a3a', trim: '#ffe9a8', skin: '#d9a06b' },
  mender:  { cloak: '#7a5aa0', trim: '#ffd98a', skin: '#f0c9a0' },
  bulwark: { cloak: '#54606e', trim: '#cfd8e2', skin: '#c98f5f' },
  scout:   { cloak: '#b06a28', trim: '#ffe9a8', skin: '#e8b98d' },
  husk:    { cloak: '#4a4230', trim: '#8a7a4a', skin: '#9a8a66' },
  spitter: { cloak: '#5e7a2e', trim: '#b6ff5e', skin: '#a8b878' },
  wraith:  { cloak: 'rgba(150,200,220,0.75)', trim: '#dff6ff', skin: '#e8f6ff' },
  shaman:  { cloak: '#6e3a5e', trim: '#e88ad0', skin: '#b08a7a' },
  brute:   { cloak: '#3e3a34', trim: '#9a8a76', skin: '#8a7a66' },
  keeper:  { cloak: '#241a30', trim: '#ffb84d', skin: '#d8c8a8' },
};

function drawUnit(u, scale, hideHp) {
  const art = CLASS_ART[u.cls] || CLASS_ART.warden;
  const cx = BX + (u.rx + 0.5) * TILE;
  const bobY = Math.sin(S.t / 480 + (u.bob || 0)) * 1.6;
  const cy = BY + (u.ry + 0.52) * TILE + bobY;
  const s = (scale || 1) * (u.boss ? 1.32 : u.cls === 'brute' || u.cls === 'bulwark' ? 1.14 : 1);
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(s, s);
  // shadow + side ring
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath(); ctx.ellipse(0, 24, 19, 6.5, 0, 0, 6.29); ctx.fill();
  ctx.strokeStyle = u.side === 'player' ? 'rgba(63,208,192,0.85)' : 'rgba(228,87,46,0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(0, 24, 20, 7.5, 0, 0, 6.29); ctx.stroke();
  // cloak body
  ctx.fillStyle = u.flash > 0.4 ? '#ffffff' : art.cloak;
  ctx.beginPath();
  ctx.moveTo(-13, 23); ctx.quadraticCurveTo(-15, -4, -7, -14);
  ctx.lineTo(7, -14); ctx.quadraticCurveTo(15, -4, 13, 23);
  ctx.quadraticCurveTo(0, 27, -13, 23); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1.4; ctx.stroke();
  // trim sash
  ctx.strokeStyle = art.trim; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-9, 4); ctx.lineTo(9, 13); ctx.stroke();
  // head + hood/helm
  ctx.fillStyle = art.skin;
  ctx.beginPath(); ctx.arc(0, -19, 8.4, 0, 6.29); ctx.fill();
  ctx.fillStyle = u.flash > 0.4 ? '#fff' : art.cloak;
  ctx.beginPath(); ctx.arc(0, -21, 9.4, Math.PI * 0.95, Math.PI * 2.05); ctx.lineTo(9, -16); ctx.lineTo(-9, -16); ctx.closePath(); ctx.fill();
  // eyes
  ctx.fillStyle = u.side === 'enemy' ? '#ff5a3a' : '#17242a';
  ctx.beginPath(); ctx.arc(-3, -18.5, 1.5, 0, 6.29); ctx.arc(3, -18.5, 1.5, 0, 6.29); ctx.fill();
  // class gear
  ctx.lineCap = 'round';
  if (u.cls === 'warden') {
    ctx.strokeStyle = '#e8eef2'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(12, 8); ctx.lineTo(23, -14); ctx.stroke();
    ctx.strokeStyle = '#8a6b3a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(9, 12); ctx.lineTo(13, 6); ctx.stroke();
    lantern(-16, 6, 0.8);
  } else if (u.cls === 'archer') {
    ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(13, -2, 17, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,240,220,0.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(13 + Math.cos(-1.25) * 17, -2 + Math.sin(-1.25) * 17);
    ctx.lineTo(13 + Math.cos(1.25) * 17, -2 + Math.sin(1.25) * 17); ctx.stroke();
    ctx.strokeStyle = '#d8c8a8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(4, -2); ctx.lineTo(26, -2); ctx.stroke();
  } else if (u.cls === 'mender' || u.cls === 'shaman') {
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(14, 20); ctx.lineTo(16, -22); ctx.stroke();
    const gl = ctx.createRadialGradient(16, -26, 1, 16, -26, 15);
    const c = u.cls === 'mender' ? '255,205,110' : '232,138,208';
    gl.addColorStop(0, 'rgba(' + c + ',0.95)'); gl.addColorStop(1, 'rgba(' + c + ',0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(16, -26, 15, 0, 6.29); ctx.fill();
    ctx.fillStyle = u.cls === 'mender' ? '#ffd98a' : '#e88ad0';
    ctx.beginPath(); ctx.arc(16, -26, 4.6, 0, 6.29); ctx.fill();
  } else if (u.cls === 'bulwark') {
    ctx.fillStyle = '#7d8a99';
    rr(-4, -12, 24, 34, 7); ctx.fill();
    ctx.strokeStyle = '#43505e'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#ffb84d';
    ctx.beginPath(); ctx.arc(8, 3, 5, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#cfd8e2'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-14, 16); ctx.lineTo(-14, -20); ctx.stroke(); // spear
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath(); ctx.moveTo(-18, -20); ctx.lineTo(-10, -20); ctx.lineTo(-14, -30); ctx.closePath(); ctx.fill();
  } else if (u.cls === 'scout') {
    ctx.strokeStyle = '#e8eef2'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(11, 10); ctx.lineTo(21, 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-11, 10); ctx.lineTo(-20, 16); ctx.stroke();
    ctx.fillStyle = art.trim;
    ctx.beginPath(); ctx.moveTo(-8, -27); ctx.lineTo(2, -33); ctx.lineTo(4, -25); ctx.closePath(); ctx.fill(); // feather
  } else if (u.cls === 'husk' || u.cls === 'brute') {
    ctx.strokeStyle = art.skin; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(-19, 14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(19, 14); ctx.stroke();
    ctx.strokeStyle = '#2c2118'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-6, -27); ctx.quadraticCurveTo(-13, -34, -16, -28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, -27); ctx.quadraticCurveTo(13, -34, 16, -28); ctx.stroke();
  } else if (u.cls === 'spitter') {
    ctx.fillStyle = '#b6ff5e';
    for (const [ox, oy, r] of [[-9, -8, 4.4], [8, -12, 3.6], [0, 2, 3]]) {
      ctx.beginPath(); ctx.arc(ox, oy, r, 0, 6.29); ctx.fill();
    }
    ctx.strokeStyle = '#3a4a22'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, -15, 4, 0.2, Math.PI - 0.2); ctx.stroke(); // maw
  } else if (u.cls === 'wraith') {
    ctx.fillStyle = 'rgba(220,246,255,0.85)';
    ctx.beginPath(); ctx.ellipse(0, -16, 6, 8, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(180,230,255,0.8)'; ctx.lineWidth = 3;
    for (const sx of [-12, 12]) {
      ctx.beginPath(); ctx.moveTo(sx * 0.6, 2);
      ctx.quadraticCurveTo(sx, 12 + Math.sin(S.t / 300 + sx) * 3, sx * 0.8, 22); ctx.stroke();
    }
  } else if (u.cls === 'keeper') {
    // crown of stolen lanterns
    for (let i = -2; i <= 2; i++) lantern(i * 11, -34 - (2 - Math.abs(i)) * 3, 0.62);
    ctx.strokeStyle = '#ffb84d'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(15, 22); ctx.lineTo(19, -18); ctx.stroke();
    lantern(20, -24, 1.05);
  }
  ctx.restore();
  if (hideHp) return;
  // HP bar + glyph badge (unscaled, screen space)
  const bw = 46, bx = cx - bw / 2, by = BY + u.ry * TILE + 3;
  ctx.fillStyle = 'rgba(5,16,20,0.78)'; rr(bx - 1, by - 1, bw + 2, 8, 3); ctx.fill();
  const frac = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#5ec95e' : frac > 0.25 ? '#ffb84d' : '#e4572e';
  if (frac > 0) { rr(bx, by, bw * frac, 6, 3); ctx.fill(); }
  text(u.hp + '', cx, by + 6, 8.5, '#ffffff', 'center', 'bold', 'Verdana, sans-serif');
}
function lantern(x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  const gl = ctx.createRadialGradient(0, 0, 1, 0, 0, 16);
  gl.addColorStop(0, 'rgba(255,205,110,0.8)'); gl.addColorStop(1, 'rgba(255,184,77,0)');
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, 16, 0, 6.29); ctx.fill();
  rr(-5, -7, 10, 13, 2); ctx.fillStyle = '#ffca6a'; ctx.fill();
  ctx.strokeStyle = '#3a2c18'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.restore();
}

// ---------- battle scene ----------
function drawBackdrop() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0d2733'); grad.addColorStop(0.55, '#0a1f28'); grad.addColorStop(1, '#06161d');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // moon + far reeds silhouette
  const mg = ctx.createRadialGradient(1150, 62, 6, 1150, 62, 90);
  mg.addColorStop(0, 'rgba(255,238,200,0.5)'); mg.addColorStop(1, 'rgba(255,238,200,0)');
  ctx.fillStyle = mg; ctx.fillRect(1040, 0, 240, 180);
  ctx.fillStyle = '#f6ead0'; ctx.beginPath(); ctx.arc(1150, 62, 27, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(13,39,51,0.55)'; ctx.beginPath(); ctx.arc(1138, 54, 23, 0, 6.29); ctx.fill();
  // fireflies
  for (let i = 0; i < 46; i++) {
    const fx = (hash(i, 7, 3) * W + Math.sin(S.t / 1600 + i * 2.3) * 22 + W) % W;
    const fy = 40 + hash(i, 11, 5) * 700 + Math.cos(S.t / 1300 + i) * 14;
    const tw = 0.25 + 0.75 * Math.abs(Math.sin(S.t / 700 + i * 1.7));
    ctx.fillStyle = 'rgba(255,205,110,' + 0.5 * tw + ')';
    ctx.beginPath(); ctx.arc(fx, fy, 1.8, 0, 6.29); ctx.fill();
  }
}
function drawTopBar() {
  const g = S.game;
  text('MIRELIGHT COVENANT', 28, 42, 27, PAL.parchment, 'left', 'bold');
  text('a lantern-lit tactics skirmish', 30, 66, 14.5, PAL.faint, 'left', 'italic');
  if (g && S.screen === 'battle') {
    panel(430, 16, 372, 78);
    text(g.mission.name, 448, 44, 19, PAL.amberHi, 'left', 'bold');
    text(g.mission.objective, 448, 68, 14, PAL.dim);
    text('Round ' + g.round + (g.round >= 9 ? '  ·  the tide rises at 11!' : ''), 448, 88, 13.5, g.round >= 9 ? '#ff9a7a' : PAL.faint);
    const foes = L.alive(g, 'enemy').length, heroes = L.alive(g, 'player').length;
    text('Heroes ' + heroes + '  ·  Foes ' + foes, 784, 44, 15, PAL.parchment, 'right', 'bold');
  }
}
function overlays(g, unit) {
  if (!unit || !unit.alive || unit.side !== 'player' || S.busy) return;
  if (!unit.moved) {
    const reach = L.reachable(g, unit).tiles;
    for (const [k, cost] of reach) {
      const [x, y] = k.split(',').map(Number);
      const [px, py] = tileXY(x, y);
      ctx.fillStyle = PAL.move; rr(px + 3, py + 3, TILE - 6, TILE - 6, 8); ctx.fill();
      ctx.strokeStyle = PAL.moveEdge; ctx.lineWidth = 1.3; ctx.stroke();
      text(cost + '', px + TILE - 11, py + 15, 11, 'rgba(220,255,248,0.9)', 'center', 'bold', 'Verdana, sans-serif');
    }
  }
  if (!unit.acted) {
    // Weapon range as a warm wash with a dashed-feel border, drawn over the
    // movement tiles so the overlap (move-then-shoot ground) stays legible.
    for (const t of L.rangeTiles(g, unit)) {
      const [px, py] = tileXY(t.x, t.y);
      ctx.fillStyle = PAL.range; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = PAL.rangeEdge; ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 5]); ctx.strokeRect(px + 3.5, py + 3.5, TILE - 7, TILE - 7); ctx.setLineDash([]);
    }
  }
}
function targetMarkers(g, unit) {
  // Drawn after the units so rings and damage previews are never hidden.
  if (!unit || !unit.alive || unit.side !== 'player' || S.busy || unit.acted) return;
  const pulse = 2.8 + Math.sin(S.t / 180) * 1.1;
  for (const t of L.targetsFor(g, unit)) {
    const [px, py] = tileXY(t.x, t.y);
    ctx.strokeStyle = t.side === 'player' ? '#7dffb0' : '#ff6a4a';
    ctx.lineWidth = pulse;
    rr(px + 4, py + 4, TILE - 8, TILE - 8, 10); ctx.stroke();
    const dmg = L.damagePreview(g, unit, t);
    const label = t.side === 'player'
      ? '+' + Math.min(unit.heal, t.maxHp - t.hp)
      : '\u2212' + dmg + (dmg >= t.hp ? ' \u2620' : '');
    ctx.fillStyle = 'rgba(5,16,20,0.88)'; rr(px + 12, py + TILE - 22, 40, 18, 5); ctx.fill();
    ctx.strokeStyle = t.side === 'player' ? '#7dffb0' : '#ff6a4a'; ctx.lineWidth = 1; ctx.stroke();
    text(label, px + 32, py + TILE - 8, 13, t.side === 'player' ? '#7dffb0' : '#ffb59a', 'center', 'bold', 'Verdana, sans-serif');
  }
}
function drawBattle() {
  const g = S.game;
  ctx.save();
  if (S.shake > 0.2) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
  // board frame
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rr(BX - 8, BY - 8, g.w * TILE + 16, g.h * TILE + 16, 14); ctx.fill();
  drawTerrain(g, 0);
  const a = activeUnit();
  overlays(g, a);
  // cursor
  const [cpx, cpy] = tileXY(S.cursor.x, S.cursor.y);
  ctx.strokeStyle = PAL.amberHi; ctx.lineWidth = 2.6;
  rr(cpx + 2, cpy + 2, TILE - 4, TILE - 4, 9); ctx.stroke();
  // hover path preview
  if (playerTurn() && a && !a.moved && S.hover) {
    const path = L.pathTo(g, a, S.hover.x, S.hover.y);
    if (path) {
      ctx.fillStyle = PAL.amberHi;
      for (const p of path) {
        ctx.beginPath(); ctx.arc(BX + (p.x + 0.5) * TILE, BY + (p.y + 0.5) * TILE, 5, 0, 6.29); ctx.fill();
      }
    }
  }
  // active marker
  if (a && a.alive) {
    const ax = BX + (a.rx + 0.5) * TILE, ay = BY + a.ry * TILE - 8 + Math.sin(S.t / 260) * 3;
    ctx.fillStyle = a.side === 'player' ? PAL.teal : PAL.rust;
    ctx.beginPath(); ctx.moveTo(ax - 9, ay - 11); ctx.lineTo(ax + 9, ay - 11); ctx.lineTo(ax, ay); ctx.closePath(); ctx.fill();
  }
  const sorted = g.units.filter(u => u.alive).sort((p, q) => p.ry - q.ry);
  for (const u of sorted) drawUnit(u);
  targetMarkers(g, a);
  // projectiles
  for (const p of S.projectiles) {
    const k = Math.min(1, (performance.now() - p.t0) / p.dur);
    const x = BX + (p.x0 + (p.x1 - p.x0) * k + 0.5) * TILE;
    const y = BY + (p.y0 + (p.y1 - p.y0) * k + 0.4) * TILE - Math.sin(k * Math.PI) * 42;
    const gl = ctx.createRadialGradient(x, y, 1, x, y, 15);
    gl.addColorStop(0, p.color); gl.addColorStop(1, 'rgba(255,184,77,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, 15, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fff6dd'; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 6.29); ctx.fill();
  }
  // particles + floaters
  for (const p of S.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of S.floaters) {
    const age = (performance.now() - f.t0) / 1100;
    ctx.globalAlpha = Math.max(0, 1 - age);
    text(f.text, BX + (f.x + 0.5) * TILE, BY + f.y * TILE - 16 - age * 42, 24, f.color, 'center', 'bold', 'Verdana, sans-serif');
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawPanel();
  // bottom hint bar
  panel(28, 712, 768, 64);
  text(S.message || '', 46, 738, 16.5, PAL.parchment);
  text('Click blue tile = move · red-ringed foe = attack · green ally = heal · Space = end turn · Arrows + Enter · H help · M sound',
    46, 762, 13.5, PAL.faint);
}
const buttons = [];
function button(id, x, y, w, h, label, enabled, primary) {
  buttons.push({ id, x, y, w, h, enabled });
  const hov = S.mouse && S.mouse.x >= x && S.mouse.x <= x + w && S.mouse.y >= y && S.mouse.y <= y + h;
  rr(x, y, w, h, 9);
  ctx.fillStyle = !enabled ? 'rgba(70,80,84,0.55)'
    : primary ? (hov ? '#ffc46a' : PAL.amber) : (hov ? 'rgba(63,208,192,0.32)' : 'rgba(63,208,192,0.16)');
  ctx.fill();
  ctx.strokeStyle = primary ? '#8a6b3a' : PAL.tealDark; ctx.lineWidth = 1.6; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 6, 16.5, !enabled ? '#9aa5a2' : primary ? '#3a2a10' : PAL.parchment, 'center', 'bold');
}
function drawPanel() {
  const g = S.game;
  panel(PX, BY - 8, PW, 688);
  let y = BY + 26;
  text('TURN ORDER', PX + 22, y, 15, PAL.amber, 'left', 'bold', 'Verdana, sans-serif');
  text('round ' + g.round, PX + PW - 22, y, 13.5, PAL.faint, 'right');
  y += 12;
  // initiative chips: remaining queue, active first
  const order = g.queue.map(id => L.byId(g, id)).filter(u => u && u.alive);
  order.slice(0, 12).forEach((u, i) => {
    const cx = PX + 22 + i * 33.5;
    const isActive = i === 0;
    rr(cx, y, 30, 40, 7);
    ctx.fillStyle = isActive ? (u.side === 'player' ? 'rgba(63,208,192,0.4)' : 'rgba(228,87,46,0.42)') : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = u.side === 'player' ? PAL.teal : PAL.rust;
    ctx.lineWidth = isActive ? 2.6 : 1.2; ctx.stroke();
    text(u.glyph, cx + 15, y + 21, 16, PAL.parchment, 'center', 'bold', 'Verdana, sans-serif');
    text(u.hp + '', cx + 15, y + 35, 10.5, PAL.dim, 'center', 'bold', 'Verdana, sans-serif');
  });
  y += 58;
  const a = activeUnit();
  const focus = (S.inspectId && L.byId(g, S.inspectId)) || a;
  if (focus) {
    const art = CLASS_ART[focus.cls];
    ctx.fillStyle = art.cloak; rr(PX + 22, y, 54, 54, 10); ctx.fill();
    ctx.strokeStyle = focus.side === 'player' ? PAL.teal : PAL.rust; ctx.lineWidth = 2.2; ctx.stroke();
    text(focus.glyph, PX + 49, y + 38, 28, '#ffffff', 'center', 'bold', 'Verdana, sans-serif');
    text(focus.name, PX + 88, y + 24, 21, PAL.parchment, 'left', 'bold');
    text(focus.side === 'player' ? 'Lantern-bearer' : 'Of the blackwater', PX + 88, y + 46, 14, focus.side === 'player' ? PAL.teal : '#ff9a7a', 'left', 'italic');
    y += 68;
    // HP bar
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(PX + 22, y, PW - 44, 15, 6); ctx.fill();
    const frac = Math.max(0, focus.hp / focus.maxHp);
    ctx.fillStyle = frac > 0.5 ? '#5ec95e' : frac > 0.25 ? PAL.amber : PAL.rust;
    if (frac > 0) { rr(PX + 22, y, (PW - 44) * frac, 15, 6); ctx.fill(); }
    text('HP ' + focus.hp + ' / ' + focus.maxHp, PX + PW / 2, y + 12, 12, '#ffffff', 'center', 'bold', 'Verdana, sans-serif');
    y += 34;
    const stats = [
      ['Move', focus.move], ['Range', focus.minRange + '–' + L.effectiveRange(g, focus)],
      ['Damage', focus.dmg], ['Speed', focus.speed],
      ...(focus.heal ? [['Heal', focus.heal]] : []),
      ...(focus.armor ? [['Armour', focus.armor]] : []),
    ];
    stats.forEach(([k, v], i) => {
      const sx = PX + 22 + (i % 3) * 132, sy = y + Math.floor(i / 3) * 30;
      text(k, sx, sy, 13, PAL.faint);
      text(v + '', sx + 62, sy, 16, PAL.parchment, 'left', 'bold', 'Verdana, sans-serif');
    });
    y += Math.ceil(stats.length / 3) * 30 + 6;
    y = wrap(L.CLASSES[focus.cls].desc, PX + 22, y, PW - 44, 19, 14.5, PAL.dim);
    const terr = L.terrainAt(g, focus.x, focus.y);
    text('Standing: ' + terr.name + (terr.defense ? '  (defence ' + (terr.defense > 0 ? '+' : '') + terr.defense + ')' : '')
      + (terr.high && focus.range > 1 ? '  ·  +1 range' : ''), PX + 22, y + 4, 14, PAL.amberHi);
    y += 30;
  }
  if (a && a.side === 'player' && S.game.phase === 'battle') {
    const pips = (done, label) => (done ? '✓ ' : '○ ') + label;
    text(pips(a.moved, 'Move') + '     ' + pips(a.acted, a.heal ? 'Attack / heal' : 'Attack'),
      PX + 22, y, 15.5, PAL.parchment, 'left', 'bold');
    y += 16;
    button('end', PX + 22, y, PW - 44, 46, 'End turn  (Space)', !S.busy, true);
    y += 60;
  } else if (a && a.side === 'enemy') {
    text('☾  ' + a.name + ' is moving…', PX + 22, y + 6, 16.5, '#ff9a7a', 'left', 'italic');
    y += 40;
  }
  // terrain legend
  text('TERRAIN', PX + 22, y + 8, 13, PAL.amber, 'left', 'bold', 'Verdana, sans-serif');
  y += 28;
  const legend = [
    ['#7fa653', 'Reeds — cover, defence +2, slow'],
    ['#767b6c', 'High stone ▲ — +1 range, +2 dmg downhill'],
    ['#1c5560', 'Shallows — slow, defence −1'],
    ['#ffca6a', 'Lantern shrine — heals 4 when you arrive'],
    ['#0d2b3d', 'Deep water & trees — impassable'],
  ];
  for (const [c, label] of legend) {
    ctx.fillStyle = c; rr(PX + 22, y - 11, 15, 15, 3); ctx.fill();
    text(label, PX + 46, y + 1, 13.5, PAL.dim);
    y += 21;
  }
  y += 8;
  text('CHRONICLE', PX + 22, y, 13, PAL.amber, 'left', 'bold', 'Verdana, sans-serif');
  y += 20;
  for (const line of g.log.slice(0, 6)) {
    text('· ' + line, PX + 22, y, 13.5, PAL.faint);
    y += 19;
  }
}

// ---------- other screens ----------
function backdropBattle(mission, dim) {
  const g = L.createGame(mission, SEED);
  for (const u of g.units) { u.rx = u.x; u.ry = u.y; u.bob = u.id; u.flash = 0; }
  drawTerrain(g, dim);
  for (const u of g.units.filter(u => u.alive).sort((p, q) => p.ry - q.ry)) drawUnit(u, 1, true);
  return g;
}
function drawTitle() {
  backdropBattle(2, 0.52);
  panel(252, 96, 776, 560);
  lantern(640, 168, 2.1);
  text('MIRELIGHT', 640, 268, 74, PAL.parchment, 'center', 'bold');
  text('C O V E N A N T', 640, 316, 40, PAL.amber, 'center', 'bold');
  text('Five lantern-bearers. Three haunted crossings. One rising tide.', 640, 352, 18, PAL.dim, 'center', 'italic');
  text('I. The Sunken Causeway   ·   II. Spores over Blackwater   ·   III. The Hollow Keeper',
    640, 382, 15.5, PAL.faint, 'center');
  // party lineup
  const party = ['warden', 'archer', 'mender', 'bulwark', 'scout'];
  party.forEach((cls, i) => {
    const u = { cls, side: 'player', hp: L.CLASSES[cls].hp, maxHp: L.CLASSES[cls].hp, rx: 0, ry: 0, bob: i * 1.3, flash: 0, boss: false };
    ctx.save();
    ctx.translate(400 + i * 120 - (BX + 32), 452 - (BY + 33));
    drawUnit(u, 1.25, true);
    ctx.restore();
    text(L.CLASSES[cls].label.replace('Lantern ', '').replace('Skitter ', ''), 400 + i * 120, 512, 14.5, PAL.parchment, 'center', 'bold');
  });
  button('start', 490, 538, 300, 54, '▶  Begin the crossing', true, true);
  text('or press 1 · 2 · 3 to choose a mission', 640, 622, 14.5, PAL.faint, 'center');
  text('Mouse + keyboard · H for help · M for sound ' + (S.muted ? '(off)' : '(on)'), 640, 646, 14.5, PAL.faint, 'center');
}
function drawBriefing() {
  backdropBattle(S.mission, 0.62);
  const m = L.MISSIONS[S.mission];
  panel(240, 110, 800, 540);
  text('MISSION BRIEFING', 640, 162, 15, PAL.amber, 'center', 'bold', 'Verdana, sans-serif');
  text(m.name, 640, 204, 38, PAL.parchment, 'center', 'bold');
  wrap(m.brief, 320, 248, 640, 25, 17.5, PAL.dim);
  text('Objective: ' + m.objective, 640, 348, 17.5, PAL.amberHi, 'center', 'bold');
  // rosters
  text('THE COVENANT', 340, 396, 14, PAL.teal, 'left', 'bold', 'Verdana, sans-serif');
  m.party.forEach(([cls], i) => {
    const c = L.CLASSES[cls];
    text(c.glyph + '  ' + c.label + ' — HP ' + (c.hp + S.mission * 5) + ', move ' + c.move + ', range ' + c.minRange + '–' + c.range,
      340, 424 + i * 24, 15, PAL.parchment);
  });
  text('THE BLACKWATER', 690, 396, 14, '#ff9a7a', 'left', 'bold', 'Verdana, sans-serif');
  const counts = {};
  for (const [cls] of m.foes) counts[cls] = (counts[cls] || 0) + 1;
  Object.entries(counts).forEach(([cls, n], i) => {
    const c = L.CLASSES[cls];
    text(c.glyph + '  ' + c.label + (n > 1 ? ' × ' + n : '') + ' — HP ' + (c.hp + S.mission * 3),
      690, 424 + i * 24, 15, PAL.parchment);
  });
  if (S.mission > 0) text('Your heroes are veterans now: +' + S.mission * 5 + ' HP, +' + S.mission + ' damage.',
    640, 556, 14.5, PAL.faint, 'center', 'italic');
  button('begin', 490, 574, 300, 52, '⚔  To battle', true, true);
}
function drawLedger() {
  const g = S.game;
  backdropBattle(S.mission, 0.66);
  const won = g.phase === 'victory';
  const campaignDone = won && S.mission === L.MISSIONS.length - 1;
  panel(300, 96, 680, 600);
  lantern(640, 168, 1.7);
  text(campaignDone ? 'THE LIGHTS COME HOME' : won ? 'VICTORY' : 'THE TIDE PREVAILS',
    640, 252, campaignDone ? 40 : 52, won ? PAL.amberHi : '#ff9a7a', 'center', 'bold');
  text(campaignDone
    ? 'Every stolen lantern drifts back to its window. The marsh sleeps.'
    : won ? g.mission.name + ' is clear. The causeway holds another night.'
    : 'The blackwater closes over the last lantern… this time.',
    640, 288, 17, PAL.dim, 'center', 'italic');
  const rows = [
    ['Rounds fought', g.round],
    ['Foes felled', g.stats.kills + ' of ' + (g.stats.kills + L.alive(g, 'enemy').length)],
    ['Heroes standing', L.alive(g, 'player').length + ' of 5'],
    ['Damage dealt', g.stats.dealt],
    ['Damage suffered', g.stats.taken],
    ['Healing given', g.stats.healed],
  ];
  let y = 340;
  for (const [k, v] of rows) {
    text(k, 440, y, 17, PAL.dim);
    text(v + '', 840, y, 18, PAL.parchment, 'right', 'bold', 'Verdana, sans-serif');
    ctx.strokeStyle = 'rgba(255,205,130,0.16)';
    ctx.beginPath(); ctx.moveTo(440, y + 9); ctx.lineTo(840, y + 9); ctx.stroke();
    y += 36;
  }
  if (campaignDone) {
    text('Campaign ledger — damage ' + S.campaign.dealt + ' · healing ' + S.campaign.healed +
      ' · foes felled ' + S.campaign.kills + ' · rounds ' + S.campaign.rounds,
      640, y + 12, 15, PAL.amberHi, 'center', 'bold');
    y += 34;
  }
  if (won && !campaignDone) button('next', 470, y + 18, 340, 52, 'Next mission  ▶', true, true);
  else if (!won) button('retry', 470, y + 18, 340, 52, '↻  Try the crossing again', true, true);
  else button('again', 470, y + 18, 340, 52, '↻  Play the campaign again', true, true);
  text('Enter to continue · Esc for title', 640, y + 96, 14, PAL.faint, 'center');
}
function drawHelp() {
  ctx.fillStyle = 'rgba(4,14,18,0.72)'; ctx.fillRect(0, 0, W, H);
  panel(330, 130, 620, 520);
  text('HOW TO PLAY', 640, 186, 30, PAL.parchment, 'center', 'bold');
  const lines = [
    'Heroes and foes act in initiative order (top-right bar).',
    'On a hero\'s turn: move once on the blue tiles, and attack',
    'or heal once — in either order. Then End turn (Space).',
    '',
    'Red tiles = weapon range. A red ring + number previews',
    'damage; ☠ means the blow would fell that foe. Archers',
    'cannot shoot adjacent tiles; high stone ▲ adds +1 range',
    'and +2 damage downhill. Reeds give cover (+2 defence),',
    'shallows expose you (−1), shrines heal 4 on arrival.',
    '',
    'Mouse: click to move / attack / inspect.',
    'Keys: Arrows or WASD move the cursor, Enter confirms,',
    'Space ends the turn, H help, M mute, Esc title.',
    '',
    'From round 11 the tide rises: everyone loses 2 HP a round.',
    'Defeat every foe to win. Lose every hero and the marsh wins.',
  ];
  lines.forEach((line, i) => text(line, 640, 232 + i * 26, 16.5, PAL.dim, 'center'));
  button('closehelp', 540, 588, 200, 44, 'Close  (H)', true, true);
}

// ---------- input ----------
function canvasPos(ev) {
  const r = cv.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * W / r.width, y: (ev.clientY - r.top) * H / r.height };
}
function tileAtPos(p) {
  const x = Math.floor((p.x - BX) / TILE), y = Math.floor((p.y - BY) / TILE);
  if (!S.game || x < 0 || y < 0 || x >= S.game.w || y >= S.game.h) return null;
  return { x, y };
}
function pressButton(id) {
  sfx.click();
  if (id === 'start') { S.mission = 0; S.campaign = { dealt: 0, taken: 0, healed: 0, kills: 0, losses: 0, rounds: 0 }; S.screen = 'briefing'; }
  else if (id === 'begin') newBattle(S.mission);
  else if (id === 'end') { if (playerTurn()) afterActivation(); }
  else if (id === 'next') { S.mission++; S.screen = 'briefing'; }
  else if (id === 'retry') S.screen = 'briefing';
  else if (id === 'again') { S.mission = 0; S.campaign = { dealt: 0, taken: 0, healed: 0, kills: 0, losses: 0, rounds: 0 }; S.screen = 'briefing'; }
  else if (id === 'closehelp') S.help = false;
}
function confirmTile(t) {
  if (!playerTurn() || !t) return;
  const g = S.game, a = activeUnit();
  S.cursor = t;
  const occ = L.unitAt(g, t.x, t.y);
  if (occ) S.inspectId = occ.id;
  if (occ && occ.id !== a.id && !a.acted && L.targetsFor(g, a).some(u => u.id === occ.id)) {
    strike(a, occ, () => { if (finishIfEnded()) return; if (a.moved) afterActivation(); });
    return;
  }
  if (!a.moved && !occ) {
    const path = L.pathTo(g, a, t.x, t.y);
    if (path) {
      const res = L.applyMove(g, a, t.x, t.y);
      S.message = g.log[0] || S.message;
      animatePath(a, path, () => {
        if (res.healed) { sfx.shrine(); addFloater(a, '+' + res.healed, PAL.teal); }
        if (a.acted) afterActivation();
      });
      return;
    }
  }
  if (occ && occ.id === a.id && a.moved && a.acted) afterActivation();
}
cv.addEventListener('pointermove', (ev) => {
  S.mouse = canvasPos(ev);
  S.hover = tileAtPos(S.mouse);
  if (S.hover && S.screen === 'battle') S.cursor = S.hover;
});
cv.addEventListener('pointerdown', (ev) => {
  audio();
  const p = canvasPos(ev);
  for (const b of buttons) {
    if (b.enabled && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { pressButton(b.id); return; }
  }
  if (S.help) return;
  if (S.screen === 'battle') confirmTile(tileAtPos(p));
});
window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) ev.preventDefault();
  audio();
  if (k === 'm') { S.muted = !S.muted; return; }
  if (k === 'h') { S.help = !S.help; return; }
  if (S.help) return;
  if (k === 'escape') { S.screen = 'title'; S.busy = false; return; }
  if (S.screen === 'title') {
    if (k === 'enter' || k === ' ') pressButton('start');
    if (['1', '2', '3'].includes(k)) {
      S.mission = parseInt(k, 10) - 1;
      S.campaign = { dealt: 0, taken: 0, healed: 0, kills: 0, losses: 0, rounds: 0 };
      S.screen = 'briefing';
    }
    return;
  }
  if (S.screen === 'briefing') { if (k === 'enter' || k === ' ') pressButton('begin'); return; }
  if (S.screen === 'ledger') {
    if (k === 'enter' || k === ' ') {
      const won = S.game.phase === 'victory';
      pressButton(won && S.mission < 2 ? 'next' : won ? 'again' : 'retry');
    }
    return;
  }
  if (S.screen === 'battle') {
    const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
    if (moves[k]) {
      S.cursor.x = Math.max(0, Math.min(S.game.w - 1, S.cursor.x + moves[k][0]));
      S.cursor.y = Math.max(0, Math.min(S.game.h - 1, S.cursor.y + moves[k][1]));
      const occ = L.unitAt(S.game, S.cursor.x, S.cursor.y);
      if (occ) S.inspectId = occ.id;
    } else if (k === 'enter') confirmTile({ ...S.cursor });
    else if (k === ' ') { if (playerTurn()) { sfx.turn(); afterActivation(); } }
  }
});

// ---------- staged states for screenshots (?stage=title|battle|late|victory) ----------
function place(cls, side, x, y, hp, nth) {
  const list = S.game.units.filter(u => u.cls === cls && u.side === side);
  const u = list[nth || 0];
  if (!u) return null;
  u.x = x; u.y = y; u.rx = x; u.ry = y;
  if (hp != null) u.hp = hp;
  u.moved = false; u.acted = false; u.alive = true;
  return u;
}
function stageBattle() {
  newBattle(0, SEED);
  const g = S.game;
  place('warden', 'player', 5, 4, 22);
  const archer = place('archer', 'player', 4, 2, 20);
  place('mender', 'player', 3, 6, 19);
  place('bulwark', 'player', 5, 5, 34);
  place('scout', 'player', 6, 7, 15);
  const husk = place('husk', 'enemy', 7, 3, 13, 0);
  place('husk', 'enemy', 8, 5, 24, 1);
  place('husk', 'enemy', 9, 6, 9, 2);
  place('spitter', 'enemy', 9, 2, 17, 0);
  place('spitter', 'enemy', 10, 6, 12, 1);
  place('wraith', 'enemy', 8, 7, 18);
  g.round = 3;
  g.log = ['Warden hits Silt Husk for 8', 'Skitter Scout moves to 6,7', '— Round 3 —', 'Spore Spitter hits Bulwark for 3'];
  const order = ['archer', 'wraith', 'warden', 'spitter', 'scout', 'husk', 'mender', 'bulwark', 'husk', 'spitter', 'husk'];
  const used = new Set(); g.queue = [];
  for (const cls of order) {
    const u = g.units.find(v => v.cls === cls && v.alive && !used.has(v.id));
    if (u) { used.add(u.id); g.queue.push(u.id); }
  }
  g.activeId = archer.id;
  S.inspectId = archer.id;
  S.cursor = { x: husk.x, y: husk.y };
  S.hover = null; S.busy = false; S.screen = 'battle';
  S.message = 'Reed Archer on reed cover — blue tiles move, the red ring is her shot.';
}
function stageLate() {
  newBattle(2, SEED);
  const g = S.game;
  const warden = place('warden', 'player', 7, 4, 31);
  place('archer', 'player', 3, 6, 18);
  place('mender', 'player', 5, 4, 22);
  place('bulwark', 'player', 6, 5, 27);
  place('scout', 'player', 7, 7, 13);
  const keeper = place('keeper', 'enemy', 8, 4, 19);
  place('brute', 'enemy', 8, 2, 14, 0);
  place('brute', 'enemy', 9, 6, 30, 1);
  place('spitter', 'enemy', 11, 1, 17, 0);
  place('spitter', 'enemy', 11, 7, 8, 1);
  place('wraith', 'enemy', 9, 7, 11);
  place('shaman', 'enemy', 10, 4, 24);
  g.round = 6;
  g.log = ['Lantern Mender mends Warden for 11', 'The Hollow Keeper hits Bulwark for 6', '— Round 6 —'];
  const order = ['warden', 'keeper', 'scout', 'shaman', 'archer', 'brute', 'mender', 'wraith', 'bulwark', 'spitter'];
  const seen = new Set();
  g.queue = [];
  for (const cls of order) for (const u of g.units) {
    if (u.cls === cls && u.alive && !seen.has(u.id)) { seen.add(u.id); g.queue.push(u.id); }
  }
  g.activeId = warden.id;
  S.inspectId = keeper.id;
  S.cursor = { x: keeper.x, y: keeper.y };
  S.hover = null; S.busy = false; S.screen = 'battle';
  S.message = 'The Hollow Keeper is bleeding lantern-light. Finish it.';
}
function stageVictory() {
  newBattle(2, SEED);
  const g = S.game;
  for (const e of L.alive(g, 'enemy')) { e.hp = 0; e.alive = false; }
  g.phase = 'victory'; g.round = 8;
  g.stats = { dealt: 214, taken: 96, healed: 58, kills: 7, losses: 0 };
  S.campaign = { dealt: 512, taken: 231, healed: 121, kills: 20, losses: 1, rounds: 21 };
  S.busy = false; S.screen = 'ledger';
}
if (STAGE === 'battle') stageBattle();
else if (STAGE === 'late') stageLate();
else if (STAGE === 'victory') stageVictory();
else if (STAGE === 'briefing') { S.mission = 1; S.screen = 'briefing'; }
else S.screen = 'title';

// ---------- main loop ----------
function frame(now) {
  S.t = now;
  buttons.length = 0;
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const k = Math.min(1, (now - tw.t0) / tw.dur);
    tw.fn(k * (2 - k));
    if (k >= 1) { tweens.splice(i, 1); tw.done && tw.done(); }
  }
  for (let i = S.projectiles.length - 1; i >= 0; i--) {
    if (now - S.projectiles[i].t0 >= S.projectiles[i].dur) {
      const p = S.projectiles.splice(i, 1)[0];
      p.done && p.done();
    }
  }
  for (const p of S.particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.life -= 0.022; }
  S.particles = S.particles.filter(p => p.life > 0);
  S.floaters = S.floaters.filter(f => now - f.t0 < 1150);
  if (S.game) for (const u of S.game.units) u.flash = Math.max(0, (u.flash || 0) - 0.04);
  S.shake *= 0.86;

  drawBackdrop();
  if (S.screen === 'title') { drawTitle(); }
  else if (S.screen === 'briefing') { drawBriefing(); }
  else if (S.screen === 'ledger') { drawLedger(); }
  else { drawTopBar(); drawBattle(); }
  if (S.screen !== 'battle') drawTopBarTitleOnly();
  if (S.help) drawHelp();
  requestAnimationFrame(frame);
}
function drawTopBarTitleOnly() {
  if (S.screen === 'battle') return;
  text('MIRELIGHT COVENANT', 28, 42, 24, 'rgba(243,229,195,0.92)', 'left', 'bold');
  text('turn-based tactics in a haunted marsh', 30, 64, 14, PAL.faint, 'left', 'italic');
}
requestAnimationFrame(frame);
