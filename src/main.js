import './styles/main.css';
import { BASE_FACES, COLOR_INFO, FACES } from './cube/constants.js';
import { CubeState, generateScrambleMoves, SOLVED_FACELETS } from './cube/cubeState.js';
import { RubiksCube3D } from './cube/RubiksCube3D.js';
import { SolverClient } from './cube/solverClient.js';
import { SolutionPlaybackController } from './cube/solutionController.js';
import { CubeTimer } from './cube/timer.js';
import { KeyboardMoveController } from './ui/keyboardControls.js';
import { CubeNetEditor } from './ui/cubeNetEditor.js';
import { CameraScannerModal } from './camera/cameraScanner.js';
import { SCAN_STEPS } from './camera/scanSteps.js';

const PLAY_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4" /></svg>`;
const PAUSE_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>`;
const CHECK_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>`;

const cubeState = new CubeState();
const playback = new SolutionPlaybackController();

const viewportEl = document.getElementById('cube-viewport');
const movePadEl = document.getElementById('move-pad');
const moveCounterEl = document.getElementById('move-counter');
const timerDisplayEl = document.getElementById('timer-display');
const statusPillEl = document.getElementById('cube-status-pill');
const solverStatusEl = document.getElementById('solver-status-pill');
const orientationHintEl = document.getElementById('orientation-hint');
const scrambleReadoutEl = document.getElementById('scramble-readout');
const resetViewBtn = document.getElementById('btn-reset-view');
const kbdModEl = document.getElementById('keyboard-modifier-indicator');

const tabControlsBtn = document.getElementById('tab-controls');
const tabPaintBtn = document.getElementById('tab-paint');
const panelControlsEl = document.getElementById('panel-controls');
const panelPaintEl = document.getElementById('panel-paint');

const scrambleBtn = document.getElementById('btn-scramble');
const undoBtn = document.getElementById('btn-undo');
const resetBtn = document.getElementById('btn-reset');
const solveBtn = document.getElementById('btn-solve');
const solveLabelEl = document.getElementById('btn-solve-label');

const solutionCardEl = document.getElementById('solution-card');
const solutionMetaEl = document.getElementById('solution-meta');
const currentMoveBadgeEl = document.getElementById('current-move-badge');
const currentMoveStepEl = document.getElementById('current-move-step');
const currentMoveExplainEl = document.getElementById('current-move-explain');
const playbackControlsEl = document.getElementById('playback-controls');
const prevStepBtn = document.getElementById('btn-prev-step');
const playPauseBtn = document.getElementById('btn-play-pause');
const playPauseIconEl = document.getElementById('play-pause-icon');
const playPauseLabelEl = document.getElementById('play-pause-label');
const nextStepBtn = document.getElementById('btn-next-step');
const solutionStepsListEl = document.getElementById('solution-steps-list');
const speedButtons = Array.from(document.querySelectorAll('.speed-btn'));

const netFrom3dBtn = document.getElementById('btn-net-from-3d');
const netClearOuterBtn = document.getElementById('btn-net-clear-outer');
const netSolvedBtn = document.getElementById('btn-net-solved');
const netApplyBtn = document.getElementById('btn-net-apply');
const netApplySolveBtn = document.getElementById('btn-net-apply-solve');
const openScannerControlsBtn = document.getElementById('btn-open-scanner-controls');
const openScannerPaintBtn = document.getElementById('btn-open-scanner-paint');
const scanReviewBarEl = document.getElementById('scan-review-bar');
const scanReviewNoteEl = document.getElementById('scan-review-note');
const scanRetakeButtonsEl = document.getElementById('scan-retake-buttons');

const cube3D = new RubiksCube3D(viewportEl);
const timer = new CubeTimer((formatted) => {
  timerDisplayEl.textContent = formatted;
});

let activeTab = 'controls';
let isSolving = false;
let playLoopTimer = null;
let netDraftDirty = false;
let lastScanCaptures = null;
let lastCenterWarnings = [];

const solverClient = new SolverClient({
  onStatusChange: (status) => {
    solverStatusEl.classList.remove('ready', 'busy', 'error');
    if (status === 'initializing') {
      solverStatusEl.textContent = 'Loading solver';
      solverStatusEl.classList.add('busy');
    } else if (status === 'solving') {
      solverStatusEl.textContent = 'Solving';
      solverStatusEl.classList.add('busy');
    } else if (status === 'ready') {
      solverStatusEl.textContent = 'Solver ready';
      solverStatusEl.classList.add('ready');
    } else if (status === 'error') {
      solverStatusEl.textContent = 'Solver error';
      solverStatusEl.classList.add('error');
    }
  },
});

solverClient.init().catch(() => {});

const netEditor = new CubeNetEditor({
  paletteEl: document.getElementById('color-palette'),
  netEl: document.getElementById('cube-net'),
  statusEl: document.getElementById('net-validation-status'),
  onApply: (facelets) => {
    applyPaintedState(facelets, { andSolve: false });
  },
  onApplyAndSolve: (facelets) => {
    applyPaintedState(facelets, { andSolve: true });
  },
  onStickersChange: ({ lowConfidenceCount }) => {
    if (lastScanCaptures) {
      renderScanReviewBar(lowConfidenceCount, lastCenterWarnings);
    }
  },
});

function renderScanReviewBar(lowConfidenceCount, centerWarnings = []) {
  if (!lastScanCaptures) {
    scanReviewBarEl.classList.add('hidden');
    return;
  }
  scanReviewBarEl.classList.remove('hidden');

  const messages = [];
  if (centerWarnings.length > 0) {
    messages.push(centerWarnings[0]);
  }
  if (lowConfidenceCount > 0) {
    messages.push(
      `${lowConfidenceCount} low-confidence sticker${lowConfidenceCount === 1 ? '' : 's'} marked (?) — tap to adjust or retake`
    );
  } else if (centerWarnings.length === 0) {
    messages.push('All 6 faces scanned — review the net or retake any face');
  }

  scanReviewNoteEl.textContent = messages.join(' · ');
  scanReviewNoteEl.classList.toggle('has-warnings', lowConfidenceCount > 0 || centerWarnings.length > 0);
}

function clearScanReview() {
  lastScanCaptures = null;
  lastCenterWarnings = [];
  scanReviewBarEl.classList.add('hidden');
}

function buildRetakeButtons() {
  scanRetakeButtonsEl.innerHTML = '';
  for (const step of SCAN_STEPS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'retake-face-btn';
    btn.title = `Retake ${step.title}`;
    const dot = document.createElement('span');
    dot.className = 'face-dot';
    dot.style.backgroundColor = COLOR_INFO[step.centerColor].hex;
    btn.appendChild(dot);
    btn.appendChild(document.createTextNode(step.face));
    btn.addEventListener('click', () => {
      scanner.open({ retakeFace: step.face, existingCaptures: lastScanCaptures });
    });
    scanRetakeButtonsEl.appendChild(btn);
  }
}

const scanner = new CameraScannerModal({
  modalEl: document.getElementById('scanner-modal'),
  videoEl: document.getElementById('scanner-video'),
  gridOverlayEl: document.getElementById('scanner-grid-overlay'),
  stepBadgeEl: document.getElementById('scanner-step-badge'),
  stepTitleEl: document.getElementById('scanner-step-title'),
  stepInstructionEl: document.getElementById('scanner-step-instruction'),
  stepDiagramEl: document.getElementById('scanner-step-diagram'),
  stepDotsEl: document.getElementById('scanner-step-dots'),
  errorBoxEl: document.getElementById('scanner-error-box'),
  errorTextEl: document.getElementById('scanner-error-text'),
  captureBtn: document.getElementById('btn-scanner-capture'),
  prevBtn: document.getElementById('btn-scanner-prev'),
  closeBtn: document.getElementById('btn-scanner-close'),
  fallbackManualBtn: document.getElementById('btn-scanner-manual-fallback'),
  mirrorToggleEl: document.getElementById('scanner-mirror-toggle'),
  onScanComplete: ({ stickers, lowConfidence, centerWarnings, capturedByFace }) => {
    lastScanCaptures = capturedByFace;
    lastCenterWarnings = centerWarnings || [];
    netDraftDirty = true;
    netEditor.loadScanResult({ stickers, lowConfidence });
    renderScanReviewBar(lowConfidence.length, lastCenterWarnings);
    setTab('paint');
  },
});

buildRetakeButtons();

function setTab(mode) {
  activeTab = mode === 'paint' ? 'paint' : 'controls';
  const isPaint = activeTab === 'paint';

  tabControlsBtn.classList.toggle('active', !isPaint);
  tabControlsBtn.setAttribute('aria-selected', String(!isPaint));
  tabPaintBtn.classList.toggle('active', isPaint);
  tabPaintBtn.setAttribute('aria-selected', String(isPaint));

  panelControlsEl.classList.toggle('hidden', isPaint);
  panelPaintEl.classList.toggle('hidden', !isPaint);

  if (isPaint && !netDraftDirty) {
    netEditor.loadFromFacelets(cubeState.asString());
  }
}

function syncNetIfNotDirty() {
  if (!netDraftDirty) {
    netEditor.loadFromFacelets(cubeState.asString());
  }
}

function applyPaintedState(facelets, { andSolve }) {
  if (isSolving) {
    solverClient.cancelPending();
    isSolving = false;
  }
  clearSolution();
  timer.reset();
  cubeState.loadFromFacelets(facelets);
  cube3D.syncFromFacelets(facelets);
  netDraftDirty = false;
  clearScanReview();
  scrambleReadoutEl.classList.add('hidden');
  scrambleReadoutEl.textContent = '';

  const uCenter = COLOR_INFO[facelets[4]]?.name || 'White';
  const fCenter = COLOR_INFO[facelets[22]]?.name || 'Green';
  orientationHintEl.textContent = `${uCenter} Top · ${fCenter} Front`;

  updateHeaderAndActions();
  setTab('controls');

  if (andSolve) {
    handleSolve();
  }
}

function stopAutoPlay() {
  playback.isPlaying = false;
  if (playLoopTimer !== null) {
    clearTimeout(playLoopTimer);
    playLoopTimer = null;
  }
}

function clearSolution({ hideCard = true } = {}) {
  stopAutoPlay();
  playback.clear();
  if (hideCard) {
    solutionCardEl.classList.add('hidden');
  }
}

function updateHeaderAndActions() {
  moveCounterEl.textContent = String(cubeState.moveCount);
  const solved = cubeState.isSolved();
  statusPillEl.textContent = solved ? 'Solved' : 'Scrambled';
  statusPillEl.classList.toggle('status-solved', solved);
  statusPillEl.classList.toggle('status-scrambled', !solved);

  if (solved && timer.running) {
    timer.stop();
  }

  undoBtn.disabled = !cubeState.canUndo() || isSolving;
  solveBtn.disabled = isSolving;
  solveLabelEl.textContent = isSolving ? 'Solving' : 'Solve';
}

const CENTER_INDEX_BY_FACE = { U: 4, R: 13, F: 22, D: 31, L: 40, B: 49 };

function renderSolutionUI() {
  if (!playback.hasSolution) {
    solutionCardEl.classList.add('hidden');
    return;
  }
  solutionCardEl.classList.remove('hidden');

  if (playback.alreadySolved) {
    solutionMetaEl.textContent = '0 moves';
    currentMoveBadgeEl.innerHTML = CHECK_SVG;
    currentMoveBadgeEl.classList.add('done');
    currentMoveBadgeEl.style.borderLeft = '';
    currentMoveStepEl.textContent = 'Already solved';
    currentMoveExplainEl.textContent = playback.currentExplanation;
    playbackControlsEl.classList.add('hidden');
    solutionStepsListEl.innerHTML = '';
    return;
  }

  playbackControlsEl.classList.remove('hidden');
  const total = playback.totalSteps;
  const timeInfo = playback.solveMs > 0 ? ` · ${playback.solveMs} ms` : '';
  solutionMetaEl.textContent = `${total} move${total === 1 ? '' : 's'}${timeInfo}`;

  if (playback.isAtEnd) {
    currentMoveBadgeEl.innerHTML = CHECK_SVG;
    currentMoveBadgeEl.classList.add('done');
    currentMoveBadgeEl.style.borderLeft = '';
    currentMoveStepEl.textContent = `Completed (${total} / ${total})`;
    currentMoveExplainEl.textContent = playback.currentExplanation;
  } else {
    const move = playback.currentMove;
    const faceChar = move[0];
    const centerColorCode = cubeState.asString()[CENTER_INDEX_BY_FACE[faceChar]] || faceChar;
    const colorMeta = COLOR_INFO[centerColorCode];
    currentMoveBadgeEl.textContent = move;
    currentMoveBadgeEl.classList.remove('done');
    currentMoveBadgeEl.style.borderLeft = colorMeta ? `4px solid ${colorMeta.hex}` : '';
    currentMoveStepEl.textContent = `Step ${playback.cursor + 1} of ${total}${colorMeta ? ` · ${colorMeta.name} face` : ''}`;
    currentMoveExplainEl.textContent = playback.currentExplanation;
  }

  prevStepBtn.disabled = playback.isAtStart;
  nextStepBtn.disabled = playback.isAtEnd;

  if (playback.isPlaying) {
    playPauseIconEl.innerHTML = PAUSE_SVG;
    playPauseLabelEl.textContent = 'Pause';
  } else if (playback.isAtEnd) {
    playPauseIconEl.innerHTML = PLAY_SVG;
    playPauseLabelEl.textContent = 'Replay';
  } else {
    playPauseIconEl.innerHTML = PLAY_SVG;
    playPauseLabelEl.textContent = 'Play';
  }

  solutionStepsListEl.innerHTML = '';
  playback.moves.forEach((move, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'step-chip';
    chip.textContent = move;
    chip.setAttribute('role', 'listitem');
    chip.title = `Jump to step ${idx + 1}: ${move}`;
    if (idx < playback.cursor) {
      chip.classList.add('done');
    } else if (idx === playback.cursor) {
      chip.classList.add('active');
    }
    chip.addEventListener('click', () => jumpToSolutionStep(idx));
    solutionStepsListEl.appendChild(chip);
  });

  const activeChip = solutionStepsListEl.querySelector('.step-chip.active');
  if (activeChip && typeof activeChip.scrollIntoView === 'function') {
    activeChip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function performManualMove(moveStr) {
  if (isSolving) return;
  if (playback.hasSolution) {
    clearSolution();
  }
  const wasSolved = cubeState.isSolved();
  cubeState.applyMove(moveStr, { recordHistory: true });
  if (!timer.running && (wasSolved || timer.elapsedMs === 0) && !cubeState.isSolved()) {
    timer.start();
  }
  cube3D.enqueueMove(moveStr);
  syncNetIfNotDirty();
  updateHeaderAndActions();
}

function handleUndo() {
  if (isSolving || !cubeState.canUndo()) return;
  if (playback.hasSolution) {
    clearSolution();
  }
  const undone = cubeState.undo();
  if (!undone) return;
  cube3D.enqueueMove(undone.appliedInverse, { durationMs: 170 });
  syncNetIfNotDirty();
  updateHeaderAndActions();
}

function handleScramble() {
  if (isSolving) {
    solverClient.cancelPending();
    isSolving = false;
  }
  clearSolution();
  timer.reset();

  const scrambleMoves = generateScrambleMoves(20);
  cubeState.reset();
  cubeState.applyAlgorithm(scrambleMoves, { recordHistory: false });
  cube3D.syncFromFacelets(SOLVED_FACELETS);
  cube3D.enqueueMoves(scrambleMoves, { durationMs: 65 });
  netDraftDirty = false;
  clearScanReview();
  netEditor.loadFromFacelets(cubeState.asString());
  orientationHintEl.textContent = 'White Top · Green Front';

  scrambleReadoutEl.textContent = `Scramble: ${scrambleMoves.join(' ')}`;
  scrambleReadoutEl.classList.remove('hidden');
  updateHeaderAndActions();
}

function handleReset() {
  if (isSolving) {
    solverClient.cancelPending();
    isSolving = false;
  }
  clearSolution();
  timer.reset();
  cubeState.reset();
  cube3D.syncFromFacelets(SOLVED_FACELETS);
  netDraftDirty = false;
  clearScanReview();
  netEditor.loadFromFacelets(SOLVED_FACELETS);
  orientationHintEl.textContent = 'White Top · Green Front';
  scrambleReadoutEl.classList.add('hidden');
  scrambleReadoutEl.textContent = '';
  updateHeaderAndActions();
}

async function handleSolve() {
  if (isSolving) return;
  stopAutoPlay();
  cube3D.clearQueue();
  cube3D.syncFromFacelets(cubeState.asString());

  if (cubeState.isSolved()) {
    playback.load({
      startFacelets: cubeState.asString(),
      moves: [],
      alreadySolved: true,
      solveMs: 0,
    });
    renderSolutionUI();
    updateHeaderAndActions();
    return;
  }

  isSolving = true;
  updateHeaderAndActions();

  try {
    const startFacelets = cubeState.asString();
    const res = await solverClient.solve(startFacelets);
    playback.load({
      startFacelets,
      moves: res.moves,
      alreadySolved: res.alreadySolved,
      solveMs: res.solveMs,
    });
    renderSolutionUI();
  } catch (err) {
    if (err?.message !== 'Solve cancelled') {
      solutionCardEl.classList.remove('hidden');
      solutionMetaEl.textContent = 'Error';
      currentMoveBadgeEl.textContent = '!';
      currentMoveBadgeEl.classList.remove('done');
      currentMoveStepEl.textContent = 'Solver failed';
      currentMoveExplainEl.textContent = err?.message || 'Unable to solve cube.';
      playbackControlsEl.classList.add('hidden');
      solutionStepsListEl.innerHTML = '';
    }
  } finally {
    isSolving = false;
    updateHeaderAndActions();
  }
}

function scheduleNextPlayStep() {
  if (!playback.isPlaying || playback.isAtEnd) {
    stopAutoPlay();
    renderSolutionUI();
    updateHeaderAndActions();
    return;
  }

  const step = playback.stepNext();
  if (!step) {
    stopAutoPlay();
    renderSolutionUI();
    updateHeaderAndActions();
    return;
  }

  cubeState.applyMove(step.move, { recordHistory: true });
  syncNetIfNotDirty();
  renderSolutionUI();
  updateHeaderAndActions();

  cube3D.enqueueMove(step.move, {
    durationMs: 280,
    onComplete: () => {
      if (!playback.isPlaying) return;
      if (playback.isAtEnd) {
        stopAutoPlay();
        renderSolutionUI();
        updateHeaderAndActions();
        return;
      }
      const gapMs = Math.max(20, Math.round(90 / playback.speed));
      playLoopTimer = setTimeout(scheduleNextPlayStep, gapMs);
    },
  });
}

function handleTogglePlay() {
  if (!playback.hasSolution || playback.alreadySolved) return;
  if (playback.isPlaying) {
    stopAutoPlay();
    renderSolutionUI();
    return;
  }

  if (playback.isAtEnd) {
    const res = playback.jumpTo(0);
    if (res) {
      cubeState.loadFromFacelets(res.facelets);
      cube3D.syncFromFacelets(res.facelets);
      syncNetIfNotDirty();
      updateHeaderAndActions();
    }
  }

  playback.isPlaying = true;
  renderSolutionUI();
  if (!cube3D.isBusy) {
    scheduleNextPlayStep();
  } else {
    cube3D.waitForIdle().then(() => {
      if (playback.isPlaying) scheduleNextPlayStep();
    });
  }
}

function handleStepNext() {
  if (!playback.hasSolution || playback.alreadySolved || playback.isAtEnd) return;
  stopAutoPlay();
  const step = playback.stepNext();
  if (!step) return;
  cubeState.applyMove(step.move, { recordHistory: true });
  cube3D.enqueueMove(step.move, { durationMs: 210 });
  syncNetIfNotDirty();
  renderSolutionUI();
  updateHeaderAndActions();
}

function handleStepPrev() {
  if (!playback.hasSolution || playback.alreadySolved || playback.isAtStart) return;
  stopAutoPlay();
  const step = playback.stepPrev();
  if (!step) return;
  cubeState.applyMove(step.move, { recordHistory: false });
  cubeState.moveCount = Math.max(0, cubeState.moveCount - 1);
  if (cubeState.history.length > 0) {
    cubeState.history.pop();
  }
  cube3D.enqueueMove(step.move, { durationMs: 210 });
  syncNetIfNotDirty();
  renderSolutionUI();
  updateHeaderAndActions();
}

function jumpToSolutionStep(stepIndex) {
  if (!playback.hasSolution || playback.alreadySolved) return;
  stopAutoPlay();
  const res = playback.jumpTo(stepIndex);
  if (!res) return;
  cubeState.loadFromFacelets(res.facelets);
  cubeState.moveCount = res.cursor;
  cube3D.syncFromFacelets(res.facelets);
  syncNetIfNotDirty();
  renderSolutionUI();
  updateHeaderAndActions();
}

function buildMovePad() {
  movePadEl.innerHTML = '';
  for (const face of BASE_FACES) {
    const row = document.createElement('div');
    row.className = 'move-row';
    const color = COLOR_INFO[face];

    for (const suffix of ['', "'", '2']) {
      const move = `${face}${suffix}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'move-btn';
      btn.dataset.move = move;
      btn.setAttribute('aria-label', `Move ${move}`);

      if (suffix === '') {
        const dot = document.createElement('span');
        dot.className = 'face-dot';
        dot.style.backgroundColor = color.hex;
        btn.appendChild(dot);
      }
      btn.appendChild(document.createTextNode(move));
      btn.addEventListener('click', () => performManualMove(move));
      row.appendChild(btn);
    }

    movePadEl.appendChild(row);
  }
}

speedButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const spd = Number(btn.dataset.speed) || 1;
    playback.setSpeed(spd);
    cube3D.setSpeedMultiplier(spd);
    speedButtons.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

tabControlsBtn.addEventListener('click', () => setTab('controls'));
tabPaintBtn.addEventListener('click', () => setTab('paint'));

netFrom3dBtn.addEventListener('click', () => {
  netDraftDirty = false;
  clearScanReview();
  netEditor.loadFromFacelets(cubeState.asString());
});

netClearOuterBtn.addEventListener('click', () => {
  netDraftDirty = true;
  clearScanReview();
  netEditor.clearOuterStickers();
});

netSolvedBtn.addEventListener('click', () => {
  netDraftDirty = false;
  clearScanReview();
  netEditor.resetSolved();
});

openScannerControlsBtn.addEventListener('click', () => {
  scanner.open();
});

openScannerPaintBtn.addEventListener('click', () => {
  scanner.open();
});

// Mark draft dirty whenever user manually clicks inside the net
document.getElementById('cube-net').addEventListener('pointerdown', () => {
  netDraftDirty = true;
});

netApplyBtn.addEventListener('click', () => netEditor.triggerApply());
netApplySolveBtn.addEventListener('click', () => netEditor.triggerApplyAndSolve());

// Palette quick-select 1..6 when Paint Net tab is active (and scanner closed)
window.addEventListener('keydown', (e) => {
  if (activeTab !== 'paint' || scanner.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
  const digit = Number(e.key);
  if (digit >= 1 && digit <= 6) {
    netEditor.setSelectedColor(FACES[digit - 1]);
  }
});

scrambleBtn.addEventListener('click', handleScramble);
undoBtn.addEventListener('click', handleUndo);
resetBtn.addEventListener('click', handleReset);
solveBtn.addEventListener('click', handleSolve);
prevStepBtn.addEventListener('click', handleStepPrev);
playPauseBtn.addEventListener('click', handleTogglePlay);
nextStepBtn.addEventListener('click', handleStepNext);
resetViewBtn.addEventListener('click', () => cube3D.resetView());

const keyboard = new KeyboardMoveController({
  isBlocked: () => activeTab === 'paint' || scanner.isOpen,
  onMove: (move) => performManualMove(move),
  onUndo: () => handleUndo(),
  onTogglePlay: () => handleTogglePlay(),
  onStepNext: () => handleStepNext(),
  onStepPrev: () => handleStepPrev(),
  onModifierChange: (mod) => {
    if (!mod) {
      kbdModEl.classList.add('hidden');
      kbdModEl.textContent = '';
    } else {
      kbdModEl.classList.remove('hidden');
      kbdModEl.textContent = mod === "'" ? "Modifier: ′ (inverse)" : 'Modifier: 2 (double)';
    }
  },
});
keyboard.attach(window);

buildMovePad();
updateHeaderAndActions();
