export function formatElapsedMs(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  const totalTenths = Math.floor(safe / 100);
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${mm}:${ss}.${tenths}`;
}

export class CubeTimer {
  constructor(onTick) {
    this.onTick = onTick || null;
    this.running = false;
    this.elapsedMs = 0;
    this._startedAt = 0;
    this._rafId = null;
    this._tick = this._tick.bind(this);
  }

  get currentMs() {
    if (!this.running) return this.elapsedMs;
    return this.elapsedMs + (performance.now() - this._startedAt);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._startedAt = performance.now();
    this._schedule();
  }

  stop() {
    if (!this.running) return;
    this.elapsedMs = this.currentMs;
    this.running = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._emit();
  }

  reset() {
    this.running = false;
    this.elapsedMs = 0;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._emit();
  }

  _schedule() {
    if (typeof requestAnimationFrame === 'function') {
      this._rafId = requestAnimationFrame(this._tick);
    }
  }

  _tick() {
    if (!this.running) return;
    this._emit();
    this._schedule();
  }

  _emit() {
    if (this.onTick) {
      this.onTick(formatElapsedMs(this.currentMs), this.currentMs);
    }
  }
}
