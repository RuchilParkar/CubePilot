import { describe, it, expect, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import Cube from 'cubejs';
import { COLOR_INFO, FACES, getStickerFaceletIndex } from '../src/cube/constants.js';
import { validateCubeInput } from '../src/cube/validator.js';
import {
  classifyScannedFaces,
  computeMedianRgb,
  labDistance,
  rgbToLab,
  sampleFaceGridFromImageData,
  SCAN_GRID_LAYOUT,
} from '../src/camera/colorClassifier.js';
import { renderStepDiagramSvg, SCAN_STEPS } from '../src/camera/scanSteps.js';
import {
  CameraScannerModal,
  captureUnmirroredSquareImageData,
  formatCameraError,
} from '../src/camera/cameraScanner.js';

const CAMERA_SIM_RGB = {
  U: { r: 238, g: 240, b: 236 }, // White
  R: { r: 192, g: 34, b: 42 },   // Red
  F: { r: 18, g: 156, b: 88 },   // Green
  D: { r: 236, g: 204, b: 28 },  // Yellow
  L: { r: 234, g: 116, b: 24 },  // Orange
  B: { r: 24, g: 82, b: 192 },   // Blue
};

// Camera basis vectors looking straight at each face in the guided orientation:
// rightVec points left->right across the camera frame, downVec points top->bottom.
const GUIDED_CAMERA_FRAMES = {
  U: { normal: [0, 1, 0], right: [1, 0, 0], down: [0, 0, 1] },    // Blue (-Z) at top -> +Z is down
  R: { normal: [1, 0, 0], right: [0, 0, -1], down: [0, -1, 0] },  // White (+Y) at top -> +Z left, -Z right
  F: { normal: [0, 0, 1], right: [1, 0, 0], down: [0, -1, 0] },   // White (+Y) at top -> +X right
  D: { normal: [0, -1, 0], right: [1, 0, 0], down: [0, 0, -1] },  // Green (+Z) at top -> -Z is down
  L: { normal: [-1, 0, 0], right: [0, 0, 1], down: [0, -1, 0] },  // White (+Y) at top -> -Z left, +Z right
  B: { normal: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0] }, // White (+Y) at top -> +X left, -X right
};

function renderSyntheticFaceImageData(facelets, face, size = 360, rgbMap = CAMERA_SIM_RGB) {
  const data = new Uint8ClampedArray(size * size * 4);
  // Fill dark ABS background
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 20;
    data[i + 1] = 20;
    data[i + 2] = 24;
    data[i + 3] = 255;
  }

  const basis = GUIDED_CAMERA_FRAMES[face];
  const [nx, ny, nz] = basis.normal;
  const axis = nx !== 0 ? 'x' : ny !== 0 ? 'y' : 'z';
  const dir = nx || ny || nz;

  const gridStart = size * SCAN_GRID_LAYOUT.marginRatio;
  const cellSize = (size * SCAN_GRID_LAYOUT.spanRatio) / 3;

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const rx = col - 1;
      const ry = row - 1;
      const x = nx + rx * basis.right[0] + ry * basis.down[0];
      const y = ny + rx * basis.right[1] + ry * basis.down[1];
      const z = nz + rx * basis.right[2] + ry * basis.down[2];

      const idx = getStickerFaceletIndex(x, y, z, axis, dir);
      const colorCode = facelets[idx];
      const rgb = rgbMap[colorCode];

      const x0 = Math.floor(gridStart + col * cellSize + 6);
      const x1 = Math.floor(gridStart + (col + 1) * cellSize - 6);
      const y0 = Math.floor(gridStart + row * cellSize + 6);
      const y1 = Math.floor(gridStart + (row + 1) * cellSize - 6);

      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const offset = (py * size + px) * 4;
          // Add slight glare glint near top-left corner of sticker to verify median robustness
          const isGlint = px - x0 < 5 && py - y0 < 5;
          data[offset] = isGlint ? 255 : rgb.r;
          data[offset + 1] = isGlint ? 255 : rgb.g;
          data[offset + 2] = isGlint ? 255 : rgb.b;
          data[offset + 3] = 255;
        }
      }
    }
  }

  return { data, width: size, height: size };
}

describe('Camera Scan: Guided orientation, Lab color classification, and lifecycle', () => {
  it('matches cubejs face order (U, R, F, D, L, B) and white-top green-front color scheme', () => {
    expect(SCAN_STEPS.map((s) => s.face)).toEqual(FACES);
    expect(SCAN_STEPS.map((s) => s.baseIndex)).toEqual([0, 9, 18, 27, 36, 45]);

    const expected = [
      { face: 'U', center: 'U', top: 'B' }, // 1. White center, blue at top
      { face: 'R', center: 'R', top: 'U' }, // 2. Red center, white at top
      { face: 'F', center: 'F', top: 'U' }, // 3. Green center, white at top
      { face: 'D', center: 'D', top: 'F' }, // 4. Yellow center, green at top
      { face: 'L', center: 'L', top: 'U' }, // 5. Orange center, white at top
      { face: 'B', center: 'B', top: 'U' }, // 6. Blue center, white at top
    ];

    SCAN_STEPS.forEach((step, idx) => {
      expect(step.face).toBe(expected[idx].face);
      expect(step.centerColor).toBe(expected[idx].center);
      expect(step.topColor).toBe(expected[idx].top);
      const svg = renderStepDiagramSvg(step);
      expect(svg).toContain(COLOR_INFO[step.centerColor].hex);
      expect(svg).toContain(COLOR_INFO[step.topColor].hex);
    });
  });

  it('reconstructs exact cubejs facelets when scanning all 6 guided face orientations on scrambled cubes', () => {
    const scrambles = [
      "R U R' U'",
      "R U2 F' D L2 B R' U F2 D'",
      "L' B2 D R F' U2 L B D2 R'",
    ];

    for (const alg of scrambles) {
      const cube = new Cube();
      cube.move(alg);
      const expectedFacelets = cube.asString();

      const capturedByFace = {};
      for (const step of SCAN_STEPS) {
        const frame = renderSyntheticFaceImageData(expectedFacelets, step.face, 360);
        capturedByFace[step.face] = sampleFaceGridFromImageData(frame, 360, 360);
      }

      const classified = classifyScannedFaces(capturedByFace);
      expect(classified.facelets).toBe(expectedFacelets);
      expect(classified.centerWarnings).toEqual([]);
      expect(classified.lowConfidence).toEqual([]);
      expect(validateCubeInput(classified.facelets).valid).toBe(true);
    }
  });

  it('computes robust channel medians and accurate sRGB-to-Lab values', () => {
    const samples = [
      { r: 200, g: 30, b: 40 },
      { r: 198, g: 32, b: 42 },
      { r: 202, g: 31, b: 39 },
      { r: 255, g: 255, b: 255 }, // specular glare outlier
      { r: 10, g: 10, b: 10 },    // dust/shadow outlier
    ];
    expect(computeMedianRgb(samples)).toEqual({ r: 200, g: 31, b: 40 });

    const whiteLab = rgbToLab(255, 255, 255);
    expect(whiteLab.L).toBeCloseTo(100, 0);
    expect(Math.abs(whiteLab.a)).toBeLessThan(1);
    expect(Math.abs(whiteLab.b)).toBeLessThan(1);

    const blackLab = rgbToLab(0, 0, 0);
    expect(blackLab.L).toBeCloseTo(0, 1);

    const redLab = rgbToLab(200, 30, 35);
    const orangeLab = rgbToLab(235, 115, 20);
    expect(redLab.a).toBeGreaterThan(40);
    expect(orangeLab.b).toBeGreaterThan(redLab.b);
    expect(labDistance(redLab, orangeLab)).toBeGreaterThan(20);
  });

  it('classifies under warm lighting shifts with exact 9 of each color and highlights close red/orange or white/yellow', () => {
    const cube = new Cube();
    cube.move("F R U' B2 L D'");
    const facelets = cube.asString();

    // Apply warm indoor color cast (+12 R, +6 G, -14 B) across all stickers
    const warmMap = {};
    for (const face of FACES) {
      const base = CAMERA_SIM_RGB[face];
      warmMap[face] = {
        r: Math.min(255, base.r + 12),
        g: Math.min(255, base.g + 6),
        b: Math.max(0, base.b - 14),
      };
    }

    const captured = {};
    for (const step of SCAN_STEPS) {
      const frame = renderSyntheticFaceImageData(facelets, step.face, 360, warmMap);
      captured[step.face] = sampleFaceGridFromImageData(frame, 360, 360);
    }

    // Make one Red sticker (on U face, find first non-center 'R') ambiguous between Red and Orange
    const targetRedIdx = facelets.split('').findIndex((c, idx) => c === 'R' && idx < 9 && idx !== 4);
    const targetYellowIdx = facelets.split('').findIndex((c, idx) => c === 'D' && idx < 9 && idx !== 4);

    if (targetRedIdx !== -1) {
      const midRO = { r: 215, g: 75, b: 22 };
      captured.U[targetRedIdx] = { rgb: midRO, lab: rgbToLab(midRO.r, midRO.g, midRO.b) };
    }
    if (targetYellowIdx !== -1) {
      const midWY = { r: 232, g: 218, b: 145 };
      captured.U[targetYellowIdx] = { rgb: midWY, lab: rgbToLab(midWY.r, midWY.g, midWY.b) };
    }

    const result = classifyScannedFaces(captured);

    // Must ALWAYS output exactly 9 of each color
    const counts = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
    for (const ch of result.stickers) {
      counts[ch] += 1;
    }
    for (const face of FACES) {
      expect(counts[face]).toBe(9);
    }

    const flaggedIndices = new Set(result.lowConfidence.map((x) => x.index));
    if (targetRedIdx !== -1) {
      expect(flaggedIndices.has(targetRedIdx)).toBe(true);
    }
    if (targetYellowIdx !== -1) {
      expect(flaggedIndices.has(targetYellowIdx)).toBe(true);
    }
  });

  it('does not mirror sampled colors even when preview video is mirrored', () => {
    // Fake a 360x360 video frame with Red on the LEFT column and Blue on the RIGHT column
    const size = 360;
    const rawPixels = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (x < size / 3) {
          rawPixels[i] = 200; rawPixels[i + 1] = 20; rawPixels[i + 2] = 20;
        } else if (x > (2 * size) / 3) {
          rawPixels[i] = 20; rawPixels[i + 1] = 60; rawPixels[i + 2] = 210;
        } else {
          rawPixels[i] = 240; rawPixels[i + 1] = 240; rawPixels[i + 2] = 240;
        }
        rawPixels[i + 3] = 255;
      }
    }

    const fakeVideo = { videoWidth: 360, videoHeight: 360, className: 'scanner-video is-mirrored' };
    const transforms = [];
    const fakeCtx = {
      setTransform: (...args) => transforms.push(args),
      drawImage: vi.fn(),
      getImageData: () => ({ data: rawPixels, width: size, height: size }),
    };
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => fakeCtx,
    };

    const imageData = captureUnmirroredSquareImageData(fakeVideo, fakeCanvas);
    expect(transforms[0]).toEqual([1, 0, 0, 1, 0, 0]); // Identity, never (-1, 0, 0, 1, ...)

    const cells = sampleFaceGridFromImageData(imageData, 360, 360);
    // Row 0: col 0 (left) stays Red, col 2 (right) stays Blue
    expect(cells[0].rgb.r).toBeGreaterThan(180);
    expect(cells[0].rgb.b).toBeLessThan(50);
    expect(cells[2].rgb.b).toBeGreaterThan(180);
    expect(cells[2].rgb.r).toBeLessThan(50);
  });

  it('requests rear camera, stops all tracks on close, and handles denied/missing camera cleanly', async () => {
    const dom = new JSDOM(`
      <div id="modal" class="hidden">
        <div id="badge"></div>
        <div id="title"></div>
        <div id="inst"></div>
        <div id="diagram"></div>
        <div id="dots"></div>
        <video id="video"></video>
        <div id="grid"></div>
        <div id="errBox" class="hidden"><p id="errText"></p><button id="fallback"></button></div>
        <button id="capture"></button>
        <button id="prev"></button>
        <button id="close"></button>
        <input id="mirror" type="checkbox" />
      </div>
    `);
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;

    try {
      const trackStop = vi.fn();
      const fakeStream = { getTracks: () => [{ stop: trackStop }] };
      const getUserMediaMock = vi.fn().mockResolvedValue(fakeStream);
      const doc = dom.window.document;

      const scanner = new CameraScannerModal({
        modalEl: doc.getElementById('modal'),
        videoEl: doc.getElementById('video'),
        gridOverlayEl: doc.getElementById('grid'),
        stepBadgeEl: doc.getElementById('badge'),
        stepTitleEl: doc.getElementById('title'),
        stepInstructionEl: doc.getElementById('inst'),
        stepDiagramEl: doc.getElementById('diagram'),
        stepDotsEl: doc.getElementById('dots'),
        errorBoxEl: doc.getElementById('errBox'),
        errorTextEl: doc.getElementById('errText'),
        captureBtn: doc.getElementById('capture'),
        prevBtn: doc.getElementById('prev'),
        closeBtn: doc.getElementById('close'),
        fallbackManualBtn: doc.getElementById('fallback'),
        mirrorToggleEl: doc.getElementById('mirror'),
        getUserMediaFn: getUserMediaMock,
      });

      await scanner.open();
      expect(getUserMediaMock).toHaveBeenCalledWith(
        expect.objectContaining({
          video: expect.objectContaining({ facingMode: { ideal: 'environment' } }),
          audio: false,
        })
      );
      expect(scanner.isOpen).toBe(true);
      expect(doc.getElementById('capture').disabled).toBe(false);

      scanner.close();
      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(scanner.isOpen).toBe(false);
      expect(doc.getElementById('video').srcObject).toBeNull();

      // Permission denied error shows clear message & keeps manual fallback
      const deniedErr = new Error('Permission denied');
      deniedErr.name = 'NotAllowedError';
      const deniedScanner = new CameraScannerModal({
        modalEl: doc.getElementById('modal'),
        videoEl: doc.getElementById('video'),
        gridOverlayEl: doc.getElementById('grid'),
        stepBadgeEl: doc.getElementById('badge'),
        stepTitleEl: doc.getElementById('title'),
        stepInstructionEl: doc.getElementById('inst'),
        stepDiagramEl: doc.getElementById('diagram'),
        stepDotsEl: doc.getElementById('dots'),
        errorBoxEl: doc.getElementById('errBox'),
        errorTextEl: doc.getElementById('errText'),
        captureBtn: doc.getElementById('capture'),
        prevBtn: doc.getElementById('prev'),
        closeBtn: doc.getElementById('close'),
        fallbackManualBtn: doc.getElementById('fallback'),
        mirrorToggleEl: doc.getElementById('mirror'),
        getUserMediaFn: vi.fn().mockRejectedValue(deniedErr),
      });

      await deniedScanner.open();
      expect(doc.getElementById('errBox').classList.contains('hidden')).toBe(false);
      expect(doc.getElementById('errText').textContent.toLowerCase()).toContain('denied');
      expect(doc.getElementById('capture').disabled).toBe(true);
      deniedScanner.close();

      expect(formatCameraError({ name: 'NotFoundError' }).toLowerCase()).toContain('no usable camera');
    } finally {
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
  });

  it('completes a guided 6-face capture flow, stops the camera, and supports single-face retake', async () => {
    const dom = new JSDOM(`
      <div id="modal" class="hidden">
        <div id="badge"></div>
        <div id="title"></div>
        <div id="inst"></div>
        <div id="diagram"></div>
        <div id="dots"></div>
        <video id="video"></video>
        <div id="grid"></div>
        <div id="errBox" class="hidden"><p id="errText"></p><button id="fallback"></button></div>
        <button id="capture"></button>
        <button id="prev"></button>
        <button id="close"></button>
        <input id="mirror" type="checkbox" />
      </div>
    `);
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;

    try {
      const targetCube = new Cube();
      targetCube.move("R U2 F' L D'");
      const targetFacelets = targetCube.asString();

      const trackStop = vi.fn();
      const fakeStream = { getTracks: () => [{ stop: trackStop }] };
      const doc = dom.window.document;
      const videoEl = doc.getElementById('video');
      Object.defineProperty(videoEl, 'videoWidth', { value: 360, configurable: true });
      Object.defineProperty(videoEl, 'videoHeight', { value: 360, configurable: true });
      Object.defineProperty(videoEl, 'readyState', { value: 4, configurable: true });

      const onScanComplete = vi.fn();
      const scanner = new CameraScannerModal({
        modalEl: doc.getElementById('modal'),
        videoEl,
        gridOverlayEl: doc.getElementById('grid'),
        stepBadgeEl: doc.getElementById('badge'),
        stepTitleEl: doc.getElementById('title'),
        stepInstructionEl: doc.getElementById('inst'),
        stepDiagramEl: doc.getElementById('diagram'),
        stepDotsEl: doc.getElementById('dots'),
        errorBoxEl: doc.getElementById('errBox'),
        errorTextEl: doc.getElementById('errText'),
        captureBtn: doc.getElementById('capture'),
        prevBtn: doc.getElementById('prev'),
        closeBtn: doc.getElementById('close'),
        fallbackManualBtn: doc.getElementById('fallback'),
        mirrorToggleEl: doc.getElementById('mirror'),
        onScanComplete,
        getUserMediaFn: vi.fn().mockResolvedValue(fakeStream),
      });

      // Route canvas pixel reads to the synthetic face for the current guided step
      scanner._canvas = {
        width: 360,
        height: 360,
        getContext: () => ({
          setTransform: () => {},
          drawImage: () => {},
          getImageData: () => {
            const step = SCAN_STEPS[scanner.currentStepIdx];
            return renderSyntheticFaceImageData(targetFacelets, step.face, 360);
          },
        }),
      };

      await scanner.open();
      for (let i = 0; i < 6; i++) {
        expect(doc.getElementById('badge').textContent).toBe(`Step ${i + 1} of 6`);
        scanner.captureCurrentStep();
      }

      expect(scanner.isOpen).toBe(false);
      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(onScanComplete).toHaveBeenCalledTimes(1);
      const scanRes = onScanComplete.mock.calls[0][0];
      expect(scanRes.facelets).toBe(targetFacelets);
      expect(validateCubeInput(scanRes.facelets).valid).toBe(true);

      // Now test single-face retake on 'R'
      await scanner.open({ retakeFace: 'R', existingCaptures: scanRes.capturedByFace });
      expect(doc.getElementById('badge').textContent).toContain('Retake R');
      scanner.captureCurrentStep();

      expect(scanner.isOpen).toBe(false);
      expect(trackStop).toHaveBeenCalledTimes(2);
      expect(onScanComplete).toHaveBeenCalledTimes(2);
      expect(onScanComplete.mock.calls[1][0].facelets).toBe(targetFacelets);
    } finally {
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
  });
});
