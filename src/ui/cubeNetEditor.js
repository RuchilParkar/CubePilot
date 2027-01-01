import { COLOR_INFO, FACES } from '../cube/constants.js';
import { SOLVED_FACELETS } from '../cube/cubeState.js';
import { countFaceletColors, validateCubeInput } from '../cube/validator.js';
import { getColorName, t } from '../i18n/index.js';

const NET_LAYOUT = [
  { face: 'U', label: 'U', col: 2, row: 1, baseIndex: 0 },
  { face: 'L', label: 'L', col: 1, row: 2, baseIndex: 36 },
  { face: 'F', label: 'F', col: 2, row: 2, baseIndex: 18 },
  { face: 'R', label: 'R', col: 3, row: 2, baseIndex: 9 },
  { face: 'B', label: 'B', col: 4, row: 2, baseIndex: 45 },
  { face: 'D', label: 'D', col: 2, row: 3, baseIndex: 27 },
];

const CENTER_SET = new Set([4, 13, 22, 31, 40, 49]);

export class CubeNetEditor {
  constructor({
    paletteEl,
    netEl,
    statusEl,
    onApply,
    onApplyAndSolve,
    onSyncFrom3D,
    onStickersChange,
  }) {
    this.paletteEl = paletteEl;
    this.netEl = netEl;
    this.statusEl = statusEl;
    this.onApply = onApply;
    this.onApplyAndSolve = onApplyAndSolve;
    this.onSyncFrom3D = onSyncFrom3D;
    this.onStickersChange = onStickersChange || null;

    this.stickers = SOLVED_FACELETS.split('');
    this.selectedColor = 'U';
    this.zoomFace = null; // null = full 4x3 net, or 'U'|'L'|'F'|'R'|'B'|'D'
    this.lowConfidenceMap = new Map();
    this._isPainting = false;
    this._stickerButtons = new Array(54);
    this._faceBlocks = {};
    this._paletteButtons = {};
    this._paletteNames = {};
    this._countLabels = {};

    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    this._buildPalette();
    this._buildNet();
    this.render();
  }

  _buildPalette() {
    this.paletteEl.innerHTML = '';
    for (const face of FACES) {
      const info = COLOR_INFO[face];
      const colorLabel = getColorName(face);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-swatch';
      btn.dataset.color = face;
      btn.setAttribute('aria-label', t('netEditor.selectColorAria', { color: colorLabel }));
      btn.setAttribute('aria-pressed', String(face === this.selectedColor));

      const chip = document.createElement('span');
      chip.className = 'swatch-chip';
      chip.style.backgroundColor = info.hex;

      const meta = document.createElement('span');
      meta.className = 'swatch-meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'swatch-name';
      nameEl.textContent = colorLabel;

      const countEl = document.createElement('span');
      countEl.className = 'swatch-count';
      countEl.textContent = '9/9';

      meta.appendChild(nameEl);
      meta.appendChild(countEl);
      btn.appendChild(chip);
      btn.appendChild(meta);

      btn.addEventListener('click', () => {
        this.setSelectedColor(face);
      });

      this.paletteEl.appendChild(btn);
      this._paletteButtons[face] = btn;
      this._paletteNames[face] = nameEl;
      this._countLabels[face] = countEl;
    }
  }

  _buildNet() {
    this.netEl.innerHTML = '';
    for (const block of NET_LAYOUT) {
      const faceGrid = document.createElement('div');
      faceGrid.className = 'net-face';
      faceGrid.dataset.face = block.face;
      faceGrid.style.gridColumn = String(block.col);
      faceGrid.style.gridRow = String(block.row);
      faceGrid.setAttribute('aria-label', t('netEditor.faceAriaLabel', { face: block.label }));
      this._faceBlocks[block.face] = faceGrid;

      for (let i = 0; i < 9; i++) {
        const idx = block.baseIndex + i;
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'net-sticker';
        cell.dataset.index = String(idx);
        cell.dataset.face = block.label;
        cell.dataset.slotNum = String(i + 1);
        cell.setAttribute('aria-label', t('netEditor.stickerAriaLabel', { face: block.label, num: i + 1 }));

        if (i === 4) {
          cell.classList.add('is-center');
          cell.textContent = block.label;
        }

        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this._isPainting = true;
          this.paintSticker(idx);
        });

        cell.addEventListener('click', (e) => {
          if (e.detail === 0) {
            this.paintSticker(idx);
          }
        });

        faceGrid.appendChild(cell);
        this._stickerButtons[idx] = cell;
      }

      this.netEl.appendChild(faceGrid);
    }

    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  _onPointerMove(event) {
    if (!this._isPainting) return;
    const el = document.elementFromPoint(event.clientX, event.clientY);
    if (!el) return;
    const cell = el.closest?.('.net-sticker');
    if (cell && cell.dataset.index != null) {
      const idx = Number(cell.dataset.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < 54) {
        this.paintSticker(idx);
      }
    }
  }

  _onPointerUp() {
    this._isPainting = false;
  }

  setSelectedColor(colorCode) {
    if (!COLOR_INFO[colorCode]) return;
    this.selectedColor = colorCode;
    for (const face of FACES) {
      const btn = this._paletteButtons[face];
      const active = face === colorCode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  setZoomFace(face) {
    const valid = face && this._faceBlocks[face] ? face : null;
    this.zoomFace = valid;
    this.netEl.classList.toggle('is-zoomed', Boolean(valid));
    for (const [f, blockEl] of Object.entries(this._faceBlocks)) {
      blockEl.classList.toggle('is-zoom-hidden', Boolean(valid && f !== valid));
      blockEl.classList.toggle('is-zoom-target', f === valid);
    }
  }

  getFacesWithLowConfidence() {
    const flagged = new Set();
    for (const idx of this.lowConfidenceMap.keys()) {
      const block = NET_LAYOUT.find((b) => idx >= b.baseIndex && idx < b.baseIndex + 9);
      if (block) flagged.add(block.face);
    }
    return flagged;
  }

  paintSticker(index) {
    if (index < 0 || index >= 54) return;
    const changedColor = this.stickers[index] !== this.selectedColor;
    const hadFlag = this.lowConfidenceMap.delete(index);
    if (!changedColor && !hadFlag) return;

    this.stickers[index] = this.selectedColor;
    this.render();
    if (this.onStickersChange) {
      this.onStickersChange({ lowConfidenceCount: this.lowConfidenceMap.size });
    }
  }

  loadFromFacelets(facelets) {
    if (typeof facelets !== 'string' || facelets.length !== 54) return;
    this.stickers = facelets.split('');
    this.lowConfidenceMap.clear();
    this.render();
  }

  loadScanResult({ stickers, lowConfidence = [] }) {
    if (!Array.isArray(stickers) || stickers.length !== 54) return;
    this.stickers = [...stickers];
    this.lowConfidenceMap.clear();
    for (const item of lowConfidence) {
      this.lowConfidenceMap.set(item.index, item);
    }
    this.render();
  }

  clearOuterStickers() {
    for (let i = 0; i < 54; i++) {
      if (!CENTER_SET.has(i)) {
        this.stickers[i] = null;
      }
    }
    this.lowConfidenceMap.clear();
    this.render();
  }

  resetSolved() {
    this.stickers = SOLVED_FACELETS.split('');
    this.lowConfidenceMap.clear();
    this.render();
  }

  validate() {
    return validateCubeInput(this.stickers);
  }

  _formatLowConfidenceReason(item) {
    if (!item) return '';
    if (item.reasonType === 'closePair') {
      return t('scanner.classifier.closePair', {
        assigned: getColorName(item.assigned),
        runnerUp: getColorName(item.runnerUp),
      });
    }
    if (item.reasonType === 'balanceAdjusted') {
      return t('scanner.classifier.balanceAdjusted', {
        runnerUp: getColorName(item.runnerUp),
      });
    }
    if (item.reasonType === 'uncertainLighting') {
      return t('scanner.classifier.uncertainLighting', {
        runnerUp: getColorName(item.runnerUp),
      });
    }
    return item.reason || '';
  }

  refreshLocale() {
    this.render();
  }

  render() {
    const { counts, unpainted } = countFaceletColors(this.stickers);

    for (const face of FACES) {
      const btn = this._paletteButtons[face];
      const colorLabel = getColorName(face);
      btn.classList.toggle('active', face === this.selectedColor);
      btn.setAttribute('aria-pressed', String(face === this.selectedColor));
      btn.setAttribute('aria-label', t('netEditor.selectColorAria', { color: colorLabel }));
      if (this._paletteNames[face]) {
        this._paletteNames[face].textContent = colorLabel;
      }

      const countEl = this._countLabels[face];
      const count = counts[face];
      countEl.textContent = `${count}/9`;
      countEl.classList.toggle('count-ok', count === 9);
      countEl.classList.toggle('count-over', count > 9);
    }

    for (const block of NET_LAYOUT) {
      const faceEl = this._faceBlocks[block.face];
      if (faceEl) {
        faceEl.setAttribute('aria-label', t('netEditor.faceAriaLabel', { face: block.label }));
      }
    }

    for (let i = 0; i < 54; i++) {
      const cell = this._stickerButtons[i];
      const code = this.stickers[i];
      const info = code ? COLOR_INFO[code] : null;
      if (info) {
        cell.style.backgroundColor = info.hex;
        cell.style.color = info.textHex;
        cell.classList.remove('unpainted');
      } else {
        cell.style.backgroundColor = '';
        cell.style.color = '';
        cell.classList.add('unpainted');
      }

      const baseAria = t('netEditor.stickerAriaLabel', {
        face: cell.dataset.face,
        num: cell.dataset.slotNum,
      });
      const lowConf = this.lowConfidenceMap.get(i);
      cell.classList.toggle('is-low-confidence', Boolean(lowConf));
      if (lowConf) {
        const reason = this._formatLowConfidenceReason(lowConf);
        cell.title = reason;
        cell.setAttribute(
          'aria-label',
          t('netEditor.stickerLowConfAria', {
            face: cell.dataset.face,
            num: cell.dataset.slotNum,
            reason,
          })
        );
      } else {
        cell.removeAttribute('title');
        cell.setAttribute('aria-label', baseAria);
      }
    }

    this._renderValidationStatus(unpainted);
  }

  _renderValidationStatus(unpainted) {
    this.statusEl.classList.remove('status-valid', 'status-error', 'status-incomplete');
    if (unpainted > 0) {
      this.statusEl.classList.add('status-incomplete');
      this.statusEl.textContent = t(
        unpainted === 1 ? 'netEditor.paintRemainingSingular' : 'netEditor.paintRemainingPlural',
        { count: unpainted }
      );
      return;
    }

    const result = validateCubeInput(this.stickers);
    if (result.valid) {
      this.statusEl.classList.add('status-valid');
      this.statusEl.textContent = result.isSolved
        ? t('netEditor.validSolved')
        : t('netEditor.validSolvable');
    } else {
      this.statusEl.classList.add('status-error');
      this.statusEl.textContent = result.error;
    }
  }

  triggerApply() {
    const result = this.validate();
    this.render();
    if (!result.valid) {
      this.statusEl.classList.remove('status-incomplete');
      this.statusEl.classList.add('status-error');
      this.statusEl.textContent = result.error;
      return result;
    }
    if (this.onApply) this.onApply(result.facelets);
    return result;
  }

  triggerApplyAndSolve() {
    const result = this.validate();
    this.render();
    if (!result.valid) {
      this.statusEl.classList.remove('status-incomplete');
      this.statusEl.classList.add('status-error');
      this.statusEl.textContent = result.error;
      return result;
    }
    if (this.onApplyAndSolve) this.onApplyAndSolve(result.facelets);
    return result;
  }

  dispose() {
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
  }
}
