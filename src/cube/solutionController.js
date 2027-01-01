import Cube from 'cubejs';
import { explainMove, invertMove } from './constants.js';
import { t } from '../i18n/index.js';

export class SolutionPlaybackController {
  constructor() {
    this.startFacelets = null;
    this.moves = [];
    this.cursor = 0; // Number of solution moves applied (0..moves.length)
    this.alreadySolved = false;
    this.solveMs = 0;
    this.isPlaying = false;
    this.speed = 1;
  }

  get hasSolution() {
    return this.startFacelets !== null;
  }

  get totalSteps() {
    return this.moves.length;
  }

  get isAtStart() {
    return this.cursor <= 0;
  }

  get isAtEnd() {
    return this.cursor >= this.moves.length;
  }

  get activeMoveIndex() {
    if (this.moves.length === 0) return -1;
    if (this.cursor < this.moves.length) return this.cursor;
    return this.moves.length - 1;
  }

  get currentMove() {
    if (this.moves.length === 0 || this.isAtEnd) return null;
    return this.moves[this.cursor];
  }

  get currentExplanation() {
    if (!this.hasSolution) return '';
    if (this.alreadySolved || this.moves.length === 0) {
      return t('solution.alreadySolvedDesc');
    }
    if (this.isAtEnd) {
      const key = this.moves.length === 1 ? 'solution.solvedInSingular' : 'solution.solvedInPlural';
      return t(key, { count: this.moves.length });
    }
    return explainMove(this.moves[this.cursor]);
  }

  load({ startFacelets, moves, alreadySolved = false, solveMs = 0 }) {
    this.startFacelets = startFacelets;
    this.moves = [...(moves || [])];
    this.cursor = 0;
    this.alreadySolved = Boolean(alreadySolved) || this.moves.length === 0;
    this.solveMs = solveMs;
    this.isPlaying = false;
  }

  clear() {
    this.startFacelets = null;
    this.moves = [];
    this.cursor = 0;
    this.alreadySolved = false;
    this.solveMs = 0;
    this.isPlaying = false;
  }

  setSpeed(speed) {
    this.speed = Math.max(0.25, Math.min(4, Number(speed) || 1));
  }

  stepNext() {
    if (!this.hasSolution || this.isAtEnd) return null;
    const move = this.moves[this.cursor];
    const index = this.cursor;
    this.cursor += 1;
    return { move, index, cursor: this.cursor };
  }

  stepPrev() {
    if (!this.hasSolution || this.isAtStart) return null;
    this.cursor -= 1;
    const originalMove = this.moves[this.cursor];
    return {
      move: invertMove(originalMove),
      undoneMove: originalMove,
      index: this.cursor,
      cursor: this.cursor,
    };
  }

  faceletsAtCursor(targetCursor = this.cursor) {
    if (!this.startFacelets) return null;
    const clamped = Math.max(0, Math.min(this.moves.length, targetCursor));
    const cube = Cube.fromString(this.startFacelets);
    if (clamped > 0) {
      cube.move(this.moves.slice(0, clamped).join(' '));
    }
    return cube.asString();
  }

  jumpTo(targetCursor) {
    if (!this.hasSolution) return null;
    this.isPlaying = false;
    const clamped = Math.max(0, Math.min(this.moves.length, targetCursor));
    this.cursor = clamped;
    return {
      cursor: this.cursor,
      facelets: this.faceletsAtCursor(clamped),
    };
  }
}
