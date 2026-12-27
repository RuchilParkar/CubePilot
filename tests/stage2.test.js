import { describe, it, expect, beforeAll } from 'vitest';
import Cube from 'cubejs';
import { explainMove, invertMove } from '../src/cube/constants.js';
import { CubeState, generateScrambleMoves, SOLVED_FACELETS } from '../src/cube/cubeState.js';
import { applyMoveToFacelets3D } from '../src/cube/geometryMath.js';
import { SolutionPlaybackController } from '../src/cube/solutionController.js';
import { formatElapsedMs } from '../src/cube/timer.js';

function createSeededRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('Stage 2: Kociemba solver, 100 random scrambles, playback, and timer', () => {
  beforeAll(() => {
    Cube.initSolver();
  }, 30000);

  it('handles an already solved cube cleanly without generating moves', () => {
    const state = new CubeState();
    expect(state.isSolved()).toBe(true);

    // Confirm solver guard behavior for already solved standard cube
    const checkSolved = (cube) => {
      if (cube.isSolved()) {
        return { alreadySolved: true, algorithm: '', moves: [] };
      }
      const alg = cube.solve(22).trim();
      return {
        alreadySolved: false,
        algorithm: alg,
        moves: alg ? alg.split(/\s+/) : [],
      };
    };

    const res = checkSolved(state.cube);
    expect(res).toEqual({ alreadySolved: true, algorithm: '', moves: [] });

    // Also handle a whole-cube rotated solved cube (e.g. rotated by x y)
    const rotated = new Cube();
    rotated.move('x y');
    expect(rotated.isSolved()).toBe(true);
    expect(checkSolved(rotated)).toEqual({ alreadySolved: true, algorithm: '', moves: [] });
  });

  it('applies 100 random scrambles, solves every one, and checks the cube ends up solved', () => {
    const rng = createSeededRng(20261227);
    const totalTrials = 100;

    for (let trial = 0; trial < totalTrials; trial++) {
      const state = new CubeState();
      const scrambleLength = 18 + (trial % 8); // 18 to 25 moves
      const scramble = generateScrambleMoves(scrambleLength, rng);
      state.applyAlgorithm(scramble, { recordHistory: false });

      // Extremely rare chance a random scramble lands on solved, ensure scrambled
      if (state.isSolved()) {
        state.applyMove('R', { recordHistory: false });
      }
      expect(state.isSolved()).toBe(false);

      const scrambledFacelets = state.asString();
      const algorithm = state.cube.solve(22).trim();
      const solutionMoves = algorithm ? algorithm.split(/\s+/).filter(Boolean) : [];
      expect(solutionMoves.length).toBeGreaterThan(0);
      expect(solutionMoves.length).toBeLessThanOrEqual(22);

      // Apply solution moves one by one to both CubeState and 3D sticker simulator
      let facelets3D = scrambledFacelets;
      for (const move of solutionMoves) {
        state.applyMove(move);
        facelets3D = applyMoveToFacelets3D(facelets3D, move);
      }

      expect(state.isSolved(), `Trial ${trial} failed to end solved`).toBe(true);
      expect(state.asString()).toBe(SOLVED_FACELETS);
      expect(facelets3D).toBe(SOLVED_FACELETS);
    }
  }, 60000);

  it('controls solution playback (Next, Previous, Jump, Speed, Explanation)', () => {
    const startCube = new CubeState();
    startCube.applyAlgorithm("R U R' U'");
    const startFacelets = startCube.asString();

    const solAlg = startCube.cube.solve(22).trim();
    const moves = solAlg.split(/\s+/);

    const playback = new SolutionPlaybackController();
    playback.load({ startFacelets, moves, solveMs: 12 });

    expect(playback.hasSolution).toBe(true);
    expect(playback.isAtStart).toBe(true);
    expect(playback.isAtEnd).toBe(false);
    expect(playback.currentMove).toBe(moves[0]);
    expect(playback.currentExplanation).toBe(explainMove(moves[0]));

    const firstStep = playback.stepNext();
    expect(firstStep).toEqual({ move: moves[0], index: 0, cursor: 1 });
    expect(playback.isAtStart).toBe(false);

    const prevStep = playback.stepPrev();
    expect(prevStep).toEqual({
      move: invertMove(moves[0]),
      undoneMove: moves[0],
      index: 0,
      cursor: 0,
    });
    expect(playback.faceletsAtCursor(0)).toBe(startFacelets);

    // Jump directly to end and verify solved
    const atEnd = playback.jumpTo(moves.length);
    expect(atEnd.cursor).toBe(moves.length);
    expect(atEnd.facelets).toBe(SOLVED_FACELETS);
    expect(playback.isAtEnd).toBe(true);
    expect(playback.currentExplanation).toContain(`Solved in ${moves.length}`);

    playback.setSpeed(2);
    expect(playback.speed).toBe(2);
  });

  it('formats elapsed stopwatch milliseconds accurately', () => {
    expect(formatElapsedMs(0)).toBe('00:00.0');
    expect(formatElapsedMs(950)).toBe('00:00.9');
    expect(formatElapsedMs(12540)).toBe('00:12.5');
    expect(formatElapsedMs(65999)).toBe('01:05.9');
  });
});
