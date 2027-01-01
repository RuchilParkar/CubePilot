import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COLOR_INFO, FACES, getStickerFaceletIndex, parseMove } from './constants.js';
import { SOLVED_FACELETS } from './cubeState.js';

const CUBIE_SPACING = 1.02;
const CUBIE_SIZE = 0.96;
const STICKER_SIZE = 0.79;
const STICKER_DEPTH = 0.032;
const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.004;

const DEFAULT_CAMERA_POS = new THREE.Vector3(5.45, 4.15, 6.15);
const BASE_FOV = 40;

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function snapMatrixRotation(matrix) {
  const e = matrix.elements;
  const snapped = new THREE.Matrix4();
  snapped.set(
    Math.round(e[0]), Math.round(e[4]), Math.round(e[8]), 0,
    Math.round(e[1]), Math.round(e[5]), Math.round(e[9]), 0,
    Math.round(e[2]), Math.round(e[6]), Math.round(e[10]), 0,
    0, 0, 0, 1
  );
  return snapped;
}

export class RubiksCube3D {
  constructor(container, { onQueueChange } = {}) {
    if (!container) {
      throw new Error('RubiksCube3D requires a DOM container element');
    }
    this.container = container;
    this.onQueueChange = onQueueChange || null;

    this.scene = new THREE.Scene();
    const width = Math.max(container.clientWidth || 320, 1);
    const height = Math.max(container.clientHeight || 320, 1);

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, width / height, 0.1, 100);
    this.camera.position.copy(DEFAULT_CAMERA_POS);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 5.2;
    this.controls.maxDistance = 14;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.75;

    this._setupLights();

    this.cubeGroup = new THREE.Group();
    this.scene.add(this.cubeGroup);

    this.pivotGroup = new THREE.Group();
    this.cubeGroup.add(this.pivotGroup);

    this.cubies = [];
    this.stickers = [];
    this.colorMaterials = {};
    this._buildMaterialsAndGeometries();
    this._buildInternalCore();
    this._buildCube(SOLVED_FACELETS);

    this.speedMultiplier = 1;
    this.queue = [];
    this.activeAnim = null;
    this._idleResolvers = [];

    this._updateCameraProjection(width, height);
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.container);

    this._onWindowResize = () => {
      requestAnimationFrame(() => this.resize());
    };
    this._orientationTimer = null;
    this._onOrientationChange = () => {
      requestAnimationFrame(() => this.resize());
      if (this._orientationTimer) clearTimeout(this._orientationTimer);
      this._orientationTimer = setTimeout(() => this.resize(), 150);
    };
    window.addEventListener('resize', this._onWindowResize);
    window.addEventListener('orientationchange', this._onOrientationChange);

    this._disposed = false;
    this._rafId = null;
    this._lastFrameTime = performance.now();
    this._animate = this._animate.bind(this);
    this._rafId = requestAnimationFrame(this._animate);
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight('#ffffff', '#27272a', 1.25);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fffdf8', 1.7);
    key.position.set(6, 9, 7);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight('#dbeafe', 0.85);
    fill.position.set(-7, 3, 5);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight('#f8fafc', 0.75);
    rim.position.set(0, -6, -7);
    this.scene.add(rim);
  }

  _buildMaterialsAndGeometries() {
    this.cubieGeometry = new RoundedBoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE, 4, 0.085);
    this.stickerGeometry = new RoundedBoxGeometry(STICKER_SIZE, STICKER_SIZE, STICKER_DEPTH, 2, 0.015);
    this.coreGeometry = new THREE.SphereGeometry(1.38, 24, 24);
    this.bodyMaterial = new THREE.MeshStandardMaterial({
      color: '#17171a',
      roughness: 0.45,
      metalness: 0.06,
    });
    this.coreMaterial = new THREE.MeshStandardMaterial({
      color: '#101012',
      roughness: 0.7,
      metalness: 0.05,
    });

    for (const face of FACES) {
      this.colorMaterials[face] = new THREE.MeshStandardMaterial({
        color: COLOR_INFO[face].hex,
        roughness: 0.24,
        metalness: 0.02,
      });
    }
  }

  _buildInternalCore() {
    this.coreMesh = new THREE.Mesh(this.coreGeometry, this.coreMaterial);
    this.cubeGroup.add(this.coreMesh);
  }

  _buildCube(facelets) {
    for (const cubie of this.cubies) {
      this.cubeGroup.remove(cubie);
    }
    this.cubies = [];
    this.stickers = [];

    const stickerSpecs = [
      { check: (x, y, z) => y === 1, axis: 'y', dir: 1, pos: [0, STICKER_OFFSET, 0], rot: [-Math.PI / 2, 0, 0] },
      { check: (x, y, z) => y === -1, axis: 'y', dir: -1, pos: [0, -STICKER_OFFSET, 0], rot: [Math.PI / 2, 0, 0] },
      { check: (x, y, z) => x === 1, axis: 'x', dir: 1, pos: [STICKER_OFFSET, 0, 0], rot: [0, Math.PI / 2, 0] },
      { check: (x, y, z) => x === -1, axis: 'x', dir: -1, pos: [-STICKER_OFFSET, 0, 0], rot: [0, -Math.PI / 2, 0] },
      { check: (x, y, z) => z === 1, axis: 'z', dir: 1, pos: [0, 0, STICKER_OFFSET], rot: [0, 0, 0] },
      { check: (x, y, z) => z === -1, axis: 'z', dir: -1, pos: [0, 0, -STICKER_OFFSET], rot: [0, Math.PI, 0] },
    ];

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          const cubie = new THREE.Mesh(this.cubieGeometry, this.bodyMaterial);
          cubie.position.set(x * CUBIE_SPACING, y * CUBIE_SPACING, z * CUBIE_SPACING);
          cubie.userData.homeGrid = { x, y, z };

          for (const spec of stickerSpecs) {
            if (!spec.check(x, y, z)) continue;
            const faceletIndex = getStickerFaceletIndex(x, y, z, spec.axis, spec.dir);
            const colorCode = facelets[faceletIndex] || 'U';
            const sticker = new THREE.Mesh(
              this.stickerGeometry,
              this.colorMaterials[colorCode] || this.colorMaterials.U
            );
            sticker.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
            sticker.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
            sticker.userData.homeFaceletIndex = faceletIndex;
            cubie.add(sticker);
            this.stickers.push(sticker);
          }

          this.cubeGroup.add(cubie);
          this.cubies.push(cubie);
        }
      }
    }
  }

  _updateCameraProjection(width, height) {
    const aspect = width / height;
    this.camera.aspect = aspect;
    // Widen vertical FOV on narrow portrait viewports so cube never clips horizontally or vertically
    this.camera.fov = aspect < 1 ? Math.min(62, BASE_FOV / Math.max(aspect, 0.58)) : BASE_FOV;
    this.camera.updateProjectionMatrix();
  }

  resize() {
    if (this._disposed) return;
    const width = Math.max(this.container.clientWidth || 1, 1);
    const height = Math.max(this.container.clientHeight || 1, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this._updateCameraProjection(width, height);
    this.renderer.setSize(width, height, false);
  }

  resetView() {
    this.camera.position.copy(DEFAULT_CAMERA_POS);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  setSpeedMultiplier(multiplier) {
    this.speedMultiplier = Math.max(0.25, Math.min(4, Number(multiplier) || 1));
  }

  get isBusy() {
    return Boolean(this.activeAnim) || this.queue.length > 0;
  }

  waitForIdle() {
    if (!this.isBusy) return Promise.resolve();
    return new Promise((resolve) => {
      this._idleResolvers.push(resolve);
    });
  }

  _notifyIdleIfDone() {
    if (!this.isBusy) {
      while (this._idleResolvers.length > 0) {
        const resolve = this._idleResolvers.shift();
        resolve();
      }
    }
    if (this.onQueueChange) {
      this.onQueueChange({ busy: this.isBusy, queued: this.queue.length });
    }
  }

  enqueueMove(moveStr, { durationMs, immediate = false, onStart, onComplete } = {}) {
    const parsed = parseMove(moveStr);
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const baseMs = durationMs ?? (parsed.turns === 2 ? 290 : 210);
    const item = {
      type: 'move',
      parsed,
      durationMs: Math.max(40, baseMs / this.speedMultiplier),
      immediate: immediate || prefersReduced,
      onStart,
      onComplete,
    };

    if (immediate && !this.activeAnim && this.queue.length === 0) {
      this._applyMoveImmediate(parsed);
      if (onStart) onStart();
      if (onComplete) onComplete();
      this._notifyIdleIfDone();
      return;
    }

    this.queue.push(item);
    this._notifyIdleIfDone();
    if (!this.activeAnim) {
      this._startNextFromQueue();
    }
  }

  enqueueMoves(moves, options = {}) {
    for (const move of moves) {
      this.enqueueMove(move, options);
    }
  }

  clearQueue() {
    this.queue = [];
    this._finishActiveAnimationImmediately();
    this._notifyIdleIfDone();
  }

  syncFromFacelets(facelets) {
    if (typeof facelets !== 'string' || facelets.length !== 54) {
      throw new Error('Facelets must be a 54-character string');
    }
    this.queue = [];
    this._abortActivePivot();

    for (const cubie of this.cubies) {
      const { x, y, z } = cubie.userData.homeGrid;
      cubie.position.set(x * CUBIE_SPACING, y * CUBIE_SPACING, z * CUBIE_SPACING);
      cubie.quaternion.identity();
      cubie.updateMatrix();
    }

    for (const sticker of this.stickers) {
      const code = facelets[sticker.userData.homeFaceletIndex];
      sticker.material = this.colorMaterials[code] || this.colorMaterials.U;
    }
    this._notifyIdleIfDone();
  }

  _abortActivePivot() {
    if (!this.activeAnim) return;
    const { cubies } = this.activeAnim;
    this.pivotGroup.rotation.set(0, 0, 0);
    this.pivotGroup.updateMatrixWorld(true);
    for (const cubie of cubies) {
      this.cubeGroup.attach(cubie);
    }
    this.activeAnim = null;
  }

  _applyMoveImmediate(parsed) {
    const layerCubies = this._selectLayerCubies(parsed.axis, parsed.layer);
    this.pivotGroup.rotation.set(0, 0, 0);
    this.pivotGroup.updateMatrixWorld(true);
    for (const cubie of layerCubies) {
      this.pivotGroup.attach(cubie);
    }
    this.pivotGroup.rotation[parsed.axis] = parsed.angle;
    this.pivotGroup.updateMatrixWorld(true);
    for (const cubie of layerCubies) {
      this.cubeGroup.attach(cubie);
      this._snapCubieTransform(cubie);
    }
    this.pivotGroup.rotation.set(0, 0, 0);
  }

  _selectLayerCubies(axis, layer) {
    return this.cubies.filter((cubie) => Math.round(cubie.position[axis] / CUBIE_SPACING) === layer);
  }

  _snapCubieTransform(cubie) {
    const gx = Math.round(cubie.position.x / CUBIE_SPACING);
    const gy = Math.round(cubie.position.y / CUBIE_SPACING);
    const gz = Math.round(cubie.position.z / CUBIE_SPACING);
    cubie.position.set(gx * CUBIE_SPACING, gy * CUBIE_SPACING, gz * CUBIE_SPACING);

    cubie.updateMatrix();
    const snappedMat = snapMatrixRotation(cubie.matrix);
    cubie.quaternion.setFromRotationMatrix(snappedMat);
    cubie.updateMatrix();
  }

  _startNextFromQueue() {
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next.immediate) {
        if (next.onStart) next.onStart();
        this._applyMoveImmediate(next.parsed);
        if (next.onComplete) next.onComplete();
        continue;
      }

      const cubies = this._selectLayerCubies(next.parsed.axis, next.parsed.layer);
      this.pivotGroup.rotation.set(0, 0, 0);
      this.pivotGroup.updateMatrixWorld(true);
      for (const cubie of cubies) {
        this.pivotGroup.attach(cubie);
      }

      this.activeAnim = {
        parsed: next.parsed,
        cubies,
        elapsedMs: 0,
        durationMs: next.durationMs,
        onComplete: next.onComplete,
      };
      if (next.onStart) next.onStart();
      return;
    }

    this._notifyIdleIfDone();
  }

  _finishActiveAnimationImmediately() {
    if (!this.activeAnim) return;
    const { parsed, cubies, onComplete } = this.activeAnim;
    this.pivotGroup.rotation[parsed.axis] = parsed.angle;
    this.pivotGroup.updateMatrixWorld(true);
    for (const cubie of cubies) {
      this.cubeGroup.attach(cubie);
      this._snapCubieTransform(cubie);
    }
    this.pivotGroup.rotation.set(0, 0, 0);
    this.activeAnim = null;
    if (onComplete) onComplete();
  }

  _animate(now) {
    if (this._disposed) return;
    const dt = Math.min(50, Math.max(0, now - this._lastFrameTime));
    this._lastFrameTime = now;

    if (this.activeAnim) {
      this.activeAnim.elapsedMs += dt;
      const progress = Math.min(1, this.activeAnim.elapsedMs / this.activeAnim.durationMs);
      const eased = easeOutCubic(progress);
      this.pivotGroup.rotation[this.activeAnim.parsed.axis] = this.activeAnim.parsed.angle * eased;

      if (progress >= 1) {
        this._finishActiveAnimationImmediately();
        this._startNextFromQueue();
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._rafId = requestAnimationFrame(this._animate);
  }

  dispose() {
    this._disposed = true;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
    }
    if (this._orientationTimer) {
      clearTimeout(this._orientationTimer);
    }
    window.removeEventListener('resize', this._onWindowResize);
    window.removeEventListener('orientationchange', this._onOrientationChange);
    this._resizeObserver.disconnect();
    this.controls.dispose();
    this.cubieGeometry.dispose();
    this.stickerGeometry.dispose();
    this.coreGeometry.dispose();
    this.bodyMaterial.dispose();
    this.coreMaterial.dispose();
    for (const mat of Object.values(this.colorMaterials)) {
      mat.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
