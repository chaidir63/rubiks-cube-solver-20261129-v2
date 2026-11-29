// Kociemba two-phase solver for the 3x3x3 cube, written from the published
// algorithm description. Phase 1 reaches the subgroup H (all cubies oriented,
// E-slice edges in the slice) with pruning tables (slice,twist) and
// (slice,flip); phase 2 solves inside H with pruning tables (slicePerm,
// cornerPerm) and (slicePerm, edgePerm). The search counts nodes, never the
// clock, so two runs write identical bytes. It first finds any solution, then
// keeps searching for shorter ones until the node budget is spent.

import { Cube, moveName } from './cube.ts';

// ---------------------------------------------------------------- combinatorics

const Cnk = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) {
    s = (s * (n - i)) / (i + 1);
  }
  return s;
};
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

/** Lehmer code of a permutation (values 0..n-1, distinct). */
function permToIndex(perm: ReadonlyArray<number>): number {
  const n = perm.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
/** Inverse Lehmer code. */
function indexToPerm(index: number, n: number): number[] {
  const pool: number[] = [];
  for (let i = 0; i < n; i++) pool.push(i);
  const out: number[] = [];
  let rest = index;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (rest / f) | 0;
    rest -= k * f;
    out.push(pool.splice(k, 1)[0]);
  }
  return out;
}

/** Combination index of the 8 positions (sorted) of the U/D edges, 0..494. */
function combIndex(pos: ReadonlyArray<number>): number {
  let idx = 0;
  for (let i = 0; i < 8; i++) idx += Cnk(pos[i], i + 1);
  return idx;
}
/** Inverse: the 8 sorted positions for a combination index (colex unranking). */
function combPositions(index: number): number[] {
  const pos: number[] = new Array(8);
  let rest = index;
  let prev = 12; // exclusive upper bound for the next (smaller) position
  for (let i = 8; i >= 1; i--) {
    let p = i - 1; // smallest value the i-th element can take
    while (p + 1 < prev && Cnk(p + 1, i) <= rest) p++;
    pos[i - 1] = p;
    rest -= Cnk(p, i);
    prev = p;
  }
  return pos;
}

// ---------------------------------------------------------------- coordinates

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_CP = 40320;
const N_EP = 40320;
const N_SP = 24;

function getTwist(c: Cube): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + c.co[i];
  return v;
}
function getFlip(c: Cube): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i];
  return v;
}
function getSlice(c: Cube): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] < 8) pos.push(i);
  return combIndex(pos);
}
function getCornerPerm(c: Cube): number {
  return permToIndex(c.cp);
}
function getEdgePermUD(c: Cube): number {
  return permToIndex(c.ep.slice(0, 8));
}
function getSlicePerm(c: Cube): number {
  return permToIndex([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8]);
}

function setTwist(v: number): Cube {
  const c = new Cube();
  let rest = v;
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = rest % 3;
    sum += c.co[i];
    rest = (rest / 3) | 0;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function setFlip(v: number): Cube {
  const c = new Cube();
  let rest = v;
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = rest % 2;
    sum += c.eo[i];
    rest = (rest / 2) | 0;
  }
  c.eo[11] = (2 - (sum % 2)) % 2;
  return c;
}
function setSlice(v: number): Cube {
  const c = new Cube();
  const pos = combPositions(v);
  const posSet = new Set(pos);
  let ud = 0;
  let sl = 8;
  for (let i = 0; i < 12; i++) {
    c.ep[i] = posSet.has(i) ? ud++ : sl++;
  }
  return c;
}
function setCornerPerm(v: number): Cube {
  const c = new Cube();
  c.cp = indexToPerm(v, 8);
  return c;
}
function setEdgePermUD(v: number): Cube {
  const c = new Cube();
  const p = indexToPerm(v, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  return c;
}
function setSlicePerm(v: number): Cube {
  const c = new Cube();
  const p = indexToPerm(v, 4);
  for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8;
  return c;
}

// ---------------------------------------------------------------- move tables

// Phase-2 moves: U,U2,U', D,D2,D', R2, L2, F2, B2 (move numbers).
export const MOVES2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const N_MOVES2 = MOVES2.length;
// Index of a move number in MOVES2, or -1.
const MOVES2_INDEX = new Int8Array(18).fill(-1);
for (let k = 0; k < N_MOVES2; k++) MOVES2_INDEX[MOVES2[k]] = k;

let twistMove: Int32Array;
let flipMove: Int32Array;
let sliceMove: Int32Array;
let cpMove: Int32Array; // [40320][10]
let epMove: Int32Array; // [40320][10]
let spMove: Int32Array; // [24][10]

function buildMoveTables(): void {
  twistMove = new Int32Array(N_TWIST * 18);
  for (let v = 0; v < N_TWIST; v++) {
    for (let m = 0; m < 18; m++) {
      twistMove[v * 18 + m] = getTwist(setTwist(v).turn(m));
    }
  }
  flipMove = new Int32Array(N_FLIP * 18);
  for (let v = 0; v < N_FLIP; v++) {
    for (let m = 0; m < 18; m++) {
      flipMove[v * 18 + m] = getFlip(setFlip(v).turn(m));
    }
  }
  sliceMove = new Int32Array(N_SLICE * 18);
  for (let v = 0; v < N_SLICE; v++) {
    for (let m = 0; m < 18; m++) {
      sliceMove[v * 18 + m] = getSlice(setSlice(v).turn(m));
    }
  }
  cpMove = new Int32Array(N_CP * N_MOVES2);
  for (let v = 0; v < N_CP; v++) {
    for (let k = 0; k < N_MOVES2; k++) {
      cpMove[v * N_MOVES2 + k] = getCornerPerm(setCornerPerm(v).turn(MOVES2[k]));
    }
  }
  epMove = new Int32Array(N_EP * N_MOVES2);
  for (let v = 0; v < N_EP; v++) {
    for (let k = 0; k < N_MOVES2; k++) {
      epMove[v * N_MOVES2 + k] = getEdgePermUD(setEdgePermUD(v).turn(MOVES2[k]));
    }
  }
  spMove = new Int32Array(N_SP * N_MOVES2);
  for (let v = 0; v < N_SP; v++) {
    for (let k = 0; k < N_MOVES2; k++) {
      spMove[v * N_MOVES2 + k] = getSlicePerm(setSlicePerm(v).turn(MOVES2[k]));
    }
  }
}

// ---------------------------------------------------------------- pruning tables

let prunSliceTwist: Uint8Array; // [495][2187]
let prunSliceFlip: Uint8Array; // [495][2048]
let prunSliceCP: Uint8Array; // [24][40320]
let prunSliceEP: Uint8Array; // [24][40320]

function bfsPruning(
  size: number,
  moves: ReadonlyArray<number>,
  next: (state: number, m: number) => number,
): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = table[s];
    for (let i = 0; i < moves.length; i++) {
      const t = next(s, moves[i]);
      if (table[t] === 255) {
        table[t] = d + 1;
        queue[tail++] = t;
      }
    }
  }
  return table;
}

const ALL18: number[] = [];
for (let m = 0; m < 18; m++) ALL18.push(m);

function buildPruningTables(): void {
  prunSliceTwist = bfsPruning(N_SLICE * N_TWIST, ALL18, (i, m) => {
    const slice = (i / N_TWIST) | 0;
    const twist = i % N_TWIST;
    return sliceMove[slice * 18 + m] * N_TWIST + twistMove[twist * 18 + m];
  });
  prunSliceFlip = bfsPruning(N_SLICE * N_FLIP, ALL18, (i, m) => {
    const slice = (i / N_FLIP) | 0;
    const flip = i % N_FLIP;
    return sliceMove[slice * 18 + m] * N_FLIP + flipMove[flip * 18 + m];
  });
  prunSliceCP = bfsPruning(N_SP * N_CP, MOVES2, (i, m) => {
    const sp = (i / N_CP) | 0;
    const cp = i % N_CP;
    const k = MOVES2_INDEX[m];
    return spMove[sp * N_MOVES2 + k] * N_CP + cpMove[cp * N_MOVES2 + k];
  });
  prunSliceEP = bfsPruning(N_SP * N_EP, MOVES2, (i, m) => {
    const sp = (i / N_EP) | 0;
    const ep = i % N_EP;
    const k = MOVES2_INDEX[m];
    return spMove[sp * N_MOVES2 + k] * N_EP + epMove[ep * N_MOVES2 + k];
  });
}

let tablesReady = false;
export function initTables(): void {
  if (tablesReady) return;
  buildMoveTables();
  buildPruningTables();
  tablesReady = true;
}

// Diagnostic: table fill counts and the phase-1 lower bound for a cube.
export function debugInfo(cube: Cube): {
  flip: number;
  twist: number;
  slice: number;
  dist1: number;
  fillTwist: number;
  fillFlip: number;
  fillCP: number;
  fillEP: number;
} {
  initTables();
  const flip = getFlip(cube);
  const twist = getTwist(cube);
  const slice = getSlice(cube);
  const count = (t: Uint8Array): number => {
    let n = 0;
    for (let i = 0; i < t.length; i++) if (t[i] !== 255) n++;
    return n;
  };
  return {
    flip,
    twist,
    slice,
    dist1: Math.max(prunSliceFlip[slice * N_FLIP + flip], prunSliceTwist[slice * N_TWIST + twist]),
    fillTwist: count(prunSliceTwist),
    fillFlip: count(prunSliceFlip),
    fillCP: count(prunSliceCP),
    fillEP: count(prunSliceEP),
  };
}

// ---------------------------------------------------------------- move restrictions

// A move on face g is allowed after faces `last` then `last2` (6 = none) when
// g is not `last`, and not on the axis of `last` when `last` and `last2` share
// an axis (three in a row on one axis collapses). Faces 0,3 share axis 0;
// 1,4 axis 1; 2,5 axis 2.
function allowedMoves(moves: ReadonlyArray<number>, last: number, last2: number): number[] {
  const out: number[] = [];
  const axis = (f: number): number => f % 3;
  for (const m of moves) {
    const g = (m / 3) | 0;
    if (g === last) continue;
    if (last !== 6 && last2 !== 6 && axis(last) === axis(last2) && axis(g) === axis(last)) continue;
    out.push(m);
  }
  return out;
}
// Precomputed next-move lists, indexed by (last, last2) with 6 = none.
const NEXT1: number[][][] = [];
const NEXT2: number[][][] = [];
for (let last = 0; last <= 6; last++) {
  NEXT1[last] = [];
  NEXT2[last] = [];
  for (let last2 = 0; last2 <= 6; last2++) {
    NEXT1[last][last2] = allowedMoves(ALL18, last, last2);
    NEXT2[last][last2] = allowedMoves(MOVES2, last, last2);
  }
}

// ---------------------------------------------------------------- search

export interface SolveResult {
  moves: number[] | null;
  nodes: number;
}

export function solve(cube: Cube, nodeBudget: number): SolveResult {
  initTables();
  const flip0 = getFlip(cube);
  const twist0 = getTwist(cube);
  const slice0 = getSlice(cube);

  const path = new Int8Array(64);
  let spent = 0;
  let stop = false;

  const dist1 = (flip: number, twist: number, slice: number): number => {
    const a = prunSliceFlip[slice * N_FLIP + flip];
    const b = prunSliceTwist[slice * N_TWIST + twist];
    return a > b ? a : b;
  };
  const dist2 = (sp: number, cp: number, ep: number): number => {
    const a = prunSliceCP[sp * N_CP + cp];
    const b = prunSliceEP[sp * N_EP + ep];
    return a > b ? a : b;
  };

  // Phase 2: DFS from an H state, at most `togo` moves. Writes moves at
  // path[depth..]. Returns true when the cube is solved within `togo`.
  function phase2(depth: number, togo: number, sp: number, cp: number, ep: number, last: number, last2: number): boolean {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return sp === 0 && cp === 0 && ep === 0;
    if (dist2(sp, cp, ep) > togo) return false;
    const next = NEXT2[last][last2];
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      const k = MOVES2_INDEX[m];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          spMove[sp * N_MOVES2 + k],
          cpMove[cp * N_MOVES2 + k],
          epMove[ep * N_MOVES2 + k],
          (m / 3) | 0,
          last,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  // From a phase-1 solution of depth d1 (path[0..d1)), run phase 2 with at
  // most maxTotal-d1 moves. On success, `found` holds the full solution.
  // The H state's phase-2 coordinates come from replaying the path on the
  // cube itself, since phase-1 moves are not all phase-2 moves.
  function startPhase2(d1: number, maxTotal: number, found: { moves: number[] | null }): boolean {
    const h = cube.clone();
    for (let i = 0; i < d1; i++) h.turn(path[i]);
    const sp = getSlicePerm(h);
    const cp = getCornerPerm(h);
    const ep = getEdgePermUD(h);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const last2 = d1 < 2 ? 6 : (path[d1 - 2] / 3) | 0;
    const d2min = dist2(sp, cp, ep);
    for (let d2 = d2min; d1 + d2 <= maxTotal; d2++) {
      if (phase2(d1, d2, sp, cp, ep, last, last2)) {
        found.moves = Array.from(path.subarray(0, d1 + d2));
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  // Phase 1: DFS to depth `togo`, tracking flip/twist/slice. At togo 0 in H,
  // try phase 2. Returns true when a solution within maxTotal was recorded.
  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number, last2: number, maxTotal: number, found: { moves: number[] | null }): boolean {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0) {
        return startPhase2(depth, maxTotal, found);
      }
      return false;
    }
    if (dist1(flip, twist, slice) > togo) return false;
    const next = NEXT1[last][last2];
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      path[depth] = m;
      if (
        phase1(
          depth + 1,
          togo - 1,
          flipMove[flip * 18 + m],
          twistMove[twist * 18 + m],
          sliceMove[slice * 18 + m],
          (m / 3) | 0,
          last,
          maxTotal,
          found,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  // One bounded search: a solution of total length at most maxTotal, or null.
  // Phase-1 depth runs from its lower bound upward; for each, phase 2 fills
  // the rest. Complete within the node budget: exhausting it returns null.
  function searchBounded(maxTotal: number): number[] | null {
    const found: { moves: number[] | null } = { moves: null };
    const d1min = dist1(flip0, twist0, slice0);
    for (let d1 = d1min; d1 <= maxTotal && !stop; d1++) {
      if (phase1(0, d1, flip0, twist0, slice0, 6, 6, maxTotal, found)) {
        return found.moves;
      }
    }
    return null;
  }

  // First, any solution of at most 22 moves.
  let best = searchBounded(22);
  // Then keep shortening while the budget lasts and a shorter one is found.
  // A failed attempt keeps the previous best (it is never discarded).
  while (!stop && best !== null && best.length > 1) {
    const shorter = searchBounded(best.length - 1);
    if (shorter === null) break;
    best = shorter;
  }
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

/** Move numbers as a space-separated string. */
export function movesToString(moves: ReadonlyArray<number>): string {
  return moves.map(moveName).join(' ');
}
