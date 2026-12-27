import { FACELET_SLOTS, getStickerFaceletIndex, parseMove } from './constants.js';

function rotateCoord3D(x, y, z, axis, quarterTurns) {
  // Right-handed rotation by quarterTurns * (pi/2) around +axis
  // Normalize quarterTurns mod 4 in {0, 1, 2, 3}
  const q = ((quarterTurns % 4) + 4) % 4;
  let rx = x;
  let ry = y;
  let rz = z;

  for (let i = 0; i < q; i++) {
    if (axis === 'x') {
      // +90 deg around +X: (x, y, z) -> (x, -z, y)
      const ny = -rz;
      const nz = ry;
      ry = ny;
      rz = nz;
    } else if (axis === 'y') {
      // +90 deg around +Y: (x, y, z) -> (z, y, -x)
      const nx = rz;
      const nz = -rx;
      rx = nx;
      rz = nz;
    } else if (axis === 'z') {
      // +90 deg around +Z: (x, y, z) -> (-y, x, z)
      const nx = -ry;
      const ny = rx;
      rx = nx;
      ry = ny;
    }
  }
  return [rx, ry, rz];
}

/**
 * Pure 3D geometry simulation of a move on the 54-char facelet string,
 * using the exact same axis/layer/angle conventions as RubiksCube3D.
 */
export function applyMoveToFacelets3D(facelets, moveStr) {
  if (typeof facelets !== 'string' || facelets.length !== 54) {
    throw new Error('Facelets must be a 54-character string');
  }
  const { axis, layer, angle } = parseMove(moveStr);
  const quarterTurns = Math.round(angle / (Math.PI / 2));

  const next = facelets.split('');
  for (let i = 0; i < 54; i++) {
    const slot = FACELET_SLOTS[i];
    const coord = slot[axis];
    if (coord !== layer) continue;

    const [nx, ny, nz] = rotateCoord3D(slot.x, slot.y, slot.z, axis, quarterTurns);
    const nv = [0, 0, 0];
    nv[slot.axis === 'x' ? 0 : slot.axis === 'y' ? 1 : 2] = slot.dir;
    const [nax, nay, naz] = rotateCoord3D(nv[0], nv[1], nv[2], axis, quarterTurns);

    let outAxis = 'x';
    let outDir = nax;
    if (nay !== 0) {
      outAxis = 'y';
      outDir = nay;
    } else if (naz !== 0) {
      outAxis = 'z';
      outDir = naz;
    }

    const targetIndex = getStickerFaceletIndex(nx, ny, nz, outAxis, outDir);
    next[targetIndex] = facelets[i];
  }
  return next.join('');
}

export function snapAngleToRightAngles(angleRadians) {
  return Math.round(angleRadians / (Math.PI / 2)) * (Math.PI / 2);
}
