# CubePilot

A browser-based 3x3 Rubik's Cube explorer, camera scanner, and Kociemba two-phase solver built with Vite, vanilla JavaScript, Three.js, and `cubejs`.

## Features

- **Interactive 3D Cube**
  - Orbit with mouse drag or touch; pinch or scroll to zoom; reset camera orientation with **Reset view**.
  - Smooth animated layer turns synced directly with `cubejs` state.
- **Move & Keyboard Controls**
  - On-screen move pad for `U`, `D`, `L`, `R`, `F`, `B`, inverse (`'`), and double (`2`) turns.
  - Keyboard shortcuts:
    - `U`, `D`, `L`, `R`, `F`, `B` — clockwise face turn
    - `Shift + key` or `'` then `key` — counter-clockwise (`'`) turn
    - `2` then `key` — double (`2`) turn
    - `Ctrl+Z` / `Cmd+Z` — undo last move
    - `Space` — play / pause solution playback
    - `←` / `→` — previous / next solution step
- **Scramble, Reset, Undo & Metrics**
  - 20-move WCA-style scramble generator, step-by-step **Undo**, and **Reset**.
  - Live **Moves** counter and stopwatch **Time** (`MM:SS.d`) that starts on your first turn and stops automatically when solved.
- **Background Web Worker Solver & Playback**
  - Runs `cubejs` Kociemba two-phase solving inside a dedicated ES-module Web Worker (`src/worker/solver.worker.js`) so the 3D scene stays responsive.
  - Handles already-solved cubes cleanly and short-circuits single-move states.
  - Step-by-step **Play**, **Pause**, **Prev**, **Next**, clickable move chips, speed controls (`0.5×`, `1×`, `2×`, `3×`), highlighted active move badge, and plain-word move explanations.
- **Manual Color Input & State Validation**
  - Interactive 4×3 flat cube net (`U`, `L`, `F`, `R`, `B`, `D`) supporting tap/click and drag-to-paint, live per-color sticker counts (`X/9`), and keyboard palette selection (`1`–`6`).
  - Validates every painted cube before applying or solving: completeness (`54` stickers), `9` of each color, valid center layout and chirality, real corner and edge pieces, corner twist parity, edge flip parity, and permutation parity.
- **Scan with Camera (100% In-Browser)**
  - Uses `getUserMedia` (preferring the rear camera) with a square 3×3 target grid overlay and orientation diagrams for all 6 faces (`U → R → F → D → L → B`).
  - Samples the median RGB of each cell center, converts to CIE L\*a\*b\*, classifies the 48 outer stickers against the 6 captured center references with exact 9-per-color balancing, and highlights low-confidence stickers (such as close Red/Orange or White/Yellow matches) for review or single-face retake.
  - Keeps manual painting available if camera access is denied or unavailable, and stops all camera tracks when closed.

## Tech Stack

- [Vite](https://vite.dev/) — dev server and production bundler
- [Three.js](https://threejs.org/) — 3D speedcube rendering (`RoundedBoxGeometry`, `OrbitControls`)
- [cubejs](https://www.npmjs.com/package/cubejs) — cube state representation and Kociemba two-phase solver
- [Vitest](https://vitest.dev/) & [jsdom](https://github.com/jsdom/jsdom) — unit and integration testing

## Project Structure

```text
├── index.html
├── public/
│   └── logo.png
├── src/
│   ├── camera/
│   │   ├── cameraScanner.js      # getUserMedia scanner modal & lifecycle
│   │   ├── colorClassifier.js    # Median sampling, sRGB -> Lab, 9-per-color assignment
│   │   └── scanSteps.js          # Guided 6-face sequence & SVG diagrams
│   ├── cube/
│   │   ├── RubiksCube3D.js       # Three.js scene, layer pivot animation & sync
│   │   ├── constants.js          # Facelets, colors, move specs & explanations
│   │   ├── cubeState.js          # CubeState wrapper, history & scramble generator
│   │   ├── geometryMath.js       # Pure 3D sticker rotation math
│   │   ├── solutionController.js # Solution playback state machine
│   │   ├── solverClient.js       # Promise wrapper for solver Web Worker
│   │   ├── timer.js              # Stopwatch timer
│   │   └── validator.js          # Full Rubik's Cube solvability validator
│   ├── styles/
│   │   └── main.css              # Responsive desktop & mobile styling
│   ├── ui/
│   │   ├── cubeNetEditor.js      # Flat 2D paint net & low-confidence review UI
│   │   └── keyboardControls.js   # Keyboard move & modifier controller
│   ├── worker/
│   │   └── solver.worker.js      # Background Kociemba solver worker
│   └── main.js                   # App wiring
└── tests/
    ├── stage1.test.js            # Cube state, 3D move parity & keyboard tests
    ├── stage2.test.js            # 100 random scrambles solve test, playback & timer
    ├── stage3.test.js            # Impossible cube validation & net editor tests
    └── cameraScan.test.js        # Lab color classification, orientation & camera tests
```

## Getting Started

```bash
npm install
npm run dev
```

### Scripts

- `npm run dev` — Start the Vite development server
- `npm run build` — Build production bundle into `dist/`
- `npm run preview` — Preview the production build locally
- `npm test` — Run the Vitest suite (27 tests across 4 test files, including solving 100 random scrambles)
