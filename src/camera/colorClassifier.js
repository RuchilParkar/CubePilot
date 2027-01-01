import { FACES } from '../cube/constants.js';
import { getColorName, t } from '../i18n/index.js';
import { SCAN_STEPS } from './scanSteps.js';

// D65 reference white point
const REF_X = 0.95047;
const REF_Y = 1.00000;
const REF_Z = 1.08883;

const GRID_MARGIN_RATIO = 0.11;
const GRID_SPAN_RATIO = 1 - GRID_MARGIN_RATIO * 2; // 0.78
const PATCH_RADIUS_RATIO = 0.14; // Centered ~28% of cell width/height

export const SCAN_GRID_LAYOUT = {
  marginRatio: GRID_MARGIN_RATIO,
  spanRatio: GRID_SPAN_RATIO,
  patchRadiusRatio: PATCH_RADIUS_RATIO,
};

function linearizeChannel(channel255) {
  const c = Math.max(0, Math.min(255, channel255)) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function labPivot(t) {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

export function rgbToLab(r, g, b) {
  const rl = linearizeChannel(r);
  const gl = linearizeChannel(g);
  const bl = linearizeChannel(b);

  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / REF_X;
  const y = (0.2126729 * rl + 0.7151522 * gl + 0.0721750 * bl) / REF_Y;
  const z = (0.0193339 * rl + 0.1191920 * gl + 0.9503041 * bl) / REF_Z;

  const fx = labPivot(x);
  const fy = labPivot(y);
  const fz = labPivot(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

export function labDistance(lab1, lab2, { lightnessWeight = 0.7 } = {}) {
  const dL = (lab1.L - lab2.L) * lightnessWeight;
  const da = lab1.a - lab2.a;
  const db = lab1.b - lab2.b;
  return Math.sqrt(dL * dL + da * da + db * db);
}

function medianSorted(values) {
  const len = values.length;
  if (len === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = len >> 1;
  if (len % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function computeMedianRgb(samples) {
  if (!samples || samples.length === 0) {
    return { r: 0, g: 0, b: 0 };
  }
  const rs = [];
  const gs = [];
  const bs = [];
  for (let i = 0; i < samples.length; i++) {
    rs.push(samples[i].r);
    gs.push(samples[i].g);
    bs.push(samples[i].b);
  }
  return {
    r: medianSorted(rs),
    g: medianSorted(gs),
    b: medianSorted(bs),
  };
}

/**
 * Samples the median RGB & Lab values for each of the 9 cells (row-major 0..8)
 * inside the centered 3x3 square overlay of a captured square ImageData frame.
 * Never mirrors coordinates even if a preview element is CSS-mirrored.
 */
export function sampleFaceGridFromImageData(imageData, width, height) {
  const data = imageData.data || imageData;
  const size = Math.min(width, height);
  const offsetX = Math.floor((width - size) / 2);
  const offsetY = Math.floor((height - size) / 2);

  const gridStart = size * GRID_MARGIN_RATIO;
  const cellSize = (size * GRID_SPAN_RATIO) / 3;
  const patchRadius = Math.max(2, Math.floor(cellSize * PATCH_RADIUS_RATIO));
  const step = patchRadius >= 10 ? 2 : 1;

  const cells = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = Math.round(offsetX + gridStart + (col + 0.5) * cellSize);
      const cy = Math.round(offsetY + gridStart + (row + 0.5) * cellSize);

      const rs = [];
      const gs = [];
      const bs = [];

      const yMin = Math.max(0, cy - patchRadius);
      const yMax = Math.min(height - 1, cy + patchRadius);
      const xMin = Math.max(0, cx - patchRadius);
      const xMax = Math.min(width - 1, cx + patchRadius);

      for (let py = yMin; py <= yMax; py += step) {
        for (let px = xMin; px <= xMax; px += step) {
          const offset = (py * width + px) * 4;
          rs.push(data[offset]);
          gs.push(data[offset + 1]);
          bs.push(data[offset + 2]);
        }
      }

      const rgb = {
        r: medianSorted(rs),
        g: medianSorted(gs),
        b: medianSorted(bs),
      };
      cells.push({
        rgb,
        lab: rgbToLab(rgb.r, rgb.g, rgb.b),
      });
    }
  }
  return cells;
}

/**
 * Min-cost max-flow solving exact 48 outer sticker -> 6 color (capacity 8 each) assignment.
 * Guarantees exactly 8 outer stickers (+ 1 center = 9 total) per color with minimum total Lab distance.
 */
function solveExactColorAssignment(costMatrix) {
  const numStickers = costMatrix.length; // 48
  const numColors = 6;
  const SRC = 0;
  const STICKER_OFFSET = 1;
  const COLOR_OFFSET = 1 + numStickers;
  const SINK = COLOR_OFFSET + numColors;
  const totalNodes = SINK + 1;

  const adj = Array.from({ length: totalNodes }, () => []);
  const addEdge = (u, v, cap, cost) => {
    adj[u].push({ to: v, rev: adj[v].length, cap, cost });
    adj[v].push({ to: u, rev: adj[u].length - 1, cap: 0, cost: -cost });
  };

  for (let i = 0; i < numStickers; i++) {
    addEdge(SRC, STICKER_OFFSET + i, 1, 0);
    for (let c = 0; c < numColors; c++) {
      addEdge(STICKER_OFFSET + i, COLOR_OFFSET + c, 1, costMatrix[i][c]);
    }
  }

  for (let c = 0; c < numColors; c++) {
    addEdge(COLOR_OFFSET + c, SINK, 8, 0);
  }

  const INF = 1e12;
  const EPS = 1e-9;

  while (true) {
    const dist = new Array(totalNodes).fill(INF);
    const parentNode = new Array(totalNodes).fill(-1);
    const parentEdge = new Array(totalNodes).fill(-1);
    const inQueue = new Array(totalNodes).fill(false);

    dist[SRC] = 0;
    const queue = [SRC];
    inQueue[SRC] = true;

    for (let head = 0; head < queue.length; head++) {
      const u = queue[head];
      inQueue[u] = false;
      const edges = adj[u];
      for (let ei = 0; ei < edges.length; ei++) {
        const edge = edges[ei];
        if (edge.cap > 0 && dist[u] + edge.cost + EPS < dist[edge.to]) {
          dist[edge.to] = dist[u] + edge.cost;
          parentNode[edge.to] = u;
          parentEdge[edge.to] = ei;
          if (!inQueue[edge.to]) {
            queue.push(edge.to);
            inQueue[edge.to] = true;
          }
        }
      }
    }

    if (parentNode[SINK] === -1) break;

    let cur = SINK;
    while (cur !== SRC) {
      const p = parentNode[cur];
      const ei = parentEdge[cur];
      const edge = adj[p][ei];
      edge.cap -= 1;
      adj[cur][edge.rev].cap += 1;
      cur = p;
    }
  }

  const assignment = new Array(numStickers).fill(0);
  for (let i = 0; i < numStickers; i++) {
    const edges = adj[STICKER_OFFSET + i];
    for (const edge of edges) {
      if (edge.to >= COLOR_OFFSET && edge.to < SINK && edge.cap === 0) {
        assignment[i] = edge.to - COLOR_OFFSET;
        break;
      }
    }
  }
  return assignment;
}

const CONFUSABLE_PAIRS = new Set([
  'R:L', 'L:R', // Red vs Orange
  'U:D', 'D:U', // White vs Yellow
]);

/**
 * Classifies 6 captured faces (keyed by face 'U','R','F','D','L','B' or ordered array)
 * using the 6 center stickers as Lab references and balancing all 48 outer stickers
 * to exactly 9 per color.
 *
 * Returns {
 *   facelets: string (54 chars),
 *   stickers: string[] (54 chars),
 *   lowConfidence: Array<{ index: number, assigned: string, runnerUp: string, margin: number, reason: string }>,
 *   centerWarnings: string[]
 * }
 */
export function classifyScannedFaces(capturedByFace) {
  const stepFaces = SCAN_STEPS.map((s) => s.face); // ['U', 'R', 'F', 'D', 'L', 'B']
  const references = {};
  const centerWarnings = [];

  for (const step of SCAN_STEPS) {
    const cells = capturedByFace[step.face];
    if (!Array.isArray(cells) || cells.length !== 9) {
      throw new Error(`Missing 9 sampled cells for face ${step.face}`);
    }
    const centerCell = cells[4];
    const lab = centerCell.lab || rgbToLab(centerCell.rgb.r, centerCell.rgb.g, centerCell.rgb.b);
    references[step.face] = lab;
  }

  // Warn if any two centers are unusually close in Lab space (possible wrong face orientation during scan)
  for (let i = 0; i < stepFaces.length; i++) {
    for (let j = i + 1; j < stepFaces.length; j++) {
      const f1 = stepFaces[i];
      const f2 = stepFaces[j];
      const d = labDistance(references[f1], references[f2]);
      if (d < 12) {
        centerWarnings.push(
          t('scanner.classifier.centerSimilar', {
            colorA: getColorName(f1),
            colorB: getColorName(f2),
          })
        );
      }
    }
  }

  const outerStickers = [];
  const costMatrix = [];
  const stickers = new Array(54).fill('U');

  for (const step of SCAN_STEPS) {
    const cells = capturedByFace[step.face];
    for (let localIdx = 0; localIdx < 9; localIdx++) {
      const faceletIndex = step.baseIndex + localIdx;
      if (localIdx === 4) {
        stickers[faceletIndex] = step.centerColor;
        continue;
      }

      const cell = cells[localIdx];
      const lab = cell.lab || rgbToLab(cell.rgb.r, cell.rgb.g, cell.rgb.b);
      const costs = FACES.map((colorCode) => labDistance(lab, references[colorCode]));
      outerStickers.push({ faceletIndex, costs, lab });
      costMatrix.push(costs);
    }
  }

  const assignment = solveExactColorAssignment(costMatrix);
  const lowConfidence = [];

  for (let i = 0; i < outerStickers.length; i++) {
    const { faceletIndex, costs } = outerStickers[i];
    const colorIdx = assignment[i];
    const assignedCode = FACES[colorIdx];
    stickers[faceletIndex] = assignedCode;

    const assignedCost = costs[colorIdx];
    let bestOtherIdx = -1;
    let bestOtherCost = Infinity;
    for (let c = 0; c < FACES.length; c++) {
      if (c === colorIdx) continue;
      if (costs[c] < bestOtherCost) {
        bestOtherCost = costs[c];
        bestOtherIdx = c;
      }
    }

    const runnerUpCode = FACES[bestOtherIdx];
    const margin = bestOtherCost - assignedCost;
    const isConfusablePair = CONFUSABLE_PAIRS.has(`${assignedCode}:${runnerUpCode}`);
    const marginThreshold = isConfusablePair ? 15 : 8;

    if (margin < marginThreshold || assignedCost > 40) {
      let reasonType;
      let reason;
      if (isConfusablePair) {
        reasonType = 'closePair';
        reason = t('scanner.classifier.closePair', {
          assigned: getColorName(assignedCode),
          runnerUp: getColorName(runnerUpCode),
        });
      } else if (margin < 0) {
        reasonType = 'balanceAdjusted';
        reason = t('scanner.classifier.balanceAdjusted', {
          runnerUp: getColorName(runnerUpCode),
        });
      } else {
        reasonType = 'uncertainLighting';
        reason = t('scanner.classifier.uncertainLighting', {
          runnerUp: getColorName(runnerUpCode),
        });
      }

      lowConfidence.push({
        index: faceletIndex,
        assigned: assignedCode,
        runnerUp: runnerUpCode,
        margin: Math.round(margin * 10) / 10,
        reasonType,
        reason,
      });
    }
  }

  return {
    facelets: stickers.join(''),
    stickers,
    lowConfidence,
    centerWarnings,
  };
}
