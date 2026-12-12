// The Lantern Keeper's Hedge — an original maze game in five gardens.
// You are the keeper who lights the hedge mazes at dusk. Find every golden
// key, fill in your map as you explore (it only shows where you have been),
// gather fallen stars, dodge the moth wardens and the thorn beds, and reach
// the marked EXIT gate. Every run is timed and every step is counted.
//
// Controls: WASD / arrow keys to walk, mouse click to pathfind-walk there,
// Shift to hurry, P pause, R restart garden, M mute, 1/2/3 difficulty.
// Static files only, no network, procedural art and procedural sound.

import { generateGarden, bfsPath, mulberry32, tileHash } from './maze.js';
import { GardenAudio } from './audio.js';

const W = 1280, H = 800;
const TOP = 62;                 // top bar height
const VIEW_W = 918;             // maze viewport width; sidebar takes the rest
const TILE = 46;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = new GardenAudio();

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');           // title | play | ember | victory
const SEED = Number(params.get('seed') || 20261212);

// Five gardens, each its own hour of the evening and its own palette.
const GARDENS = [
  { name: 'I · The Dusk Hedge', sub: 'first light, first key', cols: 9, rows: 7,
    keys: 1, stars: 5, thorns: 3, lanterns: 1, hearts: 0, wardens: 1, braid: 5,
    pal: { bg: '#10231c', floorA: '#2e4a3a', floorB: '#27402f', moss: '#3d6b4a',
           wallDark: '#123527', wallMid: '#1d5c3d', wallLight: '#2f8a57',
           flower: '#ffd166', flower2: '#ff8fab', accent: '#ffd166', fog: '6,18,13' } },
  { name: 'II · Rosewater Flood', sub: 'the paths run pink and blue', cols: 11, rows: 8,
    keys: 1, stars: 6, thorns: 5, lanterns: 1, hearts: 1, wardens: 2, braid: 7,
    pal: { bg: '#1b1d33', floorA: '#33406b', floorB: '#2b3760', moss: '#3f6d8e',
           wallDark: '#2c2145', wallMid: '#4a2f63', wallLight: '#7a4a8c',
           flower: '#ff9ecb', flower2: '#8be9fd', accent: '#ff9ecb', fog: '10,10,28' } },
  { name: 'III · The Ember Conservatory', sub: 'warm glass, warmer thorns', cols: 13, rows: 9,
    keys: 2, stars: 7, thorns: 7, lanterns: 2, hearts: 1, wardens: 3, braid: 9,
    pal: { bg: '#26140d', floorA: '#54331f', floorB: '#482a1a', moss: '#7a4a26',
           wallDark: '#3a1c10', wallMid: '#6e3418', wallLight: '#a85a24',
           flower: '#ffb347', flower2: '#ff6b4a', accent: '#ffb347', fog: '24,10,5' } },
  { name: 'IV · Moonlit Topiary', sub: 'silver hedges, quiet wings', cols: 15, rows: 10,
    keys: 2, stars: 8, thorns: 9, lanterns: 2, hearts: 1, wardens: 4, braid: 11,
    pal: { bg: '#0d1526', floorA: '#27355c', floorB: '#212e4f', moss: '#33507e',
           wallDark: '#16264a', wallMid: '#24457e', wallLight: '#3d6fb4',
           flower: '#cfe6ff', flower2: '#9ecbff', accent: '#cfe6ff', fog: '5,9,22' } },
  { name: 'V · The Dawn Gate', sub: 'the last hedge before morning', cols: 17, rows: 12,
    keys: 2, stars: 9, thorns: 11, lanterns: 2, hearts: 2, wardens: 5, braid: 14,
    pal: { bg: '#2b1d20', floorA: '#5c4038', floorB: '#50362f', moss: '#7d5a3a',
           wallDark: '#2e3320', wallMid: '#4c5c2a', wallLight: '#7d9b45',
           flower: '#ffd9a0', flower2: '#ff9e7d', accent: '#ffd9a0', fog: '26,14,12' } },
];

const DIFFICULTIES = [
  { id: 'gentle', name: 'Gentle Dusk', hearts: 5, wardenSpeed: 1.35, light: 5.6,
    blurb: '5 hearts · slow wardens · wide lantern light' },
  { id: 'keeper', name: "Keeper's Round", hearts: 3, wardenSpeed: 1.85, light: 4.7,
    blurb: '3 hearts · brisk wardens · honest light' },
  { id: 'nightfall', name: 'Nightfall', hearts: 2, wardenSpeed: 2.4, light: 3.8,
    blurb: '2 hearts · fast wardens · a candle, almost' },
];

const game = {
  state: 'title',            // title | playing | paused | complete | victory | gameover
  difficulty: 1,
  level: 0,
  garden: null,
  player: null,
  wardens: [],
  explored: new Set(),
  keysHeld: 0, starsGot: 0, hearts: 3,
  time: 0, steps: 0, levelTime: 0, levelSteps: 0,
  totals: { time: 0, steps: 0, stars: 0, starsMax: 0 },
  lightBoost: 0,
  message: '', messageUntil: 0,
  particles: [], floaters: [],
  buttons: [],
  mouse: { x: 0, y: 0 },
  t: 0,
  shake: 0,
  lastTile: '',
};

function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function say(text, seconds = 2.6) {
  game.message = text;
  game.messageUntil = game.t + seconds;
  statusEl.textContent = text;
}

function startLevel(index, keepTotals = true) {
  const cfg = GARDENS[index];
  const diff = DIFFICULTIES[game.difficulty];
  game.level = index;
  game.garden = generateGarden(cfg.cols, cfg.rows, SEED + index * 7919, cfg);
  const g = game.garden;
  game.player = {
    x: g.start.x + 0.5, y: g.start.y + 0.5,
    vx: 0, vy: 0, face: 1, moving: false, walkPhase: 0,
    invulnUntil: 0, path: null, pathIdx: 0,
  };
  game.wardens = g.wardenSpawns.map((s, i) => ({
    x: s.x + 0.5, y: s.y + 0.5, path: null, pathIdx: 0,
    speed: diff.wardenSpeed * (0.9 + tileHash(i, index, 9) * 0.25),
    phase: tileHash(i, index, 4) * Math.PI * 2, repathAt: 0,
  }));
  game.explored = new Set();
  game.keysHeld = 0;
  game.starsGot = 0;
  game.hearts = diff.hearts;
  game.levelTime = 0;
  game.levelSteps = 0;
  game.lightBoost = 0;
  game.particles = [];
  game.floaters = [];
  game.lastTile = `${g.start.x},${g.start.y}`;
  if (!keepTotals) game.totals = { time: 0, steps: 0, stars: 0, starsMax: 0 };
  revealAround(game.player.x, game.player.y);
  say(`${cfg.name} — find ${cfg.keys} golden key${cfg.keys > 1 ? 's' : ''}, then the EXIT gate.`, 3.4);
}

function revealAround(px, py) {
  const g = game.garden;
  const r = 3;
  for (let y = Math.floor(py) - r; y <= Math.floor(py) + r; y++) {
    for (let x = Math.floor(px) - r; x <= Math.floor(px) + r; x++) {
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
      if (Math.hypot(x + 0.5 - px, y + 0.5 - py) <= r + 0.4) game.explored.add(y * g.w + x);
    }
  }
}

function exploredPct() {
  const g = game.garden;
  let floor = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.grid[y][x] === 0) floor++;
  let seen = 0;
  for (const k of game.explored) {
    const x = k % g.w, y = Math.floor(k / g.w);
    if (g.grid[y][x] === 0) seen++;
  }
  return floor ? Math.round((seen / floor) * 100) : 0;
}

// ---------- input ----------
const keysDown = new Set();
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  audio.ensure();
  if (game.state === 'title') {
    if (k === '1' || k === '2' || k === '3') game.difficulty = Number(k) - 1;
    if (k === 'enter' || k === ' ') beginRun();
    return;
  }
  if (k === 'm') { say(audio.toggleMute() ? 'Sound off.' : 'Sound on.'); return; }
  if (k === 'p' || k === 'escape') {
    if (game.state === 'playing') game.state = 'paused';
    else if (game.state === 'paused') game.state = 'playing';
    return;
  }
  if (k === 'r' && (game.state === 'playing' || game.state === 'paused' || game.state === 'gameover')) {
    startLevel(game.level); game.state = 'playing'; return;
  }
  if ((k === 'enter' || k === ' ') && game.state === 'complete') { nextLevel(); return; }
  if ((k === 'enter' || k === ' ') && (game.state === 'victory' || game.state === 'gameover')) {
    game.state = 'title'; return;
  }
  keysDown.add(k);
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    if (game.player) game.player.path = null;   // hands on keys cancel click-walk
  }
});
window.addEventListener('keyup', (e) => keysDown.delete(e.key.toLowerCase()));

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
canvas.addEventListener('mousemove', (e) => { game.mouse = canvasPos(e); });
canvas.addEventListener('click', (e) => {
  audio.ensure();
  const p = canvasPos(e);
  for (const b of game.buttons) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      audio.click(); b.action(); return;
    }
  }
  if (game.state !== 'playing' || p.x >= VIEW_W || p.y < TOP) return;
  // Click-to-walk: pathfind through the hedge to the clicked tile.
  const cam = camera();
  const tx = Math.floor((p.x + cam.x) / TILE), ty = Math.floor((p.y - TOP + cam.y) / TILE);
  const g = game.garden;
  if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h || g.grid[ty][tx] === 1) return;
  const path = bfsPath(g.grid, g.w, g.h,
    Math.floor(game.player.x), Math.floor(game.player.y), tx, ty);
  if (path && path.length > 1) {
    game.player.path = path; game.player.pathIdx = 1;
    burst(tx + 0.5, ty + 0.5, GARDENS[game.level].pal.accent, 8, 0.5);
  }
});

function beginRun() {
  game.totals = { time: 0, steps: 0, stars: 0, starsMax: 0 };
  startLevel(0, false);
  game.state = 'playing';
}

function nextLevel() {
  if (game.level + 1 >= GARDENS.length) {
    game.state = 'victory';
    audio.victory();
    petalRain();
  } else {
    startLevel(game.level + 1);
    game.state = 'playing';
  }
}

function camera() {
  const g = game.garden;
  const viewH = H - TOP;
  const maxX = Math.max(0, g.w * TILE - VIEW_W);
  const maxY = Math.max(0, g.h * TILE - viewH);
  return {
    x: Math.min(maxX, Math.max(0, game.player.x * TILE - VIEW_W / 2)),
    y: Math.min(maxY, Math.max(0, game.player.y * TILE - viewH / 2)),
  };
}

function burst(x, y, color, n = 14, speed = 1.6) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * speed;
    game.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.6,
      life: 0.7 + Math.random() * 0.6, age: 0, color,
      size: 2 + Math.random() * 3,
    });
  }
}
function petalRain() {
  const pal = GARDENS[game.level].pal;
  for (let i = 0; i < 160; i++) {
    game.particles.push({
      x: Math.random() * (VIEW_W / TILE), y: -Math.random() * 6,
      vx: (Math.random() - 0.5) * 0.5, vy: 0.8 + Math.random(),
      life: 5 + Math.random() * 3, age: 0,
      color: [pal.flower, pal.flower2, '#ffffff', pal.accent][i % 4],
      size: 3 + Math.random() * 4, petal: true,
    });
  }
}
function floater(x, y, text, color = '#ffe9b0') {
  game.floaters.push({ x, y, text, color, age: 0 });
}

// ---------- update ----------
function solidAt(tx, ty) {
  const g = game.garden;
  if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) return true;
  return g.grid[ty][tx] === 1;
}
function moveActor(actor, dx, dy, radius = 0.3) {
  // Axis-separated circle-vs-tile collision: slide along hedges.
  let nx = actor.x + dx;
  if (!solidAt(Math.floor(nx + Math.sign(dx) * radius), Math.floor(actor.y - radius + 0.06)) &&
      !solidAt(Math.floor(nx + Math.sign(dx) * radius), Math.floor(actor.y + radius - 0.06))) {
    actor.x = nx;
  }
  let ny = actor.y + dy;
  if (!solidAt(Math.floor(actor.x - radius + 0.06), Math.floor(ny + Math.sign(dy) * radius)) &&
      !solidAt(Math.floor(actor.x + radius - 0.06), Math.floor(ny + Math.sign(dy) * radius))) {
    actor.y = ny;
  }
}

function update(dt) {
  if (game.state !== 'playing') return;
  const g = game.garden, cfg = GARDENS[game.level], p = game.player;
  game.levelTime += dt;
  game.lightBoost = Math.max(0, game.lightBoost - dt * 0.02);

  let mx = 0, my = 0;
  if (keysDown.has('a') || keysDown.has('arrowleft')) mx -= 1;
  if (keysDown.has('d') || keysDown.has('arrowright')) mx += 1;
  if (keysDown.has('w') || keysDown.has('arrowup')) my -= 1;
  if (keysDown.has('s') || keysDown.has('arrowdown')) my += 1;

  if ((mx || my) && p.path) p.path = null;
  if (!mx && !my && p.path) {
    const target = p.path[p.pathIdx];
    if (target) {
      const dx = target[0] + 0.5 - p.x, dy = target[1] + 0.5 - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.08) {
        p.pathIdx++;
        if (p.pathIdx >= p.path.length) p.path = null;
      } else { mx = dx / d; my = dy / d; }
    } else p.path = null;
  }

  const hurry = keysDown.has('shift') ? 1.45 : 1;
  const speed = 4.7 * hurry;
  const len = Math.hypot(mx, my) || 1;
  p.moving = !!(mx || my);
  if (p.moving) {
    moveActor(p, (mx / len) * speed * dt, (my / len) * speed * dt);
    if (mx) p.face = mx > 0 ? 1 : -1;
    p.walkPhase += dt * speed * 2.4;
    if (Math.random() < dt * 7) audio.step();
    if (Math.random() < dt * 22) {
      game.particles.push({
        x: p.x + (Math.random() - 0.5) * 0.3, y: p.y + 0.32,
        vx: (Math.random() - 0.5) * 0.2, vy: -0.25 - Math.random() * 0.3,
        life: 0.8, age: 0, color: cfg.pal.accent, size: 1.6 + Math.random() * 2,
      });
    }
  }
  revealAround(p.x, p.y);

  const tileKey = `${Math.floor(p.x)},${Math.floor(p.y)}`;
  if (tileKey !== game.lastTile) {
    game.lastTile = tileKey;
    game.levelSteps++;
  }

  // Pickups.
  const near = (item) => Math.hypot(item.x + 0.5 - p.x, item.y + 0.5 - p.y) < 0.55;
  for (const key of g.keys) {
    if (!key.got && near(key)) {
      key.got = true; game.keysHeld++;
      audio.key(); burst(key.x + 0.5, key.y + 0.5, '#ffd166', 22, 2);
      floater(key.x + 0.5, key.y, `KEY ${game.keysHeld}/${cfg.keys}`);
      say(game.keysHeld >= cfg.keys
        ? 'Every key found — the EXIT gate will open. Follow your map!'
        : `Golden key ${game.keysHeld} of ${cfg.keys}. The gate still holds.`);
    }
  }
  for (const star of g.stars) {
    if (!star.got && near(star)) {
      star.got = true; game.starsGot++;
      audio.star(); burst(star.x + 0.5, star.y + 0.5, '#ffe9b0', 16, 1.7);
      floater(star.x + 0.5, star.y, '★ +1');
    }
  }
  for (const lamp of g.lanterns) {
    if (!lamp.got && near(lamp)) {
      lamp.got = true; game.lightBoost = 1.6;
      audio.lantern(); burst(lamp.x + 0.5, lamp.y + 0.5, '#ffb347', 20, 1.8);
      floater(lamp.x + 0.5, lamp.y, 'LANTERN OIL');
      say('Lantern oil — your light reaches farther for a while.');
    }
  }
  for (const heart of g.hearts) {
    if (!heart.got && near(heart)) {
      heart.got = true; game.hearts = Math.min(6, game.hearts + 1);
      audio.heart(); burst(heart.x + 0.5, heart.y + 0.5, '#ff8fab', 18, 1.6);
      floater(heart.x + 0.5, heart.y, '+1 ♥', '#ffb3c6');
    }
  }
  for (const thorn of g.thorns) {
    if (near(thorn) && game.t > p.invulnUntil) hurt('Thorns! Mind the dark beds with red berries.', 'thorn');
  }

  // The exit gate.
  if (Math.floor(p.x) === g.exit.x && Math.floor(p.y) === g.exit.y) {
    if (game.keysHeld >= cfg.keys) {
      game.totals.time += game.levelTime;
      game.totals.steps += game.levelSteps;
      game.totals.stars += game.starsGot;
      game.totals.starsMax += cfg.stars;
      audio.gateOpen();
      if (game.level + 1 >= GARDENS.length) { nextLevel(); }
      else { game.state = 'complete'; audio.levelComplete(); petalRain(); }
      return;
    }
    if (game.t > (game.lockedMsgAt || 0)) {
      game.lockedMsgAt = game.t + 2.4;
      audio.locked();
      say(`The EXIT gate is locked — ${cfg.keys - game.keysHeld} golden key${cfg.keys - game.keysHeld > 1 ? 's' : ''} still hidden in the hedge.`);
    }
  }

  // Moth wardens patrol; when you are close and in the open they drift
  // toward your lantern light. Touch costs a heart.
  for (const wdn of game.wardens) {
    const distP = Math.hypot(p.x - wdn.x, p.y - wdn.y);
    if (game.t > wdn.repathAt || !wdn.path || wdn.pathIdx >= wdn.path.length) {
      wdn.repathAt = game.t + 2.2 + Math.random() * 1.6;
      let tx, ty;
      if (distP < 6.5) { tx = Math.floor(p.x); ty = Math.floor(p.y); }
      else {
        const floors = [];
        for (let i = 0; i < 24; i++) {
          const rx = 1 + Math.floor(Math.random() * (g.w - 2));
          const ry = 1 + Math.floor(Math.random() * (g.h - 2));
          if (g.grid[ry][rx] === 0) floors.push([rx, ry]);
        }
        [tx, ty] = floors[0] || [Math.floor(wdn.x), Math.floor(wdn.y)];
      }
      wdn.path = bfsPath(g.grid, g.w, g.h, Math.floor(wdn.x), Math.floor(wdn.y), tx, ty);
      wdn.pathIdx = 1;
    }
    if (wdn.path && wdn.path[wdn.pathIdx]) {
      const [tx, ty] = wdn.path[wdn.pathIdx];
      const dx = tx + 0.5 - wdn.x, dy = ty + 0.5 - wdn.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.07) wdn.pathIdx++;
      else moveActor(wdn, (dx / d) * wdn.speed * dt, (dy / d) * wdn.speed * dt, 0.26);
    }
    if (distP < 0.62 && game.t > p.invulnUntil) {
      hurt('A moth warden singed your cloak!', 'warden');
      p.x += (p.x - wdn.x) * 0.9; p.y += (p.y - wdn.y) * 0.9;
    }
  }

  // Particles & floaters.
  for (const pt of game.particles) {
    pt.age += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    if (!pt.petal) pt.vy += dt * 1.4;
  }
  game.particles = game.particles.filter((pt) => pt.age < pt.life);
  for (const f of game.floaters) { f.age += dt; f.y -= dt * 0.55; }
  game.floaters = game.floaters.filter((f) => f.age < 1.5);
  game.shake = Math.max(0, game.shake - dt * 2.2);
}

function hurt(text, kind) {
  const p = game.player;
  game.hearts--;
  p.invulnUntil = game.t + 1.6;
  game.shake = 1;
  if (kind === 'thorn') audio.thorn(); else audio.wardenHit();
  burst(p.x, p.y, '#ff6b6b', 18, 2);
  if (game.hearts <= 0) {
    game.state = 'gameover';
    audio.gameOver();
    say('Your lantern went out. Press R to relight and retry the garden.', 5);
  } else {
    say(`${text} ${game.hearts} heart${game.hearts > 1 ? 's' : ''} left.`);
  }
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function panel(x, y, w, h, fill = 'rgba(10,24,18,0.88)', stroke = 'rgba(255,214,140,0.35)') {
  rr(x, y, w, h, 14);
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, { size = 16, color = '#f4ead2', font = 'system-ui, sans-serif',
                            weight = 600, align = 'left', spacing = 0 } = {}) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(str, x, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}
const SERIF = 'Georgia, "Times New Roman", serif';

function drawStar(cx, cy, r, rot, color) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.45 : r;
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
}
function drawKeyShape(cx, cy, s, color = '#ffd166') {
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(-0.6);
  ctx.strokeStyle = color; ctx.lineWidth = 4.5 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-9 * s, 0, 7 * s, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2 * s, 0); ctx.lineTo(15 * s, 0);
  ctx.moveTo(10 * s, 0); ctx.lineTo(10 * s, 7 * s);
  ctx.moveTo(15 * s, 0); ctx.lineTo(15 * s, 9 * s);
  ctx.stroke();
  ctx.restore();
}
function drawHeart(cx, cy, s, color) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + 8 * s);
  ctx.bezierCurveTo(cx - 13 * s, cy - 2 * s, cx - 8 * s, cy - 11 * s, cx, cy - 4 * s);
  ctx.bezierCurveTo(cx + 8 * s, cy - 11 * s, cx + 13 * s, cy - 2 * s, cx, cy + 8 * s);
  ctx.fillStyle = color; ctx.fill();
}

// ---------- world rendering ----------
function drawWorld() {
  const g = game.garden, cfg = GARDENS[game.level], pal = cfg.pal;
  const cam = camera();
  const shakeX = game.shake ? (Math.random() - 0.5) * 7 * game.shake : 0;
  const shakeY = game.shake ? (Math.random() - 0.5) * 7 * game.shake : 0;

  ctx.save();
  ctx.beginPath(); ctx.rect(0, TOP, VIEW_W, H - TOP); ctx.clip();
  ctx.fillStyle = pal.bg; ctx.fillRect(0, TOP, VIEW_W, H - TOP);
  ctx.translate(-cam.x + shakeX, TOP - cam.y + shakeY);

  const x0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
  const x1 = Math.min(g.w - 1, Math.ceil((cam.x + VIEW_W) / TILE) + 1);
  const y0 = Math.max(0, Math.floor(cam.y / TILE) - 1);
  const y1 = Math.min(g.h - 1, Math.ceil((cam.y + H - TOP) / TILE) + 1);

  // Stone-and-moss floor.
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (g.grid[y][x] === 1) continue;
    const px = x * TILE, py = y * TILE;
    ctx.fillStyle = (x + y) % 2 ? pal.floorA : pal.floorB;
    ctx.fillRect(px, py, TILE, TILE);
    const h1 = tileHash(x, y, 1), h2 = tileHash(x, y, 2), h3 = tileHash(x, y, 3);
    ctx.fillStyle = pal.moss;
    ctx.globalAlpha = 0.25 + h1 * 0.3;
    ctx.beginPath();
    ctx.ellipse(px + 8 + h2 * 30, py + 8 + h3 * 30, 5 + h1 * 9, 3.5 + h2 * 6, h3 * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(px + 4 + h2 * 34, py + 4 + h1 * 34, 3, 2);
    ctx.fillRect(px + 4 + h3 * 34, py + 6 + h2 * 30, 2, 2);
    ctx.globalAlpha = 1;
    // Fallen petals drift on some tiles.
    if (h1 > 0.72) {
      ctx.fillStyle = h2 > 0.5 ? pal.flower : pal.flower2;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(px + 10 + h3 * 26, py + 12 + h2 * 22, 3.4, 2, h1 * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Hedge shadow spilling from a wall above.
    if (y > 0 && g.grid[y - 1][x] === 1) {
      const grad = ctx.createLinearGradient(0, py, 0, py + 15);
      grad.addColorStop(0, 'rgba(0,0,0,0.42)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(px, py, TILE, 15);
    }
  }


  // Thorn beds: dark spikes with warning-red berries.
  for (const th of g.thorns) {
    const cx = th.x * TILE + TILE / 2, cy = th.y * TILE + TILE / 2;
    ctx.fillStyle = 'rgba(20,10,14,0.55)';
    ctx.beginPath(); ctx.ellipse(cx, cy + 6, 19, 11, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 9; i++) {
      const a = tileHash(th.x, th.y, 20 + i) * Math.PI * 2;
      const bx = cx + Math.cos(a) * 11, by = cy + 4 + Math.sin(a) * 6;
      ctx.strokeStyle = '#241722'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by);
      ctx.lineTo(bx + (tileHash(th.x, th.y, 40 + i) - 0.5) * 10, by - 13 - tileHash(th.x, th.y, 50 + i) * 8);
      ctx.stroke();
      if (i % 3 === 0) {
        ctx.fillStyle = '#ff4d5e';
        ctx.beginPath(); ctx.arc(bx + 3, by - 8, 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // Collectibles, bobbing in the lantern light.
  const bob = Math.sin(game.t * 2.6) * 3;
  for (const s of g.stars) {
    if (s.got) continue;
    const cx = s.x * TILE + TILE / 2, cy = s.y * TILE + TILE / 2 + bob;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 26);
    glow.addColorStop(0, 'rgba(255,225,150,0.55)');
    glow.addColorStop(1, 'rgba(255,225,150,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, 26, 0, Math.PI * 2); ctx.fill();
    drawStar(cx, cy, 11, game.t * 1.4, '#ffe9b0');
    drawStar(cx, cy, 6.5, game.t * 1.4, '#ffd166');
  }
  for (const k of g.keys) {
    if (k.got) continue;
    const cx = k.x * TILE + TILE / 2, cy = k.y * TILE + TILE / 2 + bob * 0.8;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
    glow.addColorStop(0, 'rgba(255,209,102,0.65)');
    glow.addColorStop(1, 'rgba(255,209,102,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(cx, cy + 16 - bob * 0.8, 13, 4, 0, 0, Math.PI * 2); ctx.fill();
    drawKeyShape(cx, cy, 1.05);
    text('KEY', cx, cy - 24, { size: 10, color: '#ffe9b0', weight: 800, align: 'center', spacing: 2 });
  }
  for (const lamp of g.lanterns) {
    if (lamp.got) continue;
    const cx = lamp.x * TILE + TILE / 2, cy = lamp.y * TILE + TILE / 2 + bob * 0.6;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30);
    glow.addColorStop(0, 'rgba(255,179,71,0.6)');
    glow.addColorStop(1, 'rgba(255,179,71,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.fill();
    drawLantern(cx, cy, 1);
  }
  for (const heart of g.hearts) {
    if (heart.got) continue;
    const cx = heart.x * TILE + TILE / 2, cy = heart.y * TILE + TILE / 2 + bob;
    drawHeart(cx, cy, 1.15, '#ff8fab');
    drawHeart(cx - 3, cy - 3, 0.45, 'rgba(255,255,255,0.65)');
  }

  // Hedge walls: layered foliage blobs, flowers, lit top edge.
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (g.grid[y][x] !== 1) continue;
    const px = x * TILE, py = y * TILE;
    ctx.fillStyle = pal.wallDark;
    ctx.fillRect(px - 1, py - 1, TILE + 2, TILE + 2);
    for (let i = 0; i < 6; i++) {
      const hx = tileHash(x, y, 60 + i), hy = tileHash(x, y, 80 + i), hr = tileHash(x, y, 100 + i);
      ctx.fillStyle = i < 2 ? pal.wallDark : i < 4 ? pal.wallMid : pal.wallLight;
      ctx.globalAlpha = 0.75 + hr * 0.25;
      ctx.beginPath();
      ctx.arc(px + 6 + hx * 34, py + 6 + hy * 34, 8 + hr * 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Flowers and berries sprinkled through the hedge.
    for (let i = 0; i < 3; i++) {
      const hx = tileHash(x, y, 120 + i);
      if (hx < 0.45) continue;
      const fx = px + 6 + hx * 34, fy = py + 6 + tileHash(x, y, 140 + i) * 34;
      ctx.fillStyle = i % 2 ? pal.flower : pal.flower2;
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(fx + Math.cos(a) * 2.6, fy + Math.sin(a) * 2.6, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fff7dd';
      ctx.beginPath(); ctx.arc(fx, fy, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    // Lit rim where hedge meets path below.
    if (y + 1 < g.h && g.grid[y + 1][x] === 0) {
      ctx.fillStyle = pal.wallLight;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(px, py + TILE - 5, TILE, 5);
      ctx.globalAlpha = 1;
    }
  }

  drawExitGate(g, pal);
  drawStartSign(g, pal);

  // Click-walk path dots.
  const p = game.player;
  if (p.path) {
    ctx.fillStyle = pal.accent;
    for (let i = p.pathIdx; i < p.path.length; i++) {
      ctx.globalAlpha = 0.35 + 0.4 * Math.abs(Math.sin(game.t * 4 - i * 0.7));
      ctx.beginPath();
      ctx.arc(p.path[i][0] * TILE + TILE / 2, p.path[i][1] * TILE + TILE / 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  for (const wdn of game.wardens) drawWarden(wdn, pal);
  drawKeeper(p, pal);

  // Particles and floating labels.
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, 1 - pt.age / pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x * TILE, pt.y * TILE, pt.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of game.floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1.5);
    text(f.text, f.x * TILE, f.y * TILE, { size: 15, color: f.color, weight: 800, align: 'center', spacing: 1 });
  }
  ctx.globalAlpha = 1;

  // Fireflies wander the whole garden.
  for (let i = 0; i < 42; i++) {
    const fx = (tileHash(i, 7, 3) * g.w + Math.sin(game.t * 0.35 + i * 1.7) * 0.9) * TILE;
    const fy = (tileHash(i, 11, 5) * g.h + Math.cos(game.t * 0.28 + i * 2.3) * 0.9) * TILE;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(game.t * 1.6 + i * 2.9));
    ctx.globalAlpha = tw * 0.8;
    ctx.fillStyle = '#ffe9a3';
    ctx.beginPath(); ctx.arc(fx, fy, 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Lantern darkness: the maze stays readable, the edges fall to dusk.
  const diff = DIFFICULTIES[game.difficulty];
  const lightR = (diff.light + game.lightBoost) * TILE;
  const sx = p.x * TILE - cam.x, sy = TOP + p.y * TILE - cam.y;
  const fog = ctx.createRadialGradient(sx, sy, lightR * 0.35, sx, sy, lightR * 1.55);
  fog.addColorStop(0, `rgba(${pal.fog},0)`);
  fog.addColorStop(0.62, `rgba(${pal.fog},0.16)`);
  fog.addColorStop(1, `rgba(${pal.fog},0.60)`);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, TOP, VIEW_W, H - TOP); ctx.clip();
  ctx.fillStyle = fog;
  ctx.fillRect(0, TOP, VIEW_W, H - TOP);
  // Warm pool of lantern light.
  const warm = ctx.createRadialGradient(sx, sy, 4, sx, sy, lightR * 0.8);
  warm.addColorStop(0, 'rgba(255,196,96,0.20)');
  warm.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, TOP, VIEW_W, H - TOP);
  ctx.restore();
}

function drawLantern(cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(s, s);
  ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(0, -11, 5, Math.PI, 0); ctx.stroke();
  rr(-7, -10, 14, 20, 3);
  ctx.fillStyle = '#ffca6a'; ctx.fill();
  ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath(); ctx.ellipse(0, 1, 3.4, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawExitGate(g, pal) {
  const cx = g.exit.x * TILE + TILE / 2, cy = g.exit.y * TILE + TILE / 2;
  const open = game.keysHeld >= GARDENS[game.level].keys;
  const pulse = 0.5 + 0.5 * Math.sin(game.t * 2.4);
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
  glow.addColorStop(0, open ? `rgba(140,255,190,${0.5 + pulse * 0.25})` : `rgba(255,209,102,${0.42 + pulse * 0.2})`);
  glow.addColorStop(1, 'rgba(255,209,102,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 62, 0, Math.PI * 2); ctx.fill();
  // Stone arch.
  ctx.fillStyle = '#8d8577';
  rr(cx - 24, cy - 26, 10, 48, 4); ctx.fill();
  rr(cx + 14, cy - 26, 10, 48, 4); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy - 22, 24, Math.PI, 0); ctx.lineTo(cx + 24, cy - 14);
  ctx.lineTo(cx - 24, cy - 14); ctx.closePath();
  ctx.fillStyle = '#a39a88'; ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let i = 0; i < 5; i++) ctx.fillRect(cx - 22 + i * 10, cy - 40 + Math.abs(i - 2) * 3, 2, 12);
  // Golden door, ajar and green-lit once every key is held.
  if (open) {
    ctx.fillStyle = '#b8ffd2';
    rr(cx - 14, cy - 20, 28, 42, 12); ctx.fill();
    ctx.fillStyle = '#5c4322';
    rr(cx - 14, cy - 20, 9, 42, 4); ctx.fill();
    rr(cx + 5, cy - 20, 9, 42, 4); ctx.fill();
  } else {
    const doorGrad = ctx.createLinearGradient(cx, cy - 20, cx, cy + 22);
    doorGrad.addColorStop(0, '#e8b64c'); doorGrad.addColorStop(1, '#9a6d24');
    ctx.fillStyle = doorGrad;
    rr(cx - 14, cy - 20, 28, 42, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(70,45,10,0.55)'; ctx.lineWidth = 2;
    for (const dx of [-7, 0, 7]) {
      ctx.beginPath(); ctx.moveTo(cx + dx, cy - 16); ctx.lineTo(cx + dx, cy + 20); ctx.stroke();
    }
    // Keyhole.
    ctx.fillStyle = '#3a2a10';
    ctx.beginPath(); ctx.arc(cx, cy - 2, 4.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 2.6, cy); ctx.lineTo(cx + 2.6, cy); ctx.lineTo(cx + 1.6, cy + 9); ctx.lineTo(cx - 1.6, cy + 9);
    ctx.closePath(); ctx.fill();
  }
  // Hanging EXIT sign — the way out, marked.
  ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx - 13, cy - 34); ctx.lineTo(cx - 13, cy - 44);
  ctx.moveTo(cx + 13, cy - 34); ctx.lineTo(cx + 13, cy - 44); ctx.stroke();
  rr(cx - 25, cy - 60, 50, 19, 5);
  ctx.fillStyle = open ? '#1d5c3d' : '#4a3418'; ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.6; ctx.stroke();
  text('EXIT', cx, cy - 50, { size: 13, color: '#ffe9b0', weight: 800, align: 'center', spacing: 3 });
  // Garland on the arch.
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + (i / 6) * Math.PI;
    ctx.fillStyle = i % 2 ? pal.flower : pal.flower2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 23, cy - 22 + Math.sin(a) * 23, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawStartSign(g, pal) {
  const cx = g.start.x * TILE + TILE / 2, cy = g.start.y * TILE + TILE / 2;
  ctx.fillStyle = 'rgba(255,233,176,0.16)';
  ctx.beginPath(); ctx.arc(cx, cy, 19, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  text('START', cx, cy + 30, { size: 9, color: '#ffe9b0', weight: 800, align: 'center', spacing: 2 });
}

function drawKeeper(p, pal) {
  const cx = p.x * TILE, cy = p.y * TILE;
  const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 3.2 : Math.sin(game.t * 2.2) * 1.2;
  const blink = game.t < p.invulnUntil && Math.floor(game.t * 12) % 2 === 0;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 17, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  if (blink) ctx.globalAlpha = 0.45;
  ctx.scale(p.face, 1);
  // Boots stepping.
  const step = p.moving ? Math.sin(p.walkPhase) * 6 : 0;
  ctx.fillStyle = '#3a2a18';
  rr(-8 + step, 12, 7, 6, 2); ctx.fill();
  rr(2 - step, 12, 7, 6, 2); ctx.fill();
  // Teal cloak with gold hem.
  const cloak = ctx.createLinearGradient(0, -16 - bob, 0, 16);
  cloak.addColorStop(0, '#2a9d8f'); cloak.addColorStop(1, '#14665c');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(0, -17 - bob);
  ctx.quadraticCurveTo(14, -8 - bob, 13, 14);
  ctx.quadraticCurveTo(0, 19, -13, 14);
  ctx.quadraticCurveTo(-14, -8 - bob, 0, -17 - bob);
  ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-12, 12); ctx.quadraticCurveTo(0, 17, 12, 12);
  ctx.stroke();
  // Scarf.
  ctx.fillStyle = '#ff8fab';
  rr(-7, -13 - bob, 15, 6, 3); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-6, -8 - bob);
  ctx.quadraticCurveTo(-16, -2 - bob + Math.sin(game.t * 3) * 2, -13, 5);
  ctx.lineTo(-6, 3); ctx.closePath(); ctx.fill();
  // Head and pointed keeper's hat.
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(1, -19 - bob, 8.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#264653';
  ctx.beginPath(); ctx.ellipse(0, -25 - bob, 13, 3.6, -0.08, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8, -25 - bob);
  ctx.quadraticCurveTo(-2, -44 - bob, 7, -47 - bob + Math.sin(game.t * 2.6) * 1.6);
  ctx.quadraticCurveTo(6, -33 - bob, 9, -25 - bob);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(-8, -28 - bob, 17, 3.4);
  drawStar(7, -47 - bob + Math.sin(game.t * 2.6) * 1.6, 4, game.t, '#ffe9b0');
  // Eye and cheek.
  ctx.fillStyle = '#263238';
  ctx.beginPath(); ctx.arc(5.5, -19 - bob, 1.7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,143,171,0.55)';
  ctx.beginPath(); ctx.arc(7.5, -15.5 - bob, 2.6, 0, Math.PI * 2); ctx.fill();
  // Arm holding the swinging lantern.
  const swing = Math.sin(p.moving ? p.walkPhase : game.t * 2.2) * 0.35;
  const handX = 12, handY = -4 - bob;
  const lampX = handX + Math.sin(swing) * 16 + 4;
  const lampY = handY + 15 + Math.cos(swing) * 3;
  ctx.strokeStyle = '#14665c'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(6, -8 - bob); ctx.lineTo(handX, handY); ctx.stroke();
  ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(handX, handY); ctx.lineTo(lampX, lampY - 12); ctx.stroke();
  const glow = ctx.createRadialGradient(lampX, lampY, 2, lampX, lampY, 44);
  glow.addColorStop(0, 'rgba(255,205,110,0.55)');
  glow.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lampX, lampY, 44, 0, Math.PI * 2); ctx.fill();
  drawLantern(lampX, lampY, 0.95);
  ctx.restore();
}

function drawWarden(wdn, pal) {
  const cx = wdn.x * TILE, cy = wdn.y * TILE + Math.sin(game.t * 3 + wdn.phase) * 3;
  const flap = Math.sin(game.t * 16 + wdn.phase) * 0.55;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0, 18, 13, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  // Pale moth wings with eye spots.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.rotate(-flap * 0.5);
    const wing = ctx.createRadialGradient(6, -4, 2, 16, -4, 24);
    wing.addColorStop(0, 'rgba(230,220,255,0.95)');
    wing.addColorStop(1, 'rgba(160,140,220,0.55)');
    ctx.fillStyle = wing;
    ctx.beginPath(); ctx.ellipse(16, -7, 17, 10, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, 6, 12, 7.5, 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4a2f63';
    ctx.beginPath(); ctx.arc(20, -9, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.flower;
    ctx.beginPath(); ctx.arc(20, -9, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // Fuzzy body, glowing eyes, feathery antennae.
  ctx.fillStyle = '#5b4a7a';
  ctx.beginPath(); ctx.ellipse(0, 1, 8, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#77639c';
  ctx.beginPath(); ctx.arc(0, -11, 7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#cbb8ff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 3, -16);
    ctx.quadraticCurveTo(side * 11, -26, side * 15, -22 + Math.sin(game.t * 5 + wdn.phase) * 2);
    ctx.stroke();
  }
  const eyeGlow = 0.6 + 0.4 * Math.sin(game.t * 4 + wdn.phase);
  ctx.fillStyle = `rgba(255,110,110,${eyeGlow})`;
  ctx.beginPath(); ctx.arc(-3.2, -12, 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(3.2, -12, 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// ---------- chrome: top bar, sidebar, minimap ----------
function addButton(x, y, w, h, label, action, opts = {}) {
  const hover = game.mouse.x >= x && game.mouse.x <= x + w &&
                game.mouse.y >= y && game.mouse.y <= y + h;
  game.buttons.push({ x, y, w, h, action });
  rr(x, y, w, h, 10);
  ctx.fillStyle = opts.primary
    ? (hover ? '#ffdf8e' : '#ffd166')
    : (hover ? 'rgba(255,214,140,0.28)' : 'rgba(255,214,140,0.13)');
  ctx.fill();
  ctx.strokeStyle = opts.primary ? '#a87c1f' : 'rgba(255,214,140,0.45)';
  ctx.lineWidth = 1.5; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, {
    size: opts.size || 15, weight: 800, align: 'center',
    color: opts.primary ? '#4a3418' : '#ffe9b0', spacing: opts.spacing || 0,
  });
  return hover;
}

function drawTopBar() {
  const cfg = GARDENS[game.level];
  const grad = ctx.createLinearGradient(0, 0, 0, TOP);
  grad.addColorStop(0, '#17352a'); grad.addColorStop(1, '#0e241b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, TOP);
  ctx.fillStyle = 'rgba(255,214,140,0.4)';
  ctx.fillRect(0, TOP - 1.5, W, 1.5);
  drawLantern(34, 32, 1.05);
  text("THE LANTERN KEEPER'S HEDGE", 58, 24, { size: 19, font: SERIF, weight: 700, color: '#ffe9b0', spacing: 1 });
  text(`${cfg.name} — ${cfg.sub}`, 59, 46, { size: 13, color: '#b7d8c2', weight: 500 });
  // Garden progress: five lanterns, lit as you clear them.
  for (let i = 0; i < GARDENS.length; i++) {
    const cx = 512 + i * 40;
    ctx.globalAlpha = i < game.level || game.state === 'victory' ? 1 : i === game.level ? 0.95 : 0.32;
    drawLantern(cx, 31, 0.85);
    ctx.globalAlpha = 1;
    text(['I', 'II', 'III', 'IV', 'V'][i], cx, 53, { size: 9, color: '#b7d8c2', weight: 700, align: 'center' });
  }
  text(DIFFICULTIES[game.difficulty].name.toUpperCase(), 838, 31,
    { size: 12, color: '#ffd166', weight: 800, align: 'right', spacing: 2 });
  addButton(848, 13, 92, 36, game.state === 'paused' ? '▶ RESUME' : '❚❚ PAUSE', () => {
    if (game.state === 'playing') game.state = 'paused';
    else if (game.state === 'paused') game.state = 'playing';
  }, { size: 12 });
  addButton(950, 13, 92, 36, '↻ RESTART', () => {
    if (game.state !== 'title') { startLevel(game.level); game.state = 'playing'; }
  }, { size: 12 });
  addButton(1052, 13, 92, 36, audio.muted ? '♪ SOUND OFF' : '♪ SOUND ON', () => {
    audio.ensure(); audio.toggleMute();
  }, { size: 12 });
  addButton(1154, 13, 108, 36, '⌂ TITLE', () => { game.state = 'title'; }, { size: 12 });
}

function drawMinimap(x, y, w, h) {
  const g = game.garden, pal = GARDENS[game.level].pal;
  panel(x, y, w, h, 'rgba(8,20,15,0.92)');
  text('YOUR MAP', x + 16, y + 22, { size: 14, weight: 800, color: '#ffe9b0', spacing: 2 });
  text('fills in as you explore', x + w - 16, y + 22, { size: 11.5, color: '#9fc4ab', weight: 500, align: 'right' });
  const mapX = x + 14, mapY = y + 38, mapW = w - 28, mapH = h - 74;
  const cell = Math.min(mapW / g.w, mapH / g.h);
  const ox = mapX + (mapW - cell * g.w) / 2;
  const oy = mapY + (mapH - cell * g.h) / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rr(ox - 5, oy - 5, cell * g.w + 10, cell * g.h + 10, 8); ctx.fill();
  for (let ty = 0; ty < g.h; ty++) for (let tx = 0; tx < g.w; tx++) {
    const seen = game.explored.has(ty * g.w + tx);
    const px = ox + tx * cell, py = oy + ty * cell;
    if (!seen) {
      // Unexplored: deep dusk with a faint starfield of possibility.
      ctx.fillStyle = '#0b1712';
      ctx.fillRect(px, py, cell, cell);
      if (tileHash(tx, ty, 7) > 0.86) {
        ctx.fillStyle = 'rgba(255,233,176,0.20)';
        ctx.beginPath(); ctx.arc(px + cell / 2, py + cell / 2, 1.1, 0, Math.PI * 2); ctx.fill();
      }
      continue;
    }
    ctx.fillStyle = g.grid[ty][tx] === 1 ? pal.wallMid : pal.floorA;
    ctx.fillRect(px, py, cell, cell);
    if (g.grid[ty][tx] === 1) {
      ctx.fillStyle = pal.wallLight;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(px, py, cell, Math.max(1.4, cell * 0.28));
      ctx.globalAlpha = 1;
    }
  }
  const dot = (tx, ty, color, r = 3.4) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + (tx + 0.5) * cell, oy + (ty + 0.5) * cell, r, 0, Math.PI * 2);
    ctx.fill();
  };
  // Known landmarks only: the map never reveals what you have not seen,
  // except the EXIT once every key is held — then it calls to you.
  for (const k of g.keys) if (!k.got && game.explored.has(k.y * g.w + k.x)) dot(k.x, k.y, '#ffd166', 3.8);
  for (const s of g.stars) if (!s.got && game.explored.has(s.y * g.w + s.x)) dot(s.x, s.y, '#ffe9b0', 2.4);
  const exitKnown = game.explored.has(g.exit.y * g.w + g.exit.x) ||
                    game.keysHeld >= GARDENS[game.level].keys;
  if (exitKnown) {
    const ex = ox + (g.exit.x + 0.5) * cell, ey = oy + (g.exit.y + 0.5) * cell;
    const pulse = 6 + Math.sin(game.t * 4) * 1.8;
    ctx.strokeStyle = '#8cffbe'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ex, ey, pulse, 0, Math.PI * 2); ctx.stroke();
    text('EXIT', ex, ey - 13, { size: 10, color: '#8cffbe', weight: 800, align: 'center', spacing: 1 });
    dot(g.exit.x, g.exit.y, '#8cffbe', 3.6);
  }
  dot(g.start.x, g.start.y, 'rgba(255,233,176,0.75)', 2.6);
  // The keeper, ringed in lantern gold.
  const px = ox + game.player.x * cell, py = oy + game.player.y * cell;
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(px, py, 6.5 + Math.sin(game.t * 4) * 1.2, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(px, py, 3.6, 0, Math.PI * 2); ctx.fill();
  text(`EXPLORED ${exploredPct()}%`, x + 16, y + h - 18,
    { size: 12.5, weight: 800, color: '#ffd166', spacing: 1.5 });
  // Explored bar.
  const bw = w - 170;
  rr(x + 150, y + h - 24, bw, 9, 4.5);
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill();
  rr(x + 150, y + h - 24, Math.max(9, bw * exploredPct() / 100), 9, 4.5);
  ctx.fillStyle = '#ffd166'; ctx.fill();
}

function statCard(x, y, w, label, value, sub, color = '#ffe9b0') {
  panel(x, y, w, 66, 'rgba(10,24,18,0.88)');
  text(label, x + 14, y + 17, { size: 10.5, weight: 800, color: '#9fc4ab', spacing: 2 });
  text(value, x + 14, y + 41, { size: 25, weight: 800, color });
  if (sub) text(sub, x + w - 12, y + 43, { size: 12, color: '#b7d8c2', weight: 600, align: 'right' });
}

function drawSidebar() {
  const x = VIEW_W + 16, w = W - VIEW_W - 32;
  const cfg = GARDENS[game.level];
  const grad = ctx.createLinearGradient(VIEW_W, TOP, W, H);
  grad.addColorStop(0, '#122b20'); grad.addColorStop(1, '#0b1d15');
  ctx.fillStyle = grad;
  ctx.fillRect(VIEW_W, TOP, W - VIEW_W, H - TOP);
  ctx.fillStyle = 'rgba(255,214,140,0.35)';
  ctx.fillRect(VIEW_W, TOP, 1.5, H - TOP);

  drawMinimap(x, TOP + 14, w, 272);

  const sy = TOP + 296;
  const half = (w - 10) / 2;
  statCard(x, sy, half, '⏱ TIME', fmtTime(game.levelTime), 'this garden');
  statCard(x + half + 10, sy, half, '👣 STEPS', String(game.levelSteps), 'counted');
  statCard(x, sy + 76, half, '★ STARS', `${game.starsGot} / ${cfg.stars}`, 'fallen stars');
  // Keys card with drawn keys.
  panel(x + half + 10, sy + 76, half, 66, 'rgba(10,24,18,0.88)');
  text('GOLDEN KEYS', x + half + 24, sy + 93, { size: 10.5, weight: 800, color: '#9fc4ab', spacing: 2 });
  for (let i = 0; i < cfg.keys; i++) {
    ctx.globalAlpha = i < game.keysHeld ? 1 : 0.28;
    drawKeyShape(x + half + 34 + i * 36, sy + 118, 0.85);
    ctx.globalAlpha = 1;
  }
  text(game.keysHeld >= cfg.keys ? 'OPEN ✓' : 'locked',
    x + w - 12, sy + 118,
    { size: 12, weight: 800, align: 'right', color: game.keysHeld >= cfg.keys ? '#8cffbe' : '#ffb3c6' });

  // Hearts + objective.
  const oy = sy + 152;
  panel(x, oy, w, 92, 'rgba(10,24,18,0.88)');
  text('HEARTS', x + 14, oy + 18, { size: 10.5, weight: 800, color: '#9fc4ab', spacing: 2 });
  for (let i = 0; i < Math.max(game.hearts, DIFFICULTIES[game.difficulty].hearts); i++) {
    drawHeart(x + 118 + i * 30, oy + 18, 0.95, i < game.hearts ? '#ff8fab' : 'rgba(255,143,171,0.22)');
  }
  text('OBJECTIVE', x + 14, oy + 46, { size: 10.5, weight: 800, color: '#9fc4ab', spacing: 2 });
  const objective = game.keysHeld >= cfg.keys
    ? 'The EXIT gate is open — follow the green ring on your map!'
    : `Find ${cfg.keys - game.keysHeld} more golden key${cfg.keys - game.keysHeld > 1 ? 's' : ''} in the dead ends, then reach the EXIT gate.`;
  wrapText(objective, x + 14, oy + 66, w - 28, 17, { size: 13.5, color: '#f4ead2', weight: 600 });

  // Legend + controls.
  const ly = oy + 104;
  panel(x, ly, w, H - ly - 14, 'rgba(10,24,18,0.88)');
  text('LEGEND', x + 14, ly + 18, { size: 10.5, weight: 800, color: '#9fc4ab', spacing: 2 });
  const items = [
    ['key', 'golden key — opens the gate'],
    ['star', 'fallen star — collect them all'],
    ['thorn', 'thorn bed — costs a heart'],
    ['warden', 'moth warden — drawn to your light'],
  ];
  items.forEach(([kind, label], i) => {
    const iy = ly + 42 + i * 24;
    if (kind === 'key') drawKeyShape(x + 26, iy, 0.62);
    if (kind === 'star') drawStar(x + 26, iy, 8, 0.4, '#ffd166');
    if (kind === 'thorn') {
      ctx.strokeStyle = '#c9a0b4'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      for (const dx of [-7, 0, 7]) {
        ctx.beginPath(); ctx.moveTo(x + 26 + dx, iy + 7); ctx.lineTo(x + 26 + dx * 1.4, iy - 8); ctx.stroke();
      }
      ctx.fillStyle = '#ff4d5e';
      ctx.beginPath(); ctx.arc(x + 29, iy - 3, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    if (kind === 'warden') {
      ctx.fillStyle = 'rgba(200,180,255,0.85)';
      ctx.beginPath(); ctx.ellipse(x + 18, iy - 2, 9, 5.5, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + 34, iy - 2, 9, 5.5, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5b4a7a';
      ctx.beginPath(); ctx.ellipse(x + 26, iy + 1, 4.5, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff6e6e';
      ctx.beginPath(); ctx.arc(x + 24, iy - 5, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 28, iy - 5, 1.5, 0, Math.PI * 2); ctx.fill();
    }
    text(label, x + 48, iy + 1, { size: 13, color: '#e8dcc0', weight: 500 });
  });
  text('WASD / ←↑↓→ walk · click a path to stroll there', x + 14, ly + 140,
    { size: 12.5, color: '#9fc4ab', weight: 600 });
  text('Shift hurry · P pause · R restart · M mute', x + 14, ly + 158,
    { size: 12.5, color: '#9fc4ab', weight: 600 });
}

function wrapText(str, x, y, maxW, lineH, opts) {
  const words = str.split(' ');
  let line = '', ly = y;
  ctx.font = `${opts.weight || 600} ${opts.size}px system-ui, sans-serif`;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      text(line, x, ly, opts); line = word; ly += lineH;
    } else line = test;
  }
  if (line) text(line, x, ly, opts);
  return ly;
}

function drawMessage() {
  if (game.t > game.messageUntil || !game.message) return;
  if (game.state !== 'playing' && game.state !== 'paused') return;
  ctx.font = '600 16px system-ui, sans-serif';
  const w = Math.min(VIEW_W - 60, ctx.measureText(game.message).width + 44);
  const x = (VIEW_W - w) / 2, y = H - 58;
  panel(x, y, w, 42, 'rgba(8,20,15,0.92)', 'rgba(255,214,140,0.55)');
  text(game.message, VIEW_W / 2, y + 22, { size: 15.5, color: '#ffe9b0', weight: 600, align: 'center' });
}

// ---------- screens ----------
function dimAll(alpha = 0.55) {
  ctx.fillStyle = `rgba(5,14,10,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

function drawTitle() {
  dimAll(0.66);
  const px = 150, py = 74, pw = 700, ph = 652;
  panel(px, py, pw, ph, 'rgba(9,26,19,0.94)', 'rgba(255,214,140,0.6)');
  // Garland across the panel top.
  const pal = GARDENS[0].pal;
  for (let i = 0; i < 26; i++) {
    const gx = px + 24 + i * ((pw - 48) / 25);
    const gy = py + 20 + Math.sin(i * 0.9) * 5;
    ctx.fillStyle = i % 3 === 0 ? pal.flower : i % 3 === 1 ? pal.flower2 : pal.wallLight;
    ctx.beginPath(); ctx.arc(gx, gy, i % 3 === 2 ? 5 : 3.6, 0, Math.PI * 2); ctx.fill();
  }
  drawLantern(px + pw / 2, py + 78, 1.7);
  text('THE LANTERN KEEPER’S', px + pw / 2, py + 140,
    { size: 47, font: SERIF, weight: 700, color: '#ffe9b0', align: 'center', spacing: 2 });
  text('H E D G E', px + pw / 2, py + 192,
    { size: 54, font: SERIF, weight: 700, color: '#ffd166', align: 'center', spacing: 6 });
  text('Five hedge mazes to light before dawn. Find the golden keys,', px + pw / 2, py + 234,
    { size: 16.5, color: '#cfe8d8', weight: 500, align: 'center' });
  text('fill in your map as you go, and slip out the EXIT gate —', px + pw / 2, py + 258,
    { size: 16.5, color: '#cfe8d8', weight: 500, align: 'center' });
  text('timed, counted, and watched by moth wardens.', px + pw / 2, py + 282,
    { size: 16.5, color: '#cfe8d8', weight: 500, align: 'center' });

  // Difficulty cards.
  DIFFICULTIES.forEach((d, i) => {
    const cx = px + 42 + i * 212, cy = py + 312, cw = 196, ch = 96;
    const selected = game.difficulty === i;
    game.buttons.push({ x: cx, y: cy, w: cw, h: ch, action: () => { game.difficulty = i; } });
    rr(cx, cy, cw, ch, 12);
    ctx.fillStyle = selected ? 'rgba(255,209,102,0.20)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffd166' : 'rgba(255,214,140,0.3)';
    ctx.lineWidth = selected ? 2.4 : 1.4; ctx.stroke();
    text(`${i + 1}`, cx + cw - 20, cy + 20, { size: 13, weight: 800, color: '#9fc4ab', align: 'center' });
    drawLantern(cx + 30, cy + 34, 0.8);
    text(d.name, cx + 56, cy + 30, { size: 16.5, font: SERIF, weight: 700, color: '#ffe9b0' });
    wrapText(d.blurb, cx + 16, cy + 56, cw - 30, 15, { size: 12.5, color: '#b7d8c2', weight: 500 });
    if (selected) text('● chosen', cx + cw - 62, cy + ch - 13, { size: 11.5, weight: 800, color: '#ffd166' });
  });

  addButton(px + pw / 2 - 170, py + 434, 340, 60, '🏮  BEGIN THE ROUND', beginRun,
    { primary: true, size: 20, spacing: 1 });

  const hy = py + 522;
  text('HOW TO PLAY', px + 42, hy, { size: 12, weight: 800, color: '#9fc4ab', spacing: 2.5 });
  const lines = [
    'WASD / arrow keys walk the hedge paths — or click a tile and stroll there.',
    'Golden keys hide in dead ends. The EXIT gate opens only with every key.',
    'Your map fills in where you have been; stars, thorns and wardens are marked.',
    'Every garden is timed and every step counted. Clear all five before dawn.',
  ];
  lines.forEach((line, i) =>
    text(`✦  ${line}`, px + 42, hy + 26 + i * 23, { size: 14, color: '#e8dcc0', weight: 500 }));

  // Tonight's gardens, on the right.
  const gx = px + pw + 26, gw = W - gx - 36;
  panel(gx, py, gw, ph, 'rgba(9,26,19,0.92)', 'rgba(255,214,140,0.45)');
  text('TONIGHT’S', gx + gw / 2, py + 42, { size: 15, weight: 800, color: '#9fc4ab', align: 'center', spacing: 3 });
  text('FIVE GARDENS', gx + gw / 2, py + 68, { size: 21, font: SERIF, weight: 700, color: '#ffe9b0', align: 'center' });
  GARDENS.forEach((cfg, i) => {
    const gy = py + 108 + i * 104;
    rr(gx + 16, gy, gw - 32, 90, 12);
    ctx.fillStyle = cfg.pal.bg; ctx.fill();
    ctx.strokeStyle = cfg.pal.accent; ctx.lineWidth = 1.4; ctx.stroke();
    // Mini hedge swatch.
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 ? cfg.pal.wallMid : cfg.pal.wallLight;
      ctx.beginPath();
      ctx.arc(gx + 38 + c * 17, gy + 26 + r * 17, 8.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = cfg.pal.flower;
    ctx.beginPath(); ctx.arc(gx + 46, gy + 30, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(gx + 80, gy + 58, 3, 0, Math.PI * 2); ctx.fill();
    text(cfg.name, gx + 118, gy + 28, { size: 16, font: SERIF, weight: 700, color: '#ffe9b0' });
    text(cfg.sub, gx + 118, gy + 50, { size: 12.5, color: '#cfe8d8', weight: 500 });
    text(`${cfg.cols * 2 + 1}×${cfg.rows * 2 + 1} · ${cfg.keys} key${cfg.keys > 1 ? 's' : ''} · ${cfg.stars}★ · ${cfg.wardens} wardens`,
      gx + 118, gy + 70, { size: 12, color: cfg.pal.accent, weight: 700 });
  });
  text('an original maze · procedural art & sound', gx + gw / 2, py + ph - 24,
    { size: 11.5, color: '#9fc4ab', weight: 500, align: 'center' });
}

function drawComplete() {
  dimAll(0.45);
  const cfg = GARDENS[game.level];
  const px = VIEW_W / 2 - 270, py = 196, pw = 540, ph = 380;
  panel(px, py, pw, ph, 'rgba(9,26,19,0.95)', 'rgba(140,255,190,0.6)');
  drawLantern(px + pw / 2, py + 62, 1.5);
  text('GARDEN LIT!', px + pw / 2, py + 124,
    { size: 40, font: SERIF, weight: 700, color: '#8cffbe', align: 'center', spacing: 2 });
  text(`${cfg.name} — cleared`, px + pw / 2, py + 158,
    { size: 16, color: '#cfe8d8', weight: 500, align: 'center' });
  const rows = [
    ['⏱ Time', fmtTime(game.levelTime)],
    ['👣 Steps', String(game.levelSteps)],
    ['★ Stars', `${game.starsGot} / ${cfg.stars}`],
    ['🗺 Map explored', `${exploredPct()}%`],
    ['♥ Hearts left', String(game.hearts)],
  ];
  rows.forEach(([label, value], i) => {
    const ry = py + 196 + i * 34;
    text(label, px + 90, ry, { size: 16, color: '#b7d8c2', weight: 600 });
    text(value, px + pw - 90, ry, { size: 17, color: '#ffe9b0', weight: 800, align: 'right' });
  });
  addButton(px + pw / 2 - 160, py + ph - 74, 320, 52,
    `NEXT: ${GARDENS[game.level + 1].name.split('·')[1].trim().toUpperCase()} →`,
    nextLevel, { primary: true, size: 16 });
}

function lanternRating() {
  const starRatio = game.totals.starsMax ? game.totals.stars / game.totals.starsMax : 0;
  if (starRatio > 0.85 && game.totals.time < 900) return 5;
  if (starRatio > 0.65) return 4;
  if (starRatio > 0.4) return 3;
  if (starRatio > 0.2) return 2;
  return 1;
}

function drawVictory() {
  dimAll(0.64);
  const px = W / 2 - 330, py = 96, pw = 660, ph = 608;
  panel(px, py, pw, ph, 'rgba(20,26,14,0.95)', 'rgba(255,217,160,0.65)');
  for (let i = 0; i < 5; i++) {
    ctx.globalAlpha = i < lanternRating() ? 1 : 0.25;
    drawLantern(px + pw / 2 - 104 + i * 52, py + 72, 1.25);
    ctx.globalAlpha = 1;
  }
  text('DAWN BREAKS', px + pw / 2, py + 146,
    { size: 52, font: SERIF, weight: 700, color: '#ffd9a0', align: 'center', spacing: 3 });
  text('Every hedge is lit, every gate walked through.', px + pw / 2, py + 188,
    { size: 17, color: '#f4ead2', weight: 500, align: 'center' });
  text('The keeper hangs up the lantern — until tonight.', px + pw / 2, py + 214,
    { size: 17, color: '#f4ead2', weight: 500, align: 'center' });
  const rows = [
    ['⏱ Total time', fmtTime(game.totals.time)],
    ['👣 Total steps', String(game.totals.steps)],
    ['★ Fallen stars', `${game.totals.stars} / ${game.totals.starsMax}`],
    ['🏮 Lantern rating', `${lanternRating()} of 5 lanterns`],
    ['🌅 Gardens cleared', '5 of 5'],
  ];
  rows.forEach(([label, value], i) => {
    const ry = py + 266 + i * 42;
    rr(px + 80, ry - 17, pw - 160, 36, 9);
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fill();
    text(label, px + 104, ry + 1, { size: 16.5, color: '#cfe8d8', weight: 600 });
    text(value, px + pw - 104, ry + 1, { size: 17.5, color: '#ffe9b0', weight: 800, align: 'right' });
  });
  addButton(px + pw / 2 - 170, py + ph - 92, 340, 58, '🏮  WALK THE ROUND AGAIN',
    () => { game.state = 'title'; }, { primary: true, size: 17 });
}

function drawGameOver() {
  dimAll(0.6);
  const px = VIEW_W / 2 - 270, py = 226, pw = 540, ph = 320;
  panel(px, py, pw, ph, 'rgba(24,12,16,0.95)', 'rgba(255,143,171,0.55)');
  text('THE LANTERN WENT OUT', px + pw / 2, py + 74,
    { size: 33, font: SERIF, weight: 700, color: '#ffb3c6', align: 'center' });
  text(`${GARDENS[game.level].name} keeps its key a little longer.`, px + pw / 2, py + 114,
    { size: 15.5, color: '#f4ead2', weight: 500, align: 'center' });
  text(`You explored ${exploredPct()}% of the map in ${fmtTime(game.levelTime)} · ${game.levelSteps} steps · ${game.starsGot} stars.`,
    px + pw / 2, py + 146, { size: 14.5, color: '#cfe8d8', weight: 500, align: 'center' });
  addButton(px + 60, py + ph - 84, 196, 52, '↻ RELIGHT (R)', () => {
    startLevel(game.level); game.state = 'playing';
  }, { primary: true, size: 15 });
  addButton(px + pw - 256, py + ph - 84, 196, 52, '⌂ TITLE', () => { game.state = 'title'; }, { size: 15 });
}

function drawPaused() {
  dimAll(0.5);
  const px = VIEW_W / 2 - 220, py = 268, pw = 440, ph = 264;
  panel(px, py, pw, ph, 'rgba(9,26,19,0.95)', 'rgba(255,214,140,0.55)');
  text('PAUSED', px + pw / 2, py + 62,
    { size: 38, font: SERIF, weight: 700, color: '#ffe9b0', align: 'center', spacing: 4 });
  text('The fireflies wait with you.', px + pw / 2, py + 100,
    { size: 15, color: '#cfe8d8', weight: 500, align: 'center' });
  addButton(px + 70, py + 132, 300, 50, '▶ KEEP WALKING', () => { game.state = 'playing'; },
    { primary: true, size: 16 });
  addButton(px + 70, py + 194, 144, 44, '↻ RESTART', () => {
    startLevel(game.level); game.state = 'playing';
  }, { size: 14 });
  addButton(px + pw - 214, py + 194, 144, 44, '⌂ TITLE', () => { game.state = 'title'; }, { size: 14 });
}

// ---------- screenshot presets (?shot=…) ----------
// Real states of the real game, posed deterministically for the dossier:
// title screen, mid-garden with a half-filled map, the ember garden with
// the gate open, and the dawn victory.
function exploreAlong(path, upto, branchWalks, rng) {
  const g = game.garden;
  for (let i = 0; i <= Math.min(upto, path.length - 1); i++) {
    revealAround(path[i][0] + 0.5, path[i][1] + 0.5);
  }
  for (let b = 0; b < branchWalks; b++) {
    let [x, y] = path[Math.floor(rng() * Math.min(upto + 1, path.length))];
    for (let s = 0; s < 14; s++) {
      revealAround(x + 0.5, y + 0.5);
      const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([dx, dy]) => [x + dx, y + dy])
        .filter(([nx, ny]) => nx > 0 && ny > 0 && nx < g.w - 1 && ny < g.h - 1 && g.grid[ny][nx] === 0);
      if (!options.length) break;
      [x, y] = options[Math.floor(rng() * options.length)];
    }
  }
}

function setupShot() {
  const rng = mulberry32(4242);
  game.t = 2.35;
  if (SHOT === 'title') {
    startLevel(0, false);
    exploreAlong(game.garden.solution, 16, 10, rng);
    const [x, y] = game.garden.solution[9];
    game.player.x = x + 0.5; game.player.y = y + 0.5;
    game.state = 'title';
  } else if (SHOT === 'play') {
    startLevel(0, false);
    const sol = game.garden.solution;
    const at = Math.floor(sol.length * 0.52);
    exploreAlong(sol, at, 7, rng);
    game.player.x = sol[at][0] + 0.5; game.player.y = sol[at][1] + 0.5;
    game.player.face = 1;
    game.garden.stars.slice(0, 3).forEach((s) => { s.got = true; });
    game.starsGot = 3;
    game.levelTime = 87; game.levelSteps = 142; game.hearts = 3;
    const wAt = sol[Math.min(sol.length - 1, at + 7)];
    if (game.wardens[0]) { game.wardens[0].x = wAt[0] + 0.5; game.wardens[0].y = wAt[1] + 0.5; }
    game.state = 'playing';
    say('Golden key still hidden — your map fills in as you explore.');
    game.messageUntil = 999;
  } else if (SHOT === 'ember') {
    startLevel(2, false);
    const sol = game.garden.solution;
    const at = Math.max(0, sol.length - 5);
    exploreAlong(sol, sol.length - 1, 11, rng);
    game.player.x = sol[at][0] + 0.5; game.player.y = sol[at][1] + 0.5;
    game.player.face = 1;
    game.garden.keys.forEach((k) => { k.got = true; });
    game.keysHeld = GARDENS[2].keys;
    game.garden.stars.slice(0, 5).forEach((s) => { s.got = true; });
    game.starsGot = 5;
    game.levelTime = 243; game.levelSteps = 386; game.hearts = 2;
    const wAt = sol[Math.max(0, at - 8)];
    if (game.wardens[0]) { game.wardens[0].x = wAt[0] + 0.5; game.wardens[0].y = wAt[1] + 0.5; }
    const wAt2 = sol[Math.max(0, at - 14)];
    if (game.wardens[1]) { game.wardens[1].x = wAt2[0] + 0.5; game.wardens[1].y = wAt2[1] + 0.5; }
    game.state = 'playing';
    say('Every key found — the EXIT gate is open. Follow your map!');
    game.messageUntil = 999;
  } else if (SHOT === 'victory') {
    startLevel(4, false);
    exploreAlong(game.garden.solution, game.garden.solution.length - 1, 40, rng);
    game.totals = { time: 1284, steps: 2147, stars: 31, starsMax: 35 };
    game.levelTime = 342; game.levelSteps = 612; game.starsGot = 8;
    game.keysHeld = GARDENS[4].keys;
    game.garden.keys.forEach((k) => { k.got = true; });
    const pal = GARDENS[4].pal;
    for (let i = 0; i < 130; i++) {
      game.particles.push({
        x: rng() * (W / TILE), y: rng() * (H / TILE),
        vx: 0, vy: 0, life: 99, age: 0,
        color: [pal.flower, pal.flower2, '#ffffff', pal.accent][i % 4],
        size: 2.5 + rng() * 3.5, petal: true,
      });
    }
    game.state = 'victory';
  }
}

// ---------- main loop ----------
function fitCanvas() {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

startLevel(0, false);
game.state = 'title';
if (SHOT) setupShot();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!SHOT) {
    game.t += dt;
    update(dt);
    // Ambient particles keep drifting on overlay screens.
    if (game.state !== 'playing') {
      for (const pt of game.particles) {
        pt.age += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
        if (pt.petal) pt.x += Math.sin(game.t * 2 + pt.y) * dt * 0.4;
      }
      game.particles = game.particles.filter((pt) => pt.age < pt.life);
    }
  }
  game.buttons = [];
  drawWorld();
  drawSidebar();
  drawTopBar();
  drawMessage();
  if (game.state === 'title') drawTitle();
  else if (game.state === 'complete') drawComplete();
  else if (game.state === 'victory') drawVictory();
  else if (game.state === 'gameover') drawGameOver();
  else if (game.state === 'paused') drawPaused();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
