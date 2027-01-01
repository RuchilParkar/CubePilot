import Cube from 'cubejs';
import { FACES } from './constants.js';
import { getColorName, getFaceName, t } from '../i18n/index.js';

const CENTER_INDICES = [4, 13, 22, 31, 40, 49];
const FACE_CODES = ['U', 'R', 'F', 'D', 'L', 'B'];

const OPPOSITE_PAIR = {
  U: 'D',
  D: 'U',
  R: 'L',
  L: 'R',
  F: 'B',
  B: 'F',
};

const CORNER_FACELETS = [
  [8, 9, 20],   // URF
  [6, 18, 38],  // UFL
  [0, 36, 47],  // ULB
  [2, 45, 11],  // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];

const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];

const CORNER_COLORS = [
  ['U', 'R', 'F'],
  ['U', 'F', 'L'],
  ['U', 'L', 'B'],
  ['U', 'B', 'R'],
  ['D', 'F', 'R'],
  ['D', 'L', 'F'],
  ['D', 'B', 'L'],
  ['D', 'R', 'B'],
];

const EDGE_FACELETS = [
  [5, 10],  // UR
  [7, 19],  // UF
  [3, 37],  // UL
  [1, 46],  // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];

const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

const EDGE_COLORS = [
  ['U', 'R'],
  ['U', 'F'],
  ['U', 'L'],
  ['U', 'B'],
  ['D', 'R'],
  ['D', 'F'],
  ['D', 'L'],
  ['D', 'B'],
  ['F', 'R'],
  ['F', 'L'],
  ['B', 'L'],
  ['B', 'R'],
];

// Build all 24 valid 3D center orientations by rotating a solved cube with x, y, z turns
const VALID_CENTER_MAP = (() => {
  const map = new Map();
  const xTurns = ['', 'x', 'x2', "x'"];
  const yTurns = ['', 'y', 'y2', "y'"];
  const zTurns = ['', 'z', 'z2', "z'"];

  for (const x of xTurns) {
    for (const y of yTurns) {
      for (const z of zTurns) {
        const c = new Cube();
        const alg = [x, y, z].filter(Boolean).join(' ');
        if (alg) c.move(alg);
        const key = c.center.map((idx) => FACES[idx]).join('');
        if (!map.has(key)) {
          map.set(key, c.center.slice());
        }
      }
    }
  }
  return map;
})();

function colorName(code) {
  return getColorName(code);
}

function faceLabel(idx) {
  return getFaceName(FACE_CODES[idx]);
}

function sameTripleCyclic(a, b) {
  for (let shift = 0; shift < 3; shift++) {
    if (a[0] === b[shift] && a[1] === b[(shift + 1) % 3] && a[2] === b[(shift + 2) % 3]) {
      return shift;
    }
  }
  return -1;
}

export function countFaceletColors(facelets) {
  const counts = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  let unpainted = 0;
  for (let i = 0; i < 54; i++) {
    const ch = facelets[i];
    if (ch && Object.prototype.hasOwnProperty.call(counts, ch)) {
      counts[ch] += 1;
    } else {
      unpainted += 1;
    }
  }
  return { counts, unpainted };
}

/**
 * Validates a 54-sticker input (string or array of 54 characters in U/R/F/D/L/B).
 * Returns { valid: boolean, error?: string, code?: string, facelets?: string, isSolved?: boolean }.
 */
export function validateCubeInput(input) {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split('')
      : null;

  if (!arr || arr.length !== 54) {
    return {
      valid: false,
      code: 'LENGTH',
      error: t('validator.length'),
    };
  }

  const { counts, unpainted } = countFaceletColors(arr);
  if (unpainted > 0) {
    return {
      valid: false,
      code: 'UNPAINTED',
      error: t(unpainted === 1 ? 'validator.unpaintedSingular' : 'validator.unpaintedPlural', {
        count: unpainted,
      }),
    };
  }

  // 1. Check 9 of each color
  const countErrors = [];
  for (const face of FACES) {
    if (counts[face] !== 9) {
      countErrors.push(`${colorName(face)}: ${counts[face]}/9`);
    }
  }
  if (countErrors.length > 0) {
    return {
      valid: false,
      code: 'COLOR_COUNT',
      error: t('validator.colorCount', { details: countErrors.join(', ') }),
    };
  }

  // 2. Check centers (6 distinct colors + valid 3D orientation)
  const centers = CENTER_INDICES.map((idx) => arr[idx]);
  const centerSeen = new Map();
  for (let i = 0; i < 6; i++) {
    const c = centers[i];
    if (centerSeen.has(c)) {
      return {
        valid: false,
        code: 'DUPLICATE_CENTER',
        error: t('validator.duplicateCenter', {
          color: colorName(c),
          faceA: faceLabel(centerSeen.get(c)),
          faceB: faceLabel(i),
        }),
      };
    }
    centerSeen.set(c, i);
  }

  // Check opposite center pairs: (U,D)=(0,3), (R,L)=(1,4), (F,B)=(2,5)
  const oppositePairs = [
    [0, 3],
    [1, 4],
    [2, 5],
  ];
  for (const [a, b] of oppositePairs) {
    if (OPPOSITE_PAIR[centers[a]] !== centers[b]) {
      return {
        valid: false,
        code: 'OPPOSITE_CENTERS',
        error: t('validator.oppositeCenters', {
          colorA: colorName(centers[a]),
          faceA: faceLabel(a),
          expectedColor: colorName(OPPOSITE_PAIR[centers[a]]),
          actualColor: colorName(centers[b]),
        }),
      };
    }
  }

  const centerKey = centers.join('');
  if (!VALID_CENTER_MAP.has(centerKey)) {
    // Find expected R center for given U and F
    let expectedR = null;
    for (const [validKey] of VALID_CENTER_MAP.entries()) {
      if (validKey[0] === centers[0] && validKey[2] === centers[2]) {
        expectedR = validKey[1];
        break;
      }
    }
    const hint = expectedR
      ? t('validator.centerChiralityHint', {
          upColor: colorName(centers[0]),
          frontColor: colorName(centers[2]),
          expectedRight: colorName(expectedR),
        })
      : '';
    return {
      valid: false,
      code: 'CENTER_CHIRALITY',
      error: `${t('validator.centerChirality')}${hint}`,
    };
  }

  // 3. Validate all 8 corner pieces (real pieces, valid cyclic order, no duplicates)
  const seenCorners = new Set();
  for (let i = 0; i < 8; i++) {
    const stickerColors = CORNER_FACELETS[i].map((idx) => arr[idx]);
    const sortedColors = [...stickerColors].sort().join('');

    let matchedId = -1;
    let matchedOrder = false;
    for (let j = 0; j < 8; j++) {
      const targetSorted = [...CORNER_COLORS[j]].sort().join('');
      if (sortedColors === targetSorted) {
        matchedId = j;
        matchedOrder = sameTripleCyclic(stickerColors, CORNER_COLORS[j]) !== -1;
        break;
      }
    }

    if (matchedId === -1) {
      return {
        valid: false,
        code: 'INVALID_CORNER',
        error: t('validator.invalidCorner', {
          corner: CORNER_NAMES[i],
          colors: stickerColors.map(colorName).join('-'),
        }),
      };
    }

    if (!matchedOrder) {
      return {
        valid: false,
        code: 'CORNER_STICKER_ORDER',
        error: t('validator.cornerOrder', {
          corner: CORNER_NAMES[i],
          colors: stickerColors.map(colorName).join('-'),
        }),
      };
    }

    if (seenCorners.has(matchedId)) {
      return {
        valid: false,
        code: 'DUPLICATE_CORNER',
        error: t('validator.duplicateCorner', {
          colors: CORNER_COLORS[matchedId].map(colorName).join('-'),
        }),
      };
    }
    seenCorners.add(matchedId);
  }

  // 4. Validate all 12 edge pieces (real pieces, no duplicates)
  const seenEdges = new Set();
  for (let i = 0; i < 12; i++) {
    const s0 = arr[EDGE_FACELETS[i][0]];
    const s1 = arr[EDGE_FACELETS[i][1]];

    let matchedId = -1;
    for (let j = 0; j < 12; j++) {
      const [e0, e1] = EDGE_COLORS[j];
      if ((s0 === e0 && s1 === e1) || (s0 === e1 && s1 === e0)) {
        matchedId = j;
        break;
      }
    }

    if (matchedId === -1) {
      return {
        valid: false,
        code: 'INVALID_EDGE',
        error: t('validator.invalidEdge', {
          edge: EDGE_NAMES[i],
          colorA: colorName(s0),
          colorB: colorName(s1),
        }),
      };
    }

    if (seenEdges.has(matchedId)) {
      return {
        valid: false,
        code: 'DUPLICATE_EDGE',
        error: t('validator.duplicateEdge', {
          colorA: colorName(EDGE_COLORS[matchedId][0]),
          colorB: colorName(EDGE_COLORS[matchedId][1]),
        }),
      };
    }
    seenEdges.add(matchedId);
  }

  // 5. Build Cube and normalize to upright orientation before checking twist, flip & permutation parity
  const facelets = arr.join('');
  const cube = Cube.fromString(facelets);
  const upright = cube.upright();
  if (upright) {
    cube.move(upright);
  }

  // Corner twist check: sum(co) % 3 === 0
  const twistSum = cube.co.reduce((acc, v) => acc + v, 0);
  if (twistSum % 3 !== 0) {
    return {
      valid: false,
      code: 'CORNER_TWIST',
      error: t('validator.cornerTwist'),
    };
  }

  // Edge flip check: sum(eo) % 2 === 0
  const flipSum = cube.eo.reduce((acc, v) => acc + v, 0);
  if (flipSum % 2 !== 0) {
    return {
      valid: false,
      code: 'EDGE_FLIP',
      error: t('validator.edgeFlip'),
    };
  }

  // Permutation parity check: cornerParity === edgeParity
  if (cube.cornerParity() !== cube.edgeParity()) {
    return {
      valid: false,
      code: 'PERMUTATION_PARITY',
      error: t('validator.permutationParity'),
    };
  }

  return {
    valid: true,
    facelets,
    isSolved: cube.isSolved(),
  };
}
