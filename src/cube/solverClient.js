export class SolverClient {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange || null;
    this.worker = null;
    this.isReady = false;
    this.isInitializing = false;
    this._requestCounter = 0;
    this._pending = new Map();
    this._readyPromise = null;
    this._readyResolve = null;
    this._readyReject = null;
  }

  _emitStatus(status, data) {
    if (this.onStatusChange) {
      this.onStatusChange(status, data);
    }
  }

  _ensureWorker() {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('../worker/solver.worker.js', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.type === 'status') {
        if (msg.status === 'initializing') {
          this.isInitializing = true;
        }
        this._emitStatus(msg.status, msg);
        return;
      }

      if (msg.type === 'ready') {
        this.isReady = true;
        this.isInitializing = false;
        if (this._readyResolve) {
          this._readyResolve(msg);
          this._readyResolve = null;
          this._readyReject = null;
        }
        this._emitStatus('ready', msg);
        return;
      }

      if (msg.type === 'solved') {
        const entry = this._pending.get(msg.requestId);
        if (entry) {
          this._pending.delete(msg.requestId);
          entry.resolve(msg);
        }
        this._emitStatus('ready', msg);
        return;
      }

      if (msg.type === 'error') {
        const err = new Error(msg.message || 'Solver error');
        if (this._readyReject) {
          this._readyReject(err);
          this._readyResolve = null;
          this._readyReject = null;
          this._readyPromise = null;
        }
        if (msg.requestId != null && this._pending.has(msg.requestId)) {
          const entry = this._pending.get(msg.requestId);
          this._pending.delete(msg.requestId);
          entry.reject(err);
        } else {
          for (const entry of this._pending.values()) {
            entry.reject(err);
          }
          this._pending.clear();
        }
        this._emitStatus('error', msg);
      }
    };

    this.worker.onerror = (err) => {
      const error = new Error(err?.message || 'Solver worker crashed');
      if (this._readyReject) {
        this._readyReject(error);
        this._readyResolve = null;
        this._readyReject = null;
        this._readyPromise = null;
      }
      for (const entry of this._pending.values()) {
        entry.reject(error);
      }
      this._pending.clear();
      this._emitStatus('error', { message: error.message });
    };

    return this.worker;
  }

  init() {
    if (this.isReady) return Promise.resolve();
    if (this._readyPromise) return this._readyPromise;

    const worker = this._ensureWorker();
    this.isInitializing = true;
    this._readyPromise = new Promise((resolve, reject) => {
      this._readyResolve = resolve;
      this._readyReject = reject;
      worker.postMessage({ type: 'init' });
    });
    return this._readyPromise;
  }

  solve(facelets) {
    const worker = this._ensureWorker();
    const requestId = ++this._requestCounter;
    return new Promise((resolve, reject) => {
      this._pending.set(requestId, { resolve, reject });
      worker.postMessage({ type: 'solve', requestId, facelets });
    });
  }

  cancelPending() {
    for (const entry of this._pending.values()) {
      entry.reject(new Error('Solve cancelled'));
    }
    this._pending.clear();
  }

  dispose() {
    this.cancelPending();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.isReady = false;
    this.isInitializing = false;
    this._readyPromise = null;
    this._readyResolve = null;
    this._readyReject = null;
  }
}
