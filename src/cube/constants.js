export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];

export const FACE_ORDER_DISPLAY = ['U', 'L', 'F', 'R', 'B', 'D'];

export const COLOR_INFO = {
  U: { code: 'U', name: 'White', hex: '#f8fafc', textHex: '#141415' },
  R: { code: 'R', name: 'Red', hex: '#c81e2b', textHex: '#ffffff' },
  F: { code: 'F', name: 'Green', hex: '#009e60', textHex: '#ffffff' },
  D: { code: 'D', name: 'Yellow', hex: '#ffd500', textHex: '#141415' },
  L: { code: 'L', name: 'Orange', hex: '#ff7814', textHex: '#141415' },
  B: { code: 'B', name: 'Blue', hex: '#0051ba', textHex: '#ffffff' },
};

export const BASE_FACES = ['U', 'D', 'L', 'R', 'F', 'B'];

export const ALL_MOVES = [
  'U', "U'", 'U2',
  'D', "D'", 'D2',
  'L', "L'", 'L2',
  'R', "R'", 'R2',
  'F', "F'", 'F2',
  'B', "B'", 'B2',
];

export const MOVE_SPECS = {
  U: { axis: 'y', layer: 1, cwAngle: -Math.PI / 2, label: 'Top' },
  D: { axis: 'y', layer: -1, cwAngle: Math.PI / 2, label: 'Bottom' },
  R: { axis: 'x', layer: 1, cwAngle: -Math.PI / 2, label: 'Right' },
  L: { axis: 'x', layer: -1, cwAngle: Math.PI / 2, label: 'Left' },
  F: { axis: 'z', layer: 1, cwAngle: -Math.PI / 2, label: 'Front' },
  B: { axis: 'z', layer: -1, cwAngle: Math.PI / 2, label: 'Back' },
};

const MOVE_REGEX = /^([UDLRFB])('|2)?$/;

export function parseMove(moveStr) {
  if (typeof moveStr !== 'string') {
    throw new Error(`Invalid move: ${String(moveStr)}`);
  }
  const trimmed = moveStr.trim();
  const match = MOVE_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid move notation: "${moveStr}"`);
  }
  const face = match[1];
  const suffix = match[2] || '';
  const spec = MOVE_SPECS[face];
  let multiplier = 1;
  if (suffix === "'") multiplier = -1;
  else if (suffix === '2') multiplier = 2;

  return {
    raw: trimmed,
    face,
    suffix,
    turns: suffix === '2' ? 2 : 1,
    angle: spec.cwAngle * multiplier,
    axis: spec.axis,
    layer: spec.layer,
  };
}

export function parseAlgorithm(algStr) {
  if (!algStr || typeof algStr !== 'string') return [];
  return algStr
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => parseMove(token).raw);
}

export function invertMove(moveStr) {
  const { face, suffix } = parseMove(moveStr);
  if (suffix === "'") return face;
  if (suffix === '2') return `${face}2`;
  return `${face}'`;
}

export function invertAlgorithm(moves) {
  const list = Array.isArray(moves) ? moves : parseAlgorithm(moves);
  return [...list].reverse().map(invertMove);
}

const MOVE_EXPLANATIONS = {
  U: 'Turn the Top face 90° clockwise (to the left)',
  "U'": 'Turn the Top face 90° counter-clockwise (to the right)',
  U2: 'Turn the Top face 180° (half turn)',
  D: 'Turn the Bottom face 90° clockwise (to the right)',
  "D'": 'Turn the Bottom face 90° counter-clockwise (to the left)',
  D2: 'Turn the Bottom face 180° (half turn)',
  R: 'Turn the Right face 90° clockwise (up / away from you)',
  "R'": 'Turn the Right face 90° counter-clockwise (down / toward you)',
  R2: 'Turn the Right face 180° (half turn)',
  L: 'Turn the Left face 90° clockwise (down / toward you)',
  "L'": 'Turn the Left face 90° counter-clockwise (up / away from you)',
  L2: 'Turn the Left face 180° (half turn)',
  F: 'Turn the Front face 90° clockwise',
  "F'": 'Turn the Front face 90° counter-clockwise',
  F2: 'Turn the Front face 180° (half turn)',
  B: 'Turn the Back face 90° clockwise (as viewed from behind)',
  "B'": 'Turn the Back face 90° counter-clockwise (as viewed from behind)',
  B2: 'Turn the Back face 180° (half turn)',
};

export function explainMove(moveStr) {
  const { raw } = parseMove(moveStr);
  return MOVE_EXPLANATIONS[raw] || raw;
}

/**
 * Maps a sticker position (x, y, z in {-1, 0, 1}) and outward normal
 * (normalAxis in 'x'|'y'|'z', normalDir in {-1, 1}) to the cubejs facelet index (0..53).
 */
export function getStickerFaceletIndex(x, y, z, normalAxis, normalDir) {
  if (normalAxis === 'y' && normalDir === 1) {
    return 0 + (z + 1) * 3 + (x + 1);
  }
  if (normalAxis === 'x' && normalDir === 1) {
    return 9 + (1 - y) * 3 + (1 - z);
  }
  if (normalAxis === 'z' && normalDir === 1) {
    return 18 + (1 - y) * 3 + (x + 1);
  }
  if (normalAxis === 'y' && normalDir === -1) {
    return 27 + (1 - z) * 3 + (x + 1);
  }
  if (normalAxis === 'x' && normalDir === -1) {
    return 36 + (1 - y) * 3 + (z + 1);
  }
  if (normalAxis === 'z' && normalDir === -1) {
    return 45 + (1 - y) * 3 + (1 - x);
  }
  throw new Error(`Invalid sticker normal: ${normalAxis} ${normalDir}`);
}

export const FACELET_SLOTS = (() => {
  const slots = new Array(54);
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (y === 1) slots[getStickerFaceletIndex(x, y, z, 'y', 1)] = { x, y, z, axis: 'y', dir: 1, face: 'U' };
        if (x === 1) slots[getStickerFaceletIndex(x, y, z, 'x', 1)] = { x, y, z, axis: 'x', dir: 1, face: 'R' };
        if (z === 1) slots[getStickerFaceletIndex(x, y, z, 'z', 1)] = { x, y, z, axis: 'z', dir: 1, face: 'F' };
        if (y === -1) slots[getStickerFaceletIndex(x, y, z, 'y', -1)] = { x, y, z, axis: 'y', dir: -1, face: 'D' };
        if (x === -1) slots[getStickerFaceletIndex(x, y, z, 'x', -1)] = { x, y, z, axis: 'x', dir: -1, face: 'L' };
        if (z === -1) slots[getStickerFaceletIndex(x, y, z, 'z', -1)] = { x, y, z, axis: 'z', dir: -1, face: 'B' };
      }
    }
  }
  return slots;
})();
