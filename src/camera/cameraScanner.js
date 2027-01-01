import { getColorName, t } from '../i18n/index.js';
import { classifyScannedFaces, sampleFaceGridFromImageData } from './colorClassifier.js';
import {
  getScanStepByFace,
  getScanStepTitle,
  renderStepDiagramSvg,
  SCAN_STEPS,
} from './scanSteps.js';

const CAPTURE_CANVAS_SIZE = 360;

export function formatCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return t('scanner.errors.denied');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return t('scanner.errors.notFound');
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return t('scanner.errors.busy');
  }
  if (err?.message === 'CAMERA_UNSUPPORTED') {
    return t('scanner.errors.unsupported');
  }
  return t('scanner.errors.generic', { detail: err?.message || 'unknown error' });
}

/**
 * Draws the centered square crop of a video frame onto an offscreen canvas
 * without ever applying horizontal mirroring, even if the preview video element
 * is mirrored via CSS.
 */
export function captureUnmirroredSquareImageData(videoEl, canvas) {
  const vw = videoEl.videoWidth || CAPTURE_CANVAS_SIZE;
  const vh = videoEl.videoHeight || CAPTURE_CANVAS_SIZE;
  const sSize = Math.min(vw, vh);
  const sx = Math.floor((vw - sSize) / 2);
  const sy = Math.floor((vh - sSize) / 2);

  canvas.width = CAPTURE_CANVAS_SIZE;
  canvas.height = CAPTURE_CANVAS_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(videoEl, sx, sy, sSize, sSize, 0, 0, CAPTURE_CANVAS_SIZE, CAPTURE_CANVAS_SIZE);
  return ctx.getImageData(0, 0, CAPTURE_CANVAS_SIZE, CAPTURE_CANVAS_SIZE);
}

export class CameraScannerModal {
  constructor({
    modalEl,
    videoEl,
    gridOverlayEl,
    stepBadgeEl,
    stepTitleEl,
    stepInstructionEl,
    stepDiagramEl,
    stepDotsEl,
    errorBoxEl,
    errorTextEl,
    captureBtn,
    prevBtn,
    closeBtn,
    fallbackManualBtn,
    mirrorToggleEl,
    onScanComplete,
    getUserMediaFn,
  }) {
    this.modalEl = modalEl;
    this.videoEl = videoEl;
    this.gridOverlayEl = gridOverlayEl;
    this.stepBadgeEl = stepBadgeEl;
    this.stepTitleEl = stepTitleEl;
    this.stepInstructionEl = stepInstructionEl;
    this.stepDiagramEl = stepDiagramEl;
    this.stepDotsEl = stepDotsEl;
    this.errorBoxEl = errorBoxEl;
    this.errorTextEl = errorTextEl;
    this.captureBtn = captureBtn;
    this.prevBtn = prevBtn;
    this.closeBtn = closeBtn;
    this.fallbackManualBtn = fallbackManualBtn;
    this.mirrorToggleEl = mirrorToggleEl;
    this.onScanComplete = onScanComplete;
    this.getUserMediaFn =
      getUserMediaFn ||
      ((constraints) => {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          return Promise.reject(new Error('CAMERA_UNSUPPORTED'));
        }
        return navigator.mediaDevices.getUserMedia(constraints);
      });

    this.isOpen = false;
    this.stream = null;
    this.currentStepIdx = 0;
    this.retakeOnlyFace = null;
    this.capturedByFace = {};
    this._lastError = null;
    this._canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this._openSessionId = 0;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPageHide = this._onPageHide.bind(this);

    this._buildGridOverlay();
    this._bindEvents();
  }

  _buildGridOverlay() {
    if (!this.gridOverlayEl) return;
    this.gridOverlayEl.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const cell = document.createElement('div');
      cell.className = 'scanner-grid-cell';
      if (i === 4) cell.classList.add('is-center');
      const reticle = document.createElement('span');
      reticle.className = 'scanner-cell-reticle';
      cell.appendChild(reticle);
      this.gridOverlayEl.appendChild(cell);
    }
  }

  _bindEvents() {
    this.closeBtn?.addEventListener('click', () => this.close());
    this.fallbackManualBtn?.addEventListener('click', () => this.close());
    this.captureBtn?.addEventListener('click', () => this.captureCurrentStep());
    this.prevBtn?.addEventListener('click', () => this.goToPreviousStep());
    this.mirrorToggleEl?.addEventListener('change', () => {
      if (this.mirrorToggleEl) {
        this.mirrorToggleEl.dataset.userTouched = '1';
      }
      this._syncPreviewMirror();
    });
    this.modalEl?.addEventListener('click', (e) => {
      if (e.target === this.modalEl) {
        this.close();
      }
    });
  }

  _syncPreviewMirror() {
    if (!this.videoEl) return;
    const mirrored = Boolean(this.mirrorToggleEl?.checked);
    this.videoEl.classList.toggle('is-mirrored', mirrored);
  }

  _onKeyDown(event) {
    if (!this.isOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'Enter' && !this.captureBtn?.disabled) {
      event.preventDefault();
      this.captureCurrentStep();
    }
  }

  _onPageHide() {
    this.stopCamera();
  }

  async open({ retakeFace = null, existingCaptures = null } = {}) {
    if (existingCaptures) {
      this.capturedByFace = { ...existingCaptures };
    } else if (!retakeFace) {
      this.capturedByFace = {};
    }

    this.retakeOnlyFace = retakeFace;
    if (retakeFace) {
      const idx = SCAN_STEPS.findIndex((s) => s.face === retakeFace);
      this.currentStepIdx = idx >= 0 ? idx : 0;
    } else {
      this.currentStepIdx = 0;
    }

    this.isOpen = true;
    this._returnFocusEl =
      typeof document !== 'undefined' &&
      document.activeElement &&
      typeof document.activeElement.focus === 'function'
        ? document.activeElement
        : null;
    const sessionId = ++this._openSessionId;

    this.modalEl.classList.remove('hidden');
    this.modalEl.setAttribute('aria-hidden', 'false');
    this._hideError();
    this._renderStep();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('pagehide', this._onPageHide);

    await this._startCamera(sessionId);
  }

  close() {
    if (!this.isOpen && !this.stream) return;
    this.isOpen = false;
    this._openSessionId += 1;
    this.stopCamera();

    // Move focus out of modal before setting aria-hidden="true"
    if (typeof document !== 'undefined' && this.modalEl?.contains(document.activeElement)) {
      if (this._returnFocusEl && document.contains(this._returnFocusEl)) {
        this._returnFocusEl.focus();
      } else if (typeof document.activeElement?.blur === 'function') {
        document.activeElement.blur();
      }
    }
    this._returnFocusEl = null;

    this.modalEl.classList.add('hidden');
    this.modalEl.setAttribute('aria-hidden', 'true');
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('pagehide', this._onPageHide);
  }

  stopCamera() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }

  async _startCamera(sessionId) {
    if (this.captureBtn) this.captureBtn.disabled = true;

    try {
      const stream = await this.getUserMediaFn({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 1280 },
        },
        audio: false,
      });

      // If scanner was closed while awaiting camera permission, stop immediately
      if (!this.isOpen || sessionId !== this._openSessionId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      this.stream = stream;
      if (this.videoEl) {
        this.videoEl.srcObject = stream;
        if (typeof this.videoEl.play === 'function') {
          try {
            await Promise.resolve(this.videoEl.play()).catch(() => {});
          } catch {
            // Ignore autoplay restriction or unimplemented media play in test environments
          }
        }
      }

      // Default mirror off for rear camera, keep toggle controllable
      if (this.mirrorToggleEl && !this.mirrorToggleEl.dataset.userTouched) {
        this.mirrorToggleEl.checked = false;
      }
      this._syncPreviewMirror();
      if (this.captureBtn) this.captureBtn.disabled = false;
    } catch (err) {
      if (!this.isOpen || sessionId !== this._openSessionId) return;
      this.stopCamera();
      this._lastError = err;
      this._showError(formatCameraError(err));
    }
  }

  _showError(message) {
    if (this.errorBoxEl && this.errorTextEl) {
      this.errorTextEl.textContent = message;
      this.errorBoxEl.classList.remove('hidden');
    }
    if (this.captureBtn) {
      this.captureBtn.disabled = true;
    }
  }

  _hideError() {
    this._lastError = null;
    if (this.errorBoxEl) {
      this.errorBoxEl.classList.add('hidden');
    }
  }

  refreshLocale() {
    if (this.isOpen) {
      this._renderStep();
      if (this._lastError) {
        this._showError(formatCameraError(this._lastError));
      }
    }
  }

  _renderStep() {
    const step = SCAN_STEPS[this.currentStepIdx];
    const centerName = getColorName(step.centerColor);
    const topName = getColorName(step.topColor);
    const alreadyCaptured = Boolean(this.capturedByFace[step.face]);

    if (this.stepBadgeEl) {
      this.stepBadgeEl.textContent = this.retakeOnlyFace
        ? t('scanner.retakeBadge', { face: step.face, color: centerName })
        : t('scanner.stepBadge', { current: step.stepNumber, total: SCAN_STEPS.length });
    }
    if (this.stepTitleEl) {
      this.stepTitleEl.textContent = getScanStepTitle(step);
    }
    if (this.stepInstructionEl) {
      this.stepInstructionEl.textContent = t('scanner.instructionPattern', {
        center: centerName,
        top: topName,
      });
    }
    if (this.stepDiagramEl) {
      this.stepDiagramEl.innerHTML = renderStepDiagramSvg(step);
    }

    if (this.prevBtn) {
      this.prevBtn.disabled = Boolean(this.retakeOnlyFace) || this.currentStepIdx === 0;
      this.prevBtn.textContent = t('scanner.retakePrev');
      this.prevBtn.setAttribute('aria-label', t('scanner.retakePrevAria'));
    }

    if (this.captureBtn) {
      const isFinal = this.retakeOnlyFace || this.currentStepIdx === SCAN_STEPS.length - 1;
      if (alreadyCaptured) {
        this.captureBtn.textContent = isFinal
          ? t('scanner.retakeFinish')
          : t('scanner.retakeFaceBtn');
      } else {
        this.captureBtn.textContent = isFinal
          ? t('scanner.captureFinish')
          : t('scanner.captureFace');
      }
    }

    this._renderStepDots();
  }

  _renderStepDots() {
    if (!this.stepDotsEl) return;
    this.stepDotsEl.innerHTML = '';
    SCAN_STEPS.forEach((step, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scanner-step-dot';
      btn.textContent = step.face;
      btn.title = getScanStepTitle(step);
      btn.dataset.face = step.face;
      btn.style.setProperty('--step-color', {
        U: '#f8fafc',
        R: '#c81e2b',
        F: '#009e60',
        D: '#ffd500',
        L: '#ff7814',
        B: '#0051ba',
      }[step.centerColor]);

      const captured = Boolean(this.capturedByFace[step.face]);
      btn.classList.toggle('is-captured', captured);
      btn.classList.toggle('is-active', idx === this.currentStepIdx);

      // Allow jumping back to previously captured steps or current step
      btn.disabled = Boolean(this.retakeOnlyFace) && step.face !== this.retakeOnlyFace;
      if (!btn.disabled && (captured || idx <= this.currentStepIdx)) {
        btn.addEventListener('click', () => {
          this.currentStepIdx = idx;
          this._renderStep();
        });
      }
      this.stepDotsEl.appendChild(btn);
    });
  }

  goToPreviousStep() {
    if (this.retakeOnlyFace || this.currentStepIdx <= 0) return;
    this.currentStepIdx -= 1;
    this._renderStep();
  }

  captureCurrentStep() {
    if (!this.stream || !this.videoEl || !this._canvas) return;
    if (this.videoEl.readyState < 2 && (!this.videoEl.videoWidth || !this.videoEl.videoHeight)) {
      return;
    }

    const imageData = captureUnmirroredSquareImageData(this.videoEl, this._canvas);
    const cells = sampleFaceGridFromImageData(
      imageData,
      CAPTURE_CANVAS_SIZE,
      CAPTURE_CANVAS_SIZE
    );
    const step = SCAN_STEPS[this.currentStepIdx];
    this.capturedByFace[step.face] = cells;

    if (this.retakeOnlyFace || this.currentStepIdx >= SCAN_STEPS.length - 1) {
      const allCaptured = SCAN_STEPS.every((s) => Array.isArray(this.capturedByFace[s.face]));
      if (!allCaptured) {
        const missingIdx = SCAN_STEPS.findIndex((s) => !this.capturedByFace[s.face]);
        this.currentStepIdx = missingIdx >= 0 ? missingIdx : 0;
        this._renderStep();
        return;
      }

      const result = classifyScannedFaces(this.capturedByFace);
      const capturesCopy = { ...this.capturedByFace };
      this.close();
      if (this.onScanComplete) {
        this.onScanComplete({
          ...result,
          capturedByFace: capturesCopy,
        });
      }
      return;
    }

    this.currentStepIdx += 1;
    this._renderStep();
  }
}

export { getScanStepByFace };
