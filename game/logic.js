// Mirelight Covenant — pure tactics logic (browser + Node tests share this).
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MireLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const key = (x, y) => x + ',' + y;
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Terrain legend used by the mission maps below.
  // . marsh grass   r reed cover   ^ weathered stone (high ground)
  // ~ shallow water # deep water (impassable)  * lantern shrine   T drowned tree (cover, impassable)
  const TERRAIN = {
    '.': { name: 'Marsh grass', cost: 1, defense: 0, passable: true },
    'r': { name: 'Reed cover', cost: 2, defense: 2, passable: true },
    '^': { name: 'High stone', cost: 2, defense: 1, high: true, passable: true },
    '~': { name: 'Shallows', cost: 2, defense: -1, passable: true },
    '#': { name: 'Deep water', cost: 99, defense: 0, passable: false },
    '*': { name: 'Lantern shrine', cost: 1, defense: 1, shrine: true, passable: true },
    'T': { name: 'Drowned tree', cost: 99, defense: 0, passable: false },
  };

  const CLASSES = {
    warden:  { label: 'Warden',        glyph: 'W', hp: 30, move: 4, range: 1, minRange: 1, dmg: 9,  speed: 7,  heal: 0, desc: 'Lantern-blade melee. Steady, brave, first into the reeds.' },
    archer:  { label: 'Reed Archer',   glyph: 'A', hp: 20, move: 4, range: 4, minRange: 2, dmg: 7,  speed: 9,  heal: 0, desc: 'Long bow. Deadly from high stone, helpless up close.' },
    mender:  { label: 'Lantern Mender',glyph: 'M', hp: 19, move: 4, range: 3, minRange: 1, dmg: 4,  speed: 8,  heal: 11, desc: 'Heals allies for 11, or singes a foe with lantern-fire.' },
    bulwark: { label: 'Bulwark',       glyph: 'B', hp: 42, move: 3, range: 1, minRange: 1, dmg: 7,  speed: 4,  heal: 0, armor: 2, desc: 'A walking causeway gate. Armour shrugs off 2 damage.' },
    scout:   { label: 'Skitter Scout', glyph: 'S', hp: 21, move: 6, range: 2, minRange: 1, dmg: 6,  speed: 12, heal: 0, desc: 'Fastest feet in the marsh. Strikes, then slips away.' },
    husk:    { label: 'Silt Husk',     glyph: 'h', hp: 24, move: 3, range: 1, minRange: 1, dmg: 7,  speed: 5,  heal: 0, desc: 'Mud given a grudge.' },
    spitter: { label: 'Spore Spitter', glyph: 'p', hp: 17, move: 3, range: 3, minRange: 2, dmg: 6,  speed: 6,  heal: 0, desc: 'Lobs burning spores over the water.' },
    wraith:  { label: 'Mire Wraith',   glyph: 'w', hp: 18, move: 6, range: 1, minRange: 1, dmg: 8,  speed: 11, heal: 0, desc: 'It crosses the shallows without a ripple.' },
    shaman:  { label: 'Spore Shaman',  glyph: 's', hp: 19, move: 3, range: 3, minRange: 1, dmg: 5,  speed: 6,  heal: 8, desc: 'Mends the husks and curses the living.' },
    brute:   { label: 'Drowned Brute', glyph: 'D', hp: 34, move: 3, range: 1, minRange: 1, dmg: 10, speed: 4,  heal: 0, armor: 1, desc: 'A bell-tower of a corpse, still tolling.' },
    keeper:  { label: 'The Hollow Keeper', glyph: 'K', hp: 44, move: 4, range: 3, minRange: 1, dmg: 9, speed: 8, heal: 0, armor: 1, boss: true, desc: 'It keeps every light the marsh has ever swallowed.' },
  };

  const MISSIONS = [
    {
      name: 'I. The Sunken Causeway',
      brief: 'Husks have dammed the causeway with silt and spite. Clear the crossing before the tide bell tolls. Reed cover blunts blows; high stone extends a bow.',
      objective: 'Defeat every enemy on the causeway.',
      map: [
        '....r....#..',
        '..T..~~..r..',
        '....r~~.^...',
        '.r...~~..T..',
        '...*....r...',
        '..^..~~.....',
        '....r~~..r..',
        '.T...~~..^..',
        '....r....#..',
      ],
      party: [['warden',1,4],['archer',0,2],['mender',0,6],['bulwark',1,5],['scout',2,7]],
      foes: [['husk',9,2],['husk',10,5],['spitter',11,3],['wraith',8,7],['husk',10,7],['spitter',11,6]],
    },
    {
      name: 'II. Spores over Blackwater',
      brief: 'A spore shaman is raising the drowned faster than the lanterns can bless them. Cross the blackwater, break the circle, mind the spitters on the stones.',
      objective: 'Defeat the shaman and its whole circle.',
      map: [
        '..r..##...^.',
        '....r##.r...',
        '.^...##..T..',
        '...~~....r..',
        '.r.~~.*..~~.',
        '...~~....~~.',
        '..T..##.r...',
        '....r##...^.',
        '.r...##..r..',
      ],
      party: [['warden',1,4],['archer',0,1],['mender',0,7],['bulwark',2,5],['scout',1,2]],
      foes: [['shaman',10,4],['spitter',11,1],['spitter',11,7],['husk',8,3],['husk',8,6],['wraith',8,2],['wraith',9,7]],
    },
    {
      name: 'III. The Hollow Keeper',
      brief: 'At the marsh-heart the Keeper hoards a century of stolen lantern-light. Take the shrine, hold the stones, and put every light back where it belongs.',
      objective: 'Defeat the Hollow Keeper and its court.',
      map: [
        '.r...^^...r.',
        '...T....T...',
        '..r..~~..r..',
        '.^..~~~~..^.',
        '....~**~....',
        '.r..~~~~..r.',
        '..^..~~..^..',
        '...T....T...',
        '.r...^^...r.',
      ],
      party: [['warden',1,4],['archer',0,2],['mender',0,6],['bulwark',2,4],['scout',1,7]],
      foes: [['keeper',10,4],['brute',9,2],['brute',9,6],['spitter',11,1],['spitter',11,7],['wraith',8,4],['shaman',11,4]],
    },
  ];

  let nextId = 1;
  function makeUnit(cls, side, x, y, rng) {
    const c = CLASSES[cls];
    return {
      id: nextId++, cls, side, x, y,
      name: c.label, glyph: c.glyph,
      hp: c.hp, maxHp: c.hp, move: c.move, range: c.range, minRange: c.minRange,
      dmg: c.dmg, speed: c.speed, heal: c.heal, armor: c.armor || 0, boss: !!c.boss,
      initiative: c.speed * 10 + Math.floor(rng() * 9),
      moved: false, acted: false, alive: true,
    };
  }

  function createGame(missionIndex, seed) {
    const m = MISSIONS[clamp(missionIndex, 0, MISSIONS.length - 1)];
    const rng = mulberry32(seed || 12345);
    nextId = 1;
    const units = [];
    for (const [cls, x, y] of m.party) {
      const u = makeUnit(cls, 'player', x, y, rng);
      // The covenant hardens as it goes: +5 HP and +1 damage per mission cleared.
      u.hp += missionIndex * 5; u.maxHp += missionIndex * 5; u.dmg += missionIndex;
      units.push(u);
    }
    for (const [cls, x, y] of m.foes) {
      const u = makeUnit(cls, 'enemy', x, y, rng);
      u.hp += missionIndex * 3; u.maxHp += missionIndex * 3; // deeper marsh, tougher dead
      units.push(u);
    }
    const g = {
      missionIndex, mission: m, seed: seed || 12345,
      w: m.map[0].length, h: m.map.length, map: m.map.slice(),
      units, round: 1, queue: [], activeId: null,
      phase: 'battle', // battle | victory | defeat
      log: [], stats: { dealt: 0, taken: 0, healed: 0, kills: 0, losses: 0 },
      rngState: (seed || 12345) >>> 0,
    };
    startRound(g);
    return g;
  }

  function rand(g) { // deterministic stream stored on the game
    g.rngState = (g.rngState + 0x6D2B79F5) | 0;
    let t = Math.imul(g.rngState ^ (g.rngState >>> 15), 1 | g.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  const terrainAt = (g, x, y) => TERRAIN[g.map[y][x]] || TERRAIN['.'];
  const unitAt = (g, x, y) => g.units.find((u) => u.alive && u.x === x && u.y === y) || null;
  const byId = (g, id) => g.units.find((u) => u.id === id) || null;
  const active = (g) => byId(g, g.activeId);
  const alive = (g, side) => g.units.filter((u) => u.alive && u.side === side);

  function startRound(g) {
    for (const u of g.units) { u.moved = false; u.acted = false; }
    g.queue = g.units.filter((u) => u.alive)
      .sort((a, b) => b.initiative - a.initiative || a.id - b.id)
      .map((u) => u.id);
    g.activeId = g.queue[0] || null;
  }

  // Dijkstra over terrain costs; occupied tiles block passage and landing.
  function reachable(g, unit) {
    const best = new Map(); const prev = new Map();
    const start = key(unit.x, unit.y);
    best.set(start, 0);
    const open = [{ x: unit.x, y: unit.y, c: 0 }];
    while (open.length) {
      open.sort((a, b) => a.c - b.c);
      const cur = open.shift();
      if (cur.c > best.get(key(cur.x, cur.y))) continue;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
        const t = terrainAt(g, nx, ny);
        if (!t.passable) continue;
        const occ = unitAt(g, nx, ny);
        if (occ && occ.id !== unit.id) continue;
        const nc = cur.c + t.cost;
        if (nc > unit.move) continue;
        const k = key(nx, ny);
        if (best.has(k) && best.get(k) <= nc) continue;
        best.set(k, nc); prev.set(k, key(cur.x, cur.y));
        open.push({ x: nx, y: ny, c: nc });
      }
    }
    best.delete(start);
    return { tiles: best, prev };
  }

  function pathTo(g, unit, tx, ty) {
    const { tiles, prev } = reachable(g, unit);
    const goal = key(tx, ty);
    if (!tiles.has(goal)) return null;
    const path = [];
    let k = goal;
    while (k !== key(unit.x, unit.y)) {
      const [x, y] = k.split(',').map(Number);
      path.unshift({ x, y });
      k = prev.get(k);
      if (!k) return null;
    }
    return path;
  }

  function effectiveRange(g, unit) {
    // High stone stretches a ranged weapon by one tile.
    const bonus = unit.range > 1 && terrainAt(g, unit.x, unit.y).high ? 1 : 0;
    return unit.range + bonus;
  }

  function rangeTiles(g, unit) {
    const out = [];
    const r = effectiveRange(g, unit);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const d = Math.abs(x - unit.x) + Math.abs(y - unit.y);
      if (d >= unit.minRange && d <= r) out.push({ x, y });
    }
    return out;
  }

  function damagePreview(g, attacker, defender) {
    const highBonus = terrainAt(g, attacker.x, attacker.y).high && !terrainAt(g, defender.x, defender.y).high ? 2 : 0;
    const cover = terrainAt(g, defender.x, defender.y).defense;
    return Math.max(1, attacker.dmg + highBonus - cover - (defender.armor || 0));
  }

  function targetsFor(g, unit) {
    const r = effectiveRange(g, unit);
    return g.units.filter((u) => {
      if (!u.alive || u.id === unit.id) return false;
      const d = dist(unit, u);
      if (d < unit.minRange || d > r) return false;
      if (u.side !== unit.side) return true;
      return unit.heal > 0 && u.hp < u.maxHp; // allies only as heal targets
    });
  }

  function checkEnd(g) {
    if (alive(g, 'enemy').length === 0) g.phase = 'victory';
    else if (alive(g, 'player').length === 0) g.phase = 'defeat';
    return g.phase !== 'battle';
  }

  function applyMove(g, unit, tx, ty) {
    if (g.phase !== 'battle' || unit.moved || !unit.alive) return { ok: false, why: 'cannot move' };
    const path = pathTo(g, unit, tx, ty);
    if (!path) return { ok: false, why: 'unreachable' };
    unit.x = tx; unit.y = ty; unit.moved = true;
    const shrine = terrainAt(g, tx, ty).shrine;
    let healed = 0;
    if (shrine && unit.hp < unit.maxHp) {
      healed = Math.min(4, unit.maxHp - unit.hp);
      unit.hp += healed;
      if (unit.side === 'player') g.stats.healed += healed;
    }
    g.log.unshift(unit.name + ' moves to ' + tx + ',' + ty + (healed ? ' — shrine restores ' + healed : ''));
    return { ok: true, path, healed };
  }

  function applyAction(g, unit, target) {
    if (g.phase !== 'battle' || unit.acted || !unit.alive || !target.alive) return { ok: false, why: 'cannot act' };
    const d = dist(unit, target);
    if (d < unit.minRange || d > effectiveRange(g, unit)) return { ok: false, why: 'out of range' };
    unit.acted = true;
    if (target.side === unit.side) {
      if (!unit.heal) return { ok: false, why: 'no heal' };
      const healed = Math.min(unit.heal, target.maxHp - target.hp);
      target.hp += healed;
      if (unit.side === 'player') g.stats.healed += healed;
      g.log.unshift(unit.name + ' mends ' + target.name + ' for ' + healed);
      return { ok: true, kind: 'heal', amount: healed, killed: false };
    }
    // Small deterministic variance: -1, 0 or +1.
    const variance = Math.floor(rand(g) * 3) - 1;
    const amount = Math.max(1, damagePreview(g, unit, target) + variance);
    target.hp -= amount;
    if (unit.side === 'player') g.stats.dealt += amount;
    if (target.side === 'player') g.stats.taken += amount;
    let killed = false;
    if (target.hp <= 0) {
      target.hp = 0; target.alive = false; killed = true;
      g.queue = g.queue.filter((id) => id !== target.id);
      if (target.side === 'enemy') g.stats.kills++;
      if (target.side === 'player') g.stats.losses++;
      g.log.unshift(unit.name + ' fells ' + target.name + ' (' + amount + ')');
    } else {
      g.log.unshift(unit.name + ' hits ' + target.name + ' for ' + amount);
    }
    checkEnd(g);
    return { ok: true, kind: 'attack', amount, killed };
  }

  function endActivation(g) {
    if (checkEnd(g)) return active(g);
    g.queue = g.queue.filter((id) => id !== g.activeId);
    if (g.queue.length === 0) {
      g.round++;
      // The tide does not wait: from round 11 the rising blackwater gnaws
      // at everyone still standing, so no battle can stall forever.
      if (g.round >= 11) {
        for (const u of g.units) if (u.alive) {
          u.hp -= 2;
          if (u.hp <= 0) { u.hp = 0; u.alive = false; }
        }
        g.log.unshift('The tide rises — every soul loses 2 HP.');
        if (checkEnd(g)) return active(g);
      }
      startRound(g);
      g.log.unshift('— Round ' + g.round + ' —');
    } else {
      g.activeId = g.queue[0];
    }
    return active(g);
  }

  // Enemy / autopilot brain: heal a wounded ally, else take the best shot
  // reachable after moving, else advance toward the nearest foe (preferring
  // cover and high ground, avoiding shallows).
  function planTurn(g, unit) {
    const foes = alive(g, unit.side === 'player' ? 'enemy' : 'player');
    if (!foes.length) return { moveTo: null, targetId: null };
    const spots = [{ x: unit.x, y: unit.y }];
    if (!unit.moved) for (const k of reachable(g, unit).tiles.keys()) {
      const [x, y] = k.split(',').map(Number); spots.push({ x, y });
    }
    let best = null;
    for (const s of spots) {
      const ghost = Object.assign({}, unit, { x: s.x, y: s.y });
      const t = terrainAt(g, s.x, s.y);
      let score = t.defense * 2 + (t.high ? 3 : 0) + (t.shrine && unit.hp < unit.maxHp ? 5 : 0);
      const nearest = Math.min(...foes.map((f) => dist(s, f)));
      score -= nearest * 1.6;
      // Danger: a threat map — every foe that could step into range and
      // hit this tile next activation makes it less attractive, most of
      // all for healers, bosses and anyone already bleeding.
      let threat = 0;
      for (const f of foes) {
        const reach = f.move + f.range;
        if (dist(s, f) <= reach) threat += Math.max(1, f.dmg - t.defense - (unit.armor || 0));
      }
      const frailty = unit.hp <= 12 ? 1.5 : unit.heal ? 1.15 : unit.boss ? 0.7 : 0.9;
      score -= threat * 0.26 * frailty;
      const adjacent = foes.filter((f) => dist(s, f) === 1).length;
      if (unit.hp <= 12) score -= adjacent * 6;
      let target = null;
      if (!unit.acted) {
        const cands = targetsFor(g, ghost);
        for (const c of cands) {
          let value;
          if (c.side === unit.side) value = Math.min(unit.heal, c.maxHp - c.hp) * 2.2;
          else {
            const dmg = damagePreview(g, ghost, c);
            value = dmg * 3 + (dmg >= c.hp ? 60 : 0) + (c.heal ? 8 : 0) + (c.maxHp - c.hp) * 0.4;
          }
          if (!target || value > target.value) target = { id: c.id, value };
        }
        if (target) score += target.value;
      }
      if (!best || score > best.score) best = { score, moveTo: (s.x === unit.x && s.y === unit.y) ? null : s, targetId: target ? target.id : null };
    }
    return best || { moveTo: null, targetId: null };
  }

  function takeAiTurn(g, unit) {
    const plan = planTurn(g, unit);
    const events = [];
    if (plan.moveTo) events.push(Object.assign({ type: 'move' }, applyMove(g, unit, plan.moveTo.x, plan.moveTo.y)));
    if (plan.targetId && g.phase === 'battle') {
      const t = byId(g, plan.targetId);
      if (t && t.alive) events.push(Object.assign({ type: 'action', targetId: t.id }, applyAction(g, unit, t)));
    }
    return events;
  }

  // Full autopilot battle for tests: both sides use planTurn.
  function simulate(missionIndex, seed, maxActivations) {
    const g = createGame(missionIndex, seed);
    let steps = 0;
    const cap = maxActivations || 600;
    while (g.phase === 'battle' && steps < cap) {
      const u = active(g);
      if (!u || !u.alive) { endActivation(g); steps++; continue; }
      takeAiTurn(g, u);
      endActivation(g);
      steps++;
    }
    return { game: g, steps, finished: g.phase !== 'battle' };
  }

  return {
    mulberry32, TERRAIN, CLASSES, MISSIONS,
    createGame, terrainAt, unitAt, byId, active, alive,
    reachable, pathTo, effectiveRange, rangeTiles, damagePreview, targetsFor,
    applyMove, applyAction, endActivation, planTurn, takeAiTurn, simulate, checkEnd, dist,
  };
});
