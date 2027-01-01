import { COLOR_INFO } from '../cube/constants.js';
import { getColorName, t } from '../i18n/index.js';

/**
 * Guided 6-face scan sequence in exact cubejs face order: U -> R -> F -> D -> L -> B.
 * Standard color scheme: White=U, Red=R, Green=F, Yellow=D, Orange=L, Blue=B.
 */
export const SCAN_STEPS = [
  {
    stepNumber: 1,
    face: 'U',
    baseIndex: 0,
    centerColor: 'U',
    topColor: 'B',
    leftColor: 'L',
    rightColor: 'R',
    bottomColor: 'F',
    title: 'White center, Blue on top',
    instruction: 'Hold the White center facing the camera with the Blue side at the top',
  },
  {
    stepNumber: 2,
    face: 'R',
    baseIndex: 9,
    centerColor: 'R',
    topColor: 'U',
    leftColor: 'F',
    rightColor: 'B',
    bottomColor: 'D',
    title: 'Red center, White on top',
    instruction: 'Hold the Red center facing the camera with the White side at the top',
  },
  {
    stepNumber: 3,
    face: 'F',
    baseIndex: 18,
    centerColor: 'F',
    topColor: 'U',
    leftColor: 'L',
    rightColor: 'R',
    bottomColor: 'D',
    title: 'Green center, White on top',
    instruction: 'Hold the Green center facing the camera with the White side at the top',
  },
  {
    stepNumber: 4,
    face: 'D',
    baseIndex: 27,
    centerColor: 'D',
    topColor: 'F',
    leftColor: 'L',
    rightColor: 'R',
    bottomColor: 'B',
    title: 'Yellow center, Green on top',
    instruction: 'Hold the Yellow center facing the camera with the Green side at the top',
  },
  {
    stepNumber: 5,
    face: 'L',
    baseIndex: 36,
    centerColor: 'L',
    topColor: 'U',
    leftColor: 'B',
    rightColor: 'F',
    bottomColor: 'D',
    title: 'Orange center, White on top',
    instruction: 'Hold the Orange center facing the camera with the White side at the top',
  },
  {
    stepNumber: 6,
    face: 'B',
    baseIndex: 45,
    centerColor: 'B',
    topColor: 'U',
    leftColor: 'R',
    rightColor: 'L',
    bottomColor: 'D',
    title: 'Blue center, White on top',
    instruction: 'Hold the Blue center facing the camera with the White side at the top',
  },
];

export function getScanStepByFace(face) {
  return SCAN_STEPS.find((s) => s.face === face) || null;
}

export function getScanStepTitle(step) {
  return t(`scanner.steps.${step.face}.title`);
}

export function getScanStepInstruction(step) {
  return t(`scanner.steps.${step.face}.instruction`);
}

/**
 * Generates a small SVG orientation diagram for a guided scan step:
 * shows the target center color in a 3x3 face grid plus the top-edge neighbor bar.
 */
export function renderStepDiagramSvg(step) {
  const centerHex = COLOR_INFO[step.centerColor].hex;
  const topHex = COLOR_INFO[step.topColor].hex;
  const topName = getColorName(step.topColor);
  const title = getScanStepTitle(step);

  const cells = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 14 + col * 14;
      const y = 22 + row * 14;
      const isCenter = row === 1 && col === 1;
      const fill = isCenter ? centerHex : '#cbd5e1';
      const stroke = isCenter ? 'rgba(22,32,50,0.45)' : 'rgba(22,32,50,0.16)';
      cells.push(
        `<rect x="${x}" y="${y}" width="12" height="12" rx="2.5" fill="${fill}" stroke="${stroke}" stroke-width="1" />`
      );
    }
  }

  return `
    <svg width="68" height="70" viewBox="0 0 68 70" fill="none" aria-label="${t('scanner.diagramAriaLabel', { title })}">
      <rect x="14" y="4" width="40" height="8" rx="3" fill="${topHex}" stroke="rgba(22,32,50,0.35)" stroke-width="1" />
      <path d="M34 14 L31 18 H37 Z" fill="#526077" />
      <rect x="10" y="19" width="48" height="47" rx="6" fill="#232c3d" stroke="rgba(22,32,50,0.2)" stroke-width="1" />
      ${cells.join('')}
      <title>${t('scanner.diagramTitle', { top: topName })}</title>
    </svg>
  `.trim();
}
