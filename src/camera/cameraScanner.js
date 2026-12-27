import { COLOR_INFO } from '../cube/constants.js';
import { classifyScannedFaces, sampleFaceGridFromImageData } from './colorClassifier.js';
import { getScanStepByFace, renderStepDiagramSvg, SCAN_STEPS } from './scanSteps.js';

const CAPTURE_CANVAS_SIZE = 360;

export function formatCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Allow camera access in your browser settings, or close this dialog to paint colors manually.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'No usable camera was found on this device. You can still paint your cube colors manually.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is currently busy in another app or tab. Close the other app or paint colors manually.';
  }
  if (err?.message === 'CAMERA_UNSUPPORTED') {
    return 'Camera access is not supported in this browser or non-HTTPS context. You can paint colors manually instead.';
  }
  return `Unable to start the camera (${err?.message || 'unknown error'}). Manual painting remains available.`;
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
    if (this.errorBoxEl) {
      this.errorBoxEl.classList.add('hidden');
    }
  }

  _renderStep() {
    const step = SCAN_STEPS[this.currentStepIdx];
    const centerInfo = COLOR_INFO[step.centerColor];
    const topInfo = COLOR_INFO[step.topColor];

    if (this.stepBadgeEl) {
      this.stepBadgeEl.textContent = this.retakeOnlyFace
        ? `Retake ${step.face} (${centerInfo.name})`
        : `Step ${step.stepNumber} of ${SCAN_STEPS.length}`;
    }
    if (this.stepTitleEl) {
      this.stepTitleEl.textContent = step.title;
    }
    if (this.stepInstructionEl) {
      this.stepInstructionEl.textContent = `${centerInfo.name} center facing camera · ${topInfo.name} side at top`;
    }
    if (this.stepDiagramEl) {
      this.stepDiagramEl.innerHTML = renderStepDiagramSvg(step);
    }

    if (this.prevBtn) {
      this.prevBtn.disabled = Boolean(this.retakeOnlyFace) || this.currentStepIdx === 0;
    }

    if (this.captureBtn) {
      this.captureBtn.textContent =
        this.retakeOnlyFace || this.currentStepIdx === SCAN_STEPS.length - 1
          ? 'Capture & Finish'
          : 'Capture Face';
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
      btn.title = step.title;
      btn.style.setProperty('--step-color', COLOR_INFO[step.centerColor].hex);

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
