import Cube from 'cubejs';
import { ALL_MOVES, invertMove, parseAlgorithm, parseMove } from './constants.js';

export const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

export class CubeState {
  constructor(initialState) {
    if (typeof initialState === 'string') {
      this.cube = Cube.fromString(initialState);
    } else if (initialState instanceof Cube) {
      this.cube = initialState.clone();
    } else if (initialState && typeof initialState === 'object') {
      this.cube = new Cube(initialState);
    } else {
      this.cube = new Cube();
    }
    this.history = [];
    this.moveCount = 0;
  }

  asString() {
    return this.cube.asString();
  }

  toJSON() {
    return this.cube.toJSON();
  }

  isSolved() {
    return this.cube.isSolved();
  }

  clone() {
    const copy = new CubeState(this.cube);
    copy.history = [...this.history];
    copy.moveCount = this.moveCount;
    return copy;
  }

  applyMove(moveStr, { recordHistory = true } = {}) {
    const { raw } = parseMove(moveStr);
    this.cube.move(raw);
    if (recordHistory) {
      this.history.push(raw);
      this.moveCount += 1;
    }
    return raw;
  }

  applyAlgorithm(algStr, { recordHistory = true } = {}) {
    const moves = Array.isArray(algStr) ? algStr.map((m) => parseMove(m).raw) : parseAlgorithm(algStr);
    for (const move of moves) {
      this.applyMove(move, { recordHistory });
    }
    return moves;
  }

  undo() {
    if (this.history.length === 0) return null;
    const lastMove = this.history.pop();
    const inverse = invertMove(lastMove);
    this.cube.move(inverse);
    this.moveCount = Math.max(0, this.moveCount - 1);
    return { undoneMove: lastMove, appliedInverse: inverse };
  }

  reset() {
    this.cube.identity();
    this.history = [];
    this.moveCount = 0;
  }

  loadFromFacelets(facelets) {
    this.cube = Cube.fromString(facelets);
    this.history = [];
    this.moveCount = 0;
  }

  canUndo() {
    return this.history.length > 0;
  }
}

export function generateScrambleMoves(length = 20, rng = Math.random) {
  const faces = ['U', 'D', 'L', 'R', 'F', 'B'];
  const suffixes = ['', "'", '2'];
  const opposite = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' };

  const result = [];
  let prevFace = null;
  let prevPrevFace = null;

  for (let i = 0; i < length; i++) {
    const allowed = faces.filter((f) => {
      if (f === prevFace) return false;
      // Avoid redundant sequences like R L R' where opposite face interrupts same axis
      if (prevPrevFace === f && opposite[prevFace] === f) return false;
      return true;
    });
    const face = allowed[Math.floor(rng() * allowed.length)];
    const suffix = suffixes[Math.floor(rng() * suffixes.length)];
    result.push(`${face}${suffix}`);
    prevPrevFace = prevFace;
    prevFace = face;
  }
  return result;
}

export { Cube, ALL_MOVES };
