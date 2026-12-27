import { describe, it, expect, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import Cube from 'cubejs';
import { SOLVED_FACELETS } from '../src/cube/cubeState.js';
import { validateCubeInput } from '../src/cube/validator.js';
import { CubeNetEditor } from '../src/ui/cubeNetEditor.js';

function swapFacelets(str, idxA, idxB) {
  const arr = str.split('');
  const tmp = arr[idxA];
  arr[idxA] = arr[idxB];
  arr[idxB] = tmp;
  return arr.join('');
}

describe('Stage 3: Painted cube validation & manual flat net editor', () => {
  it('accepts solved cube, scrambled cubes, and all valid 3D center orientations', () => {
    const solvedRes = validateCubeInput(SOLVED_FACELETS);
    expect(solvedRes.valid).toBe(true);
    expect(solvedRes.isSolved).toBe(true);

    const scrambled = new Cube();
    scrambled.move("R U F' D2 L' B R2 U'");
    const scramRes = validateCubeInput(scrambled.asString());
    expect(scramRes.valid, scramRes.error).toBe(true);
    expect(scramRes.isSolved).toBe(false);

    // Also verify 30 random scrambles pass validation
    for (let i = 0; i < 30; i++) {
      const randCube = Cube.random();
      const randRes = validateCubeInput(randCube.asString());
      expect(randRes.valid, `Random cube ${i} failed: ${randRes.error}`).toBe(true);
    }

    // Test rotated orientations including y (which flips naive edgeParity vs cornerParity before upright)
    const orientations = ['x', 'y', 'z', 'x2', 'y2', 'z2', "y x'", "x y z'"];
    for (const rot of orientations) {
      const c = new Cube();
      c.move(rot);
      const res = validateCubeInput(c.asString());
      expect(res.valid, `Orientation ${rot} should be valid: ${res.error}`).toBe(true);
      expect(res.isSolved).toBe(true);

      // Scrambled in rotated orientation
      c.move("R U R' U'");
      const res2 = validateCubeInput(c.asString());
      expect(res2.valid, `Scrambled orientation ${rot} should be valid: ${res2.error}`).toBe(true);
      expect(res2.isSolved).toBe(false);
    }
  });

  it('rejects incomplete input and color count mismatches', () => {
    const incomplete = SOLVED_FACELETS.split('');
    incomplete[0] = null;
    incomplete[10] = null;
    const r1 = validateCubeInput(incomplete);
    expect(r1.valid).toBe(false);
    expect(r1.code).toBe('UNPAINTED');
    expect(r1.error).toContain('2 stickers');

    // Replace one R with U (10 U, 8 R)
    const badCount = SOLVED_FACELETS.split('');
    badCount[9] = 'U';
    const r2 = validateCubeInput(badCount);
    expect(r2.valid).toBe(false);
    expect(r2.code).toBe('COLOR_COUNT');
    expect(r2.error).toContain('White: 10/9');
    expect(r2.error).toContain('Red: 8/9');
  });

  it('rejects impossible center configurations (duplicate, adjacent opposites, mirrored chirality)', () => {
    // Duplicate center: swap U center (4) with F1 (18) -> both U and F centers are F
    const dupCenter = swapFacelets(SOLVED_FACELETS, 4, 18);
    const r0 = validateCubeInput(dupCenter);
    expect(r0.valid).toBe(false);
    expect(r0.code).toBe('DUPLICATE_CENTER');

    // Adjacent opposites: swap U center (4) and F center (22)
    const adjOpp = swapFacelets(SOLVED_FACELETS, 4, 22);
    const r1 = validateCubeInput(adjOpp);
    expect(r1.valid).toBe(false);
    expect(r1.code).toBe('OPPOSITE_CENTERS');

    // Mirrored chirality: swap R center (13) and L center (40)
    const mirrored = swapFacelets(SOLVED_FACELETS, 13, 40);
    const r2 = validateCubeInput(mirrored);
    expect(r2.valid).toBe(false);
    expect(r2.code).toBe('CENTER_CHIRALITY');
  });

  it('rejects impossible corner and edge pieces, mirrored corners, and duplicate corners', () => {
    // Impossible edge piece (Green-Green): swap U8 (7) and F8 (25)
    const sameColorEdge = swapFacelets(SOLVED_FACELETS, 7, 25);
    const r1 = validateCubeInput(sameColorEdge);
    expect(r1.valid).toBe(false);
    expect(r1.code).toBe('INVALID_EDGE');

    // Impossible corner piece: swap U9 (8) and R7 (15) -> URF gets (R, R, F)
    const invalidCorner = swapFacelets(SOLVED_FACELETS, 8, 15);
    const r2 = validateCubeInput(invalidCorner);
    expect(r2.valid).toBe(false);
    expect(r2.code).toBe('INVALID_CORNER');

    // Mirrored corner sticker order: swap R1 (9) and F3 (20) on URF
    const mirroredCorner = swapFacelets(SOLVED_FACELETS, 9, 20);
    const r3 = validateCubeInput(mirroredCorner);
    expect(r3.valid).toBe(false);
    expect(r3.code).toBe('CORNER_STICKER_ORDER');

    // Duplicate corner piece preserving 9 of each color:
    // UBR [2, 45, 11] becomes (U, R, F) and DFR [29, 26, 15] becomes (D, R, B)
    const arr = SOLVED_FACELETS.split('');
    arr[2] = 'U'; arr[45] = 'R'; arr[11] = 'F';
    arr[29] = 'D'; arr[26] = 'R'; arr[15] = 'B';
    const r4 = validateCubeInput(arr);
    expect(r4.valid).toBe(false);
    expect(r4.code).toBe('DUPLICATE_CORNER');
  });

  it('rejects single corner twist (co sum % 3 !== 0)', () => {
    // Twist URF corner [8, 9, 20] clockwise
    const arr = SOLVED_FACELETS.split('');
    const [a, b, c] = [8, 9, 20];
    const tmp = arr[a];
    arr[a] = arr[c];
    arr[c] = arr[b];
    arr[b] = tmp;
    const res = validateCubeInput(arr.join(''));
    expect(res.valid).toBe(false);
    expect(res.code).toBe('CORNER_TWIST');
    expect(res.error.toLowerCase()).toContain('corner twist');
  });

  it('rejects single edge flip (eo sum % 2 !== 0)', () => {
    // Flip UF edge [7, 19] in place
    const flipped = swapFacelets(SOLVED_FACELETS, 7, 19);
    const res = validateCubeInput(flipped);
    expect(res.valid).toBe(false);
    expect(res.code).toBe('EDGE_FLIP');
    expect(res.error.toLowerCase()).toContain('edge flip');
  });

  it('rejects permutation parity mismatch (two edges swapped with twist=0 and flip=0)', () => {
    const arr = SOLVED_FACELETS.split('');
    [arr[7], arr[5]] = [arr[5], arr[7]];
    [arr[19], arr[10]] = [arr[10], arr[19]];
    const res = validateCubeInput(arr.join(''));
    expect(res.valid).toBe(false);
    expect(res.code).toBe('PERMUTATION_PARITY');
    expect(res.error.toLowerCase()).toContain('permutation parity');
  });

  it('rejects two corners swapped cleanly (permutation parity mismatch)', () => {
    const arr = SOLVED_FACELETS.split('');
    [arr[8], arr[6]] = [arr[6], arr[8]];
    [arr[9], arr[18]] = [arr[18], arr[9]];
    [arr[20], arr[38]] = [arr[38], arr[20]];
    const res = validateCubeInput(arr.join(''));
    expect(res.valid).toBe(false);
    expect(res.code).toBe('PERMUTATION_PARITY');
  });

  it('drives CubeNetEditor DOM painting, clearing, validation error display, and apply callbacks', () => {
    const dom = new JSDOM(`
      <div id="palette"></div>
      <div id="net"></div>
      <div id="status"></div>
    `);
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;

    try {
      const onApply = vi.fn();
      const onApplyAndSolve = vi.fn();
      const editor = new CubeNetEditor({
        paletteEl: dom.window.document.getElementById('palette'),
        netEl: dom.window.document.getElementById('net'),
        statusEl: dom.window.document.getElementById('status'),
        onApply,
        onApplyAndSolve,
      });

      expect(dom.window.document.querySelectorAll('.net-sticker')).toHaveLength(54);
      expect(dom.window.document.getElementById('status').textContent).toContain('already solved');

      // Clear outer stickers keeps 6 centers
      editor.clearOuterStickers();
      expect(dom.window.document.getElementById('status').textContent).toContain('48 more stickers');
      const invalidAttempt = editor.triggerApplyAndSolve();
      expect(invalidAttempt.valid).toBe(false);
      expect(onApplyAndSolve).not.toHaveBeenCalled();

      // Reset to solved, flip one edge by painting F2 (19) as U and U8 (7) as F
      editor.resetSolved();
      editor.setSelectedColor('U');
      editor.paintSticker(19);
      editor.setSelectedColor('F');
      editor.paintSticker(7);

      const flippedAttempt = editor.triggerApplyAndSolve();
      expect(flippedAttempt.valid).toBe(false);
      expect(flippedAttempt.code).toBe('EDGE_FLIP');
      expect(dom.window.document.getElementById('status').textContent.toLowerCase()).toContain('edge flip');
      expect(onApplyAndSolve).not.toHaveBeenCalled();

      // Load a valid scrambled state and apply
      const c = new Cube();
      c.move("U R2 F' L");
      editor.loadFromFacelets(c.asString());
      const validAttempt = editor.triggerApplyAndSolve();
      expect(validAttempt.valid).toBe(true);
      expect(onApplyAndSolve).toHaveBeenCalledWith(c.asString());

      editor.dispose();
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
    }
  });
});
