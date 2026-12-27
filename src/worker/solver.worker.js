import Cube from 'cubejs';
import { ALL_MOVES } from '../cube/constants.js';

let initialized = false;
let initPromise = null;

function ensureInitialized() {
  if (initialized) return 0;
  if (!initPromise) {
    initPromise = (async () => {
      const start = performance.now();
      Cube.initSolver();
      initialized = true;
      return Math.round(performance.now() - start);
    })();
  }
  return initPromise;
}

self.onmessage = async (event) => {
  const { type, requestId, facelets } = event.data || {};

  try {
    if (type === 'init') {
      self.postMessage({ type: 'status', status: 'initializing' });
      const initMs = await ensureInitialized();
      self.postMessage({ type: 'ready', initMs });
      return;
    }

    if (type === 'solve') {
      if (!initialized) {
        self.postMessage({ type: 'status', status: 'initializing', requestId });
        await ensureInitialized();
        self.postMessage({ type: 'ready', initMs: 0 });
      }

      self.postMessage({ type: 'status', status: 'solving', requestId });
      const cube = typeof facelets === 'string' ? Cube.fromString(facelets) : new Cube();

      if (cube.isSolved()) {
        self.postMessage({
          type: 'solved',
          requestId,
          alreadySolved: true,
          algorithm: '',
          moves: [],
          solveMs: 0,
        });
        return;
      }

      const t0 = performance.now();

      // Fast-path 1-move states so trivial single turns return e.g. "R'" instead of an 8-move Phase-2 sequence
      for (const singleMove of ALL_MOVES) {
        const probe = cube.clone();
        probe.move(singleMove);
        if (probe.isSolved()) {
          self.postMessage({
            type: 'solved',
            requestId,
            alreadySolved: false,
            algorithm: singleMove,
            moves: [singleMove],
            solveMs: Math.round(performance.now() - t0),
          });
          return;
        }
      }

      const algorithm = (cube.solve(22) || '').trim();
      const solveMs = Math.round(performance.now() - t0);
      const moves = algorithm ? algorithm.split(/\s+/).filter(Boolean) : [];

      const verification = cube.clone();
      if (moves.length > 0) {
        verification.move(moves.join(' '));
      }
      if (!verification.isSolved()) {
        throw new Error('Solver produced an invalid solution that did not solve the cube');
      }

      self.postMessage({
        type: 'solved',
        requestId,
        alreadySolved: false,
        algorithm,
        moves,
        solveMs,
      });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
