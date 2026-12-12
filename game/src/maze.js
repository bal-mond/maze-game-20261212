// Maze generation for The Lantern Keeper's Hedge.
// Seeded recursive-backtracker over a cell lattice, lightly braided so the
// garden has loops and shortcuts, then dressed with an exit gate at the
// farthest reachable tile, golden keys in dead ends, collectible stars,
// thorn traps off the solution path, and patrol spawns for the moth wardens.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic per-tile hash in [0,1): foliage, flowers and stone speckle
// stay put between frames without storing a decoration table.
export function tileHash(x, y, salt = 0) {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(salt + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function bfsPath(grid, w, h, sx, sy, tx, ty) {
  if (sx === tx && sy === ty) return [[sx, sy]];
  const prev = new Map();
  const seen = new Set([sy * w + sx]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (grid[ny][nx] === 1 || seen.has(ny * w + nx)) continue;
      seen.add(ny * w + nx);
      prev.set(ny * w + nx, [x, y]);
      if (nx === tx && ny === ty) {
        const path = [[tx, ty]];
        let cur = [tx, ty];
        while (!(cur[0] === sx && cur[1] === sy)) {
          cur = prev.get(cur[1] * w + cur[0]);
          path.push(cur);
        }
        return path.reverse();
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

export function bfsDistances(grid, w, h, sx, sy) {
  const dist = Array.from({ length: h }, () => new Array(w).fill(-1));
  dist[sy][sx] = 0;
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (grid[ny][nx] === 1 || dist[ny][nx] !== -1) continue;
      dist[ny][nx] = dist[y][x] + 1;
      queue.push([nx, ny]);
    }
  }
  return dist;
}

/**
 * Build one garden. cols/rows are maze cells; the tile grid is 2n+1.
 * Returns { grid, w, h, start, exit, solution, keys, stars, thorns,
 *           lanterns, hearts, wardenSpawns, deadEnds }.
 */
export function generateGarden(cols, rows, seed, opts) {
  const rng = mulberry32(seed);
  const w = cols * 2 + 1, h = rows * 2 + 1;
  const grid = Array.from({ length: h }, () => new Array(w).fill(1));

  // Recursive backtracker (iterative) over the cell lattice.
  const visited = Array.from({ length: rows }, () => new Array(cols).fill(false));
  const stack = [[0, rows - 1]];
  visited[rows - 1][0] = true;
  grid[(rows - 1) * 2 + 1][1] = 0;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = DIRS
      .map(([dx, dy]) => [cx + dx, cy + dy, dx, dy])
      .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < cols && ny < rows && !visited[ny][nx]);
    if (!options.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = options[Math.floor(rng() * options.length)];
    grid[cy * 2 + 1 + dy][cx * 2 + 1 + dx] = 0;      // knock the hedge between
    grid[ny * 2 + 1][nx * 2 + 1] = 0;
    visited[ny][nx] = true;
    stack.push([nx, ny]);
  }

  // Braid: open a few extra hedges so routes loop instead of dead-ending
  // everywhere — shortcuts reward a filled-in map.
  let braided = 0;
  for (let y = 1; y < h - 1 && braided < opts.braid; y++) {
    for (let x = 1; x < w - 1 && braided < opts.braid; x++) {
      if (grid[y][x] !== 1) continue;
      const horiz = grid[y][x - 1] === 0 && grid[y][x + 1] === 0;
      const vert = grid[y - 1][x] === 0 && grid[y + 1][x] === 0;
      if ((horiz !== vert) && rng() < 0.16) { grid[y][x] = 0; braided++; }
    }
  }

  const start = { x: 1, y: h - 2 };
  const dist = bfsDistances(grid, w, h, start.x, start.y);

  // The exit gate stands on the farthest reachable tile: worth finding.
  let exit = start, best = -1;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (dist[y][x] > best) { best = dist[y][x]; exit = { x, y }; }
  }
  const solution = bfsPath(grid, w, h, start.x, start.y, exit.x, exit.y);
  const onSolution = new Set(solution.map(([x, y]) => y * w + x));

  const floorTiles = [];
  const deadEnds = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (grid[y][x] !== 0) continue;
    floorTiles.push({ x, y, d: dist[y][x] });
    const open = DIRS.filter(([dx, dy]) => grid[y + dy][x + dx] === 0).length;
    if (open === 1 && !(x === start.x && y === start.y) && !(x === exit.x && y === exit.y)) {
      deadEnds.push({ x, y, d: dist[y][x] });
    }
  }
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  const taken = new Set([start.y * w + start.x, exit.y * w + exit.x]);
  const claim = (pool, n, minDist, spread = 3) => {
    const picked = [];
    for (const t of shuffle([...pool])) {
      if (picked.length >= n) break;
      if (t.d < minDist || taken.has(t.y * w + t.x)) continue;
      if (picked.some((p) => Math.abs(p.x - t.x) + Math.abs(p.y - t.y) < spread)) continue;
      picked.push(t); taken.add(t.y * w + t.x);
    }
    // Second pass without the spread rule if the garden is tight.
    for (const t of pool) {
      if (picked.length >= n) break;
      if (t.d < minDist || taken.has(t.y * w + t.x)) continue;
      picked.push(t); taken.add(t.y * w + t.x);
    }
    return picked.map(({ x, y }) => ({ x, y }));
  };

  // Keys hide in far dead ends; stars reward detours; thorns punish the
  // careless off-path wanderer; lantern oil widens your light.
  const farEnds = deadEnds.filter((t) => t.d > best * 0.35);
  const keys = claim(farEnds.length >= opts.keys ? farEnds : floorTiles, opts.keys, 6, 6);
  const stars = claim(floorTiles, opts.stars, 4, 4);
  const offPath = floorTiles.filter((t) => !onSolution.has(t.y * w + t.x));
  const thorns = claim(offPath.length >= opts.thorns ? offPath : floorTiles, opts.thorns, 7, 4);
  const lanterns = claim(floorTiles, opts.lanterns, 8, 8);
  const hearts = claim(deadEnds, opts.hearts, 10, 8);
  const wardenSpawns = claim(floorTiles, opts.wardens, Math.floor(best * 0.45), 7);

  return { grid, w, h, start, exit, solution, keys, stars, thorns, lanterns, hearts, wardenSpawns, deadEnds };
}
