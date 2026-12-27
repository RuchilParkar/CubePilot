const CODE_TO_FACE = {
  KeyU: 'U',
  KeyD: 'D',
  KeyL: 'L',
  KeyR: 'R',
  KeyF: 'F',
  KeyB: 'B',
};

function isEditableTarget(target) {
  if (!target || typeof target.tagName !== 'string') return false;
  const tag = target.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.isContentEditable);
}

export class KeyboardMoveController {
  constructor({
    onMove,
    onUndo,
    onTogglePlay,
    onStepNext,
    onStepPrev,
    onModifierChange,
    isBlocked = () => false,
  }) {
    this.onMove = onMove;
    this.onUndo = onUndo;
    this.onTogglePlay = onTogglePlay;
    this.onStepNext = onStepNext;
    this.onStepPrev = onStepPrev;
    this.onModifierChange = onModifierChange;
    this.isBlocked = isBlocked;

    this.modifier = ''; // '', "'", or '2'
    this._handleKeyDown = this._handleKeyDown.bind(this);
  }

  attach(target = window) {
    this._target = target;
    target.addEventListener('keydown', this._handleKeyDown);
  }

  detach() {
    if (this._target) {
      this._target.removeEventListener('keydown', this._handleKeyDown);
      this._target = null;
    }
  }

  setModifier(nextModifier) {
    const normalized = nextModifier === "'" || nextModifier === '2' ? nextModifier : '';
    this.modifier = normalized;
    if (this.onModifierChange) {
      this.onModifierChange(this.modifier);
    }
  }

  toggleModifier(mod) {
    this.setModifier(this.modifier === mod ? '' : mod);
  }

  _handleKeyDown(event) {
    if (isEditableTarget(event.target)) return;
    if (this.isBlocked()) return;

    // Undo via Ctrl+Z / Cmd+Z
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyZ') {
      event.preventDefault();
      if (this.onUndo) this.onUndo();
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.code === 'Escape' && this.modifier) {
      event.preventDefault();
      this.setModifier('');
      return;
    }

    if (event.code === 'Digit2' || event.code === 'Numpad2' || event.key === '2') {
      event.preventDefault();
      this.toggleModifier('2');
      return;
    }

    if (event.code === 'Quote' || event.key === "'") {
      event.preventDefault();
      this.toggleModifier("'");
      return;
    }

    if (event.code === 'Space') {
      if (this.onTogglePlay) {
        event.preventDefault();
        this.onTogglePlay();
      }
      return;
    }

    if (event.code === 'ArrowRight') {
      if (this.onStepNext) {
        event.preventDefault();
        this.onStepNext();
      }
      return;
    }

    if (event.code === 'ArrowLeft') {
      if (this.onStepPrev) {
        event.preventDefault();
        this.onStepPrev();
      }
      return;
    }

    const face = CODE_TO_FACE[event.code];
    if (!face) return;

    event.preventDefault();
    let suffix = '';
    if (this.modifier) {
      suffix = this.modifier;
      this.setModifier('');
    } else if (event.shiftKey) {
      suffix = "'";
    }

    if (this.onMove) {
      this.onMove(`${face}${suffix}`);
    }
  }
}
