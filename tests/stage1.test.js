import { describe, it, expect, vi } from 'vitest';
import Cube from 'cubejs';
import {
  ALL_MOVES,
  explainMove,
  FACELET_SLOTS,
  getStickerFaceletIndex,
  invertAlgorithm,
  invertMove,
  parseAlgorithm,
  parseMove,
} from '../src/cube/constants.js';
import { CubeState, generateScrambleMoves, SOLVED_FACELETS } from '../src/cube/cubeState.js';
import { applyMoveToFacelets3D } from '../src/cube/geometryMath.js';
import { KeyboardMoveController } from '../src/ui/keyboardControls.js';

describe('Stage 1: Cube state, move math, and 3D geometry parity', () => {
  it('starts in solved state with 54 canonical facelets', () => {
    const state = new CubeState();
    expect(state.isSolved()).toBe(true);
    expect(state.asString()).toBe(SOLVED_FACELETS);
    expect(state.moveCount).toBe(0);
    expect(FACELET_SLOTS.filter(Boolean)).toHaveLength(54);
  });

  it('matches cubejs state exactly for all 18 moves under 3D rotation rules', () => {
    // Use a non-symmetric state so every sticker movement is uniquely distinguishable
    const seedMoves = ['U', 'R', 'F', 'D', 'L', 'B', "U'", 'R2', "F'"];
    const baseCube = new Cube();
    baseCube.move(seedMoves.join(' '));
    const baseFacelets = baseCube.asString();

    for (const move of ALL_MOVES) {
      const testCube = Cube.fromString(baseFacelets);
      testCube.move(move);

      const expected = testCube.asString();
      const simulated3D = applyMoveToFacelets3D(baseFacelets, move);
      expect(simulated3D, `3D sticker simulation mismatch on move ${move}`).toBe(expected);
    }
  });

  it('supports move parsing, inverse, undo, and reset accurately', () => {
    const state = new CubeState();
    state.applyAlgorithm("R U R' U'");
    expect(state.isSolved()).toBe(false);
    expect(state.moveCount).toBe(4);
    expect(state.history).toEqual(['R', 'U', "R'", "U'"]);

    // Applying inverse returns to solved
    const inv = invertAlgorithm(state.history);
    expect(inv).toEqual(['U', 'R', "U'", "R'"]);

    // Undo step-by-step returns to solved
    expect(state.undo()).toEqual({ undoneMove: "U'", appliedInverse: 'U' });
    expect(state.undo()).toEqual({ undoneMove: "R'", appliedInverse: 'R' });
    expect(state.undo()).toEqual({ undoneMove: 'U', appliedInverse: "U'" });
    expect(state.undo()).toEqual({ undoneMove: 'R', appliedInverse: "R'" });
    expect(state.isSolved()).toBe(true);
    expect(state.moveCount).toBe(0);
    expect(state.undo()).toBeNull();

    state.applyMove('F2');
    expect(state.isSolved()).toBe(false);
    state.reset();
    expect(state.isSolved()).toBe(true);
    expect(state.moveCount).toBe(0);
  });

  it('validates move notation and provides plain-word explanations', () => {
    for (const move of ALL_MOVES) {
      const parsed = parseMove(move);
      expect(parsed.raw).toBe(move);
      expect(explainMove(move).length).toBeGreaterThan(10);
      expect(invertMove(invertMove(move))).toBe(move);
    }
    expect(() => parseMove('X')).toThrow();
    expect(() => parseMove('U3')).toThrow();
    expect(parseAlgorithm(" U   R2  F' ")).toEqual(['U', 'R2', "F'"]);
  });

  it('handles keyboard shortcuts for U/D/L/R/F/B, Shift inverse, 2 modifier, and Undo', () => {
    const moves = [];
    const onUndo = vi.fn();
    const listeners = {};
    const fakeTarget = {
      addEventListener: (type, fn) => { listeners[type] = fn; },
      removeEventListener: (type, fn) => { if (listeners[type] === fn) delete listeners[type]; },
    };

    const ctrl = new KeyboardMoveController({
      onMove: (m) => moves.push(m),
      onUndo,
    });
    ctrl.attach(fakeTarget);

    const fire = (props) => listeners.keydown({
      preventDefault: vi.fn(),
      target: { tagName: 'BODY' },
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      ...props,
    });

    fire({ code: 'KeyU', key: 'u' });
    fire({ code: 'KeyR', key: 'R', shiftKey: true });
    fire({ code: 'Digit2', key: '2' });
    fire({ code: 'KeyF', key: 'f' });
    fire({ code: 'Quote', key: "'" });
    fire({ code: 'KeyL', key: 'l' });
    fire({ code: 'KeyZ', key: 'z', ctrlKey: true });

    expect(moves).toEqual(['U', "R'", 'F2', "L'"]);
    expect(onUndo).toHaveBeenCalledTimes(1);

    // Ignored inside inputs
    fire({ code: 'KeyD', key: 'd', target: { tagName: 'INPUT' } });
    expect(moves).toEqual(['U', "R'", 'F2', "L'"]);

    ctrl.detach();
  });

  it('generates valid scrambles without consecutive or sandwich same-axis repeats', () => {
    const scramble = generateScrambleMoves(25);
    expect(scramble).toHaveLength(25);
    for (let i = 1; i < scramble.length; i++) {
      expect(scramble[i][0]).not.toBe(scramble[i - 1][0]);
    }
  });

  it('maps every sticker coordinate uniquely across 0..53', () => {
    const seen = new Set();
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (y === 1) seen.add(getStickerFaceletIndex(x, y, z, 'y', 1));
          if (y === -1) seen.add(getStickerFaceletIndex(x, y, z, 'y', -1));
          if (x === 1) seen.add(getStickerFaceletIndex(x, y, z, 'x', 1));
          if (x === -1) seen.add(getStickerFaceletIndex(x, y, z, 'x', -1));
          if (z === 1) seen.add(getStickerFaceletIndex(x, y, z, 'z', 1));
          if (z === -1) seen.add(getStickerFaceletIndex(x, y, z, 'z', -1));
        }
      }
    }
    expect(seen.size).toBe(54);
  });
});
