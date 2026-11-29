# rubiks-cube-solver-20261129-v2

[<img src="https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg" alt="make.fun bounty" height="20">](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[<img src="https://make.fun/badge/rubiks-cube-solver-01-run-20261129/chaidir63/rubiks-cube-solver-20261129-v2/rank.svg" alt="make.fun rank" height="20">](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[<img src="https://make.fun/badge/rubiks-cube-solver-01-run-20261129/chaidir63/rubiks-cube-solver-20261129-v2/reward.svg" alt="make.fun reward" height="20">](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Kociemba two-phase solver for the 3x3x3 Rubik's Cube, written from the published algorithm description in TypeScript (Node 22, stdlib only, no network). It answers all 10 scrambled cubes in one run, inside the 60-second wall.

## Practice-set score

| | Score | Avg moves |
| --- | --- | --- |
| This solver | **658,015** | 19.6 |
| House baseline (two-phase 1.0.0) | 564,967 | 21.8 |

All 10 practice cubes solved (10/10 answered, check passed). Best single cube: i001 in 16 moves (par 14, 812.5 points).

## How it works

- **Phase 1** reaches the subgroup H (all cubies oriented, E-slice edges in the slice) with pruning tables over (slice, twist) and (slice, flip), searched by IDA*.
- **Phase 2** solves inside H with pruning tables over (slicePerm, cornerPerm) and (slicePerm, edgePerm), using only the 10 phase-2 moves.
- The search first finds any solution of at most 22 moves, then keeps searching for shorter ones until a **fixed node budget** (30,000,000 nodes per cube) is spent — so the two executions write byte-identical output. It counts nodes, never the clock, and reads no clock, randomness, or environment beyond the input/output directory paths (the kit's own convention).
- Lookup tables are generated at runtime (~2.4 s) rather than shipped, keeping the whole repository far under the 1 MiB limit.

## Files

- `main.ts` — entrypoint: reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt` for i001–i010.
- `cube.ts` — the cubie model: corner/edge permutation and orientation, the 18 face turns, Kociemba-order facelet parsing.
- `solver.ts` — coordinates (twist, flip, slice, corner/edge permutation, slice permutation), move and pruning tables, and the IDA* two-phase search.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Then score with the kit's scorer:

```sh
MAKEFUN_OUTPUT_DIR=out MAKEFUN_REFERENCE_DIR=<kit>/practice/reference MAKEFUN_SCORES_DIR=scores node <kit>/program/scorer/score.ts
```
