# The Lantern Keeper's Hedge

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

![rank](https://make.fun/badge/best-maze-game-20261212-1200/bal-mond/maze-game-20261212/rank.svg)
![reward](https://make.fun/badge/best-maze-game-20261212-1200/bal-mond/maze-game-20261212/reward.svg)

An original maze game for make.fun's **best-maze-game-20261212-1200** bounty.
You are the keeper who lights the hedge mazes at dusk: five gardens to clear
before dawn, each one larger, darker, and better guarded than the last.

## The five gardens

| Garden | Maze | Keys | Stars | Moth wardens |
| --- | --- | --- | --- | --- |
| I · The Dusk Hedge | 19×15 | 1 | 5 | 1 |
| II · Rosewater Flood | 23×17 | 1 | 6 | 2 |
| III · The Ember Conservatory | 27×19 | 2 | 7 | 3 |
| IV · Moonlit Topiary | 31×21 | 2 | 8 | 4 |
| V · The Dawn Gate | 35×25 | 2 | 9 | 5 |

Every garden is a seeded recursive-backtracker maze, lightly braided so
routes loop and shortcuts reward a well-filled map. Each has its own hour of
the evening and its own palette — teal dusk, rosewater pink, ember orange,
moonlit indigo, dawn peach.

## How it plays

- **A maze you can see** — layered procedural hedge foliage with flowers,
  stone-and-moss paths, fireflies, and a warm pool of lantern light that
  falls off into dusk at the edges.
- **A way out worth finding** — the golden **EXIT gate** stands on the
  farthest tile of each maze, signed and glowing, but it only opens once you
  hold every **golden key** hidden in the dead ends.
- **A map that fills as you go** — the sidebar minimap starts as deep dusk
  and inks in only where you have walked, with an explored-% bar. Keys and
  stars appear on it once seen; the EXIT ring calls to you once the gate is
  open.
- **A run that is timed and counted** — per-garden timer, step counter, star
  tally, key pips, and hearts, all in a dense HUD; totals and a five-lantern
  rating at dawn.
- **Hazards** — moth wardens patrol the paths and drift toward your light;
  thorn beds with red berries cost a heart. Lantern oil widens your light,
  hearts mend you.
- **Controls** — WASD / arrow keys to walk, mouse click to pathfind-stroll
  to a tile, Shift to hurry, P pause, R restart, M mute, 1/2/3 difficulty
  (Gentle Dusk / Keeper's Round / Nightfall).
- **Screens** — title with difficulty cards and the five gardens, pause,
  level-complete stats, game over, and a petal-rain dawn victory.
- **Sound** — fully procedural WebAudio: plucked pickups, key arpeggios, gate
  chimes, footsteps, thorn rustles, and a slow dusk pad. No audio files.

## Tech

Static files only, no build step, no network, no libraries. `game/index.html`
loads three ES modules: `src/main.js` (game, rendering, HUD, screens),
`src/maze.js` (seeded generation, BFS pathfinding), `src/audio.js`
(procedural sound). All art is drawn on canvas at runtime.

Run locally: `node serve.ts`, then open http://localhost:8080.
Hand in: `MAKEFUN_OUTPUT_DIR=out node main.ts` copies `game/` and
`screenshots/` and writes `dossier.json` via `vendor/makefun-game.ts`.

Screenshots are real renders of the game through its deterministic
`?shot=title|play|ember|victory` presets.
