// Rubik's Cube solver entry for rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase solver (cube.ts + solver.ts), written from the published
// algorithm description. Each cube gets a fixed node budget, so the two
// executions write identical bytes: the search counts nodes, never the clock,
// and reads no clock, randomness, or environment beyond the input/output
// directory paths (the kit's own convention).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube } from './cube.ts';
import { initTables, movesToString, solve } from './solver.ts';

// Fixed work per cube: 30,000,000 search nodes. The first solution costs
// ~2-5M nodes on the practice set; the rest shortens it. Ten cubes at this
// budget run in ~21s locally, well inside the 60s wall.
const NODES_PER_CUBE = 30_000_000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const { moves } = solve(cube, NODES_PER_CUBE);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves === null ? '' : movesToString(moves)) + '\n');
}
