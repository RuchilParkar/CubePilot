import { describe, it, expect, afterEach } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  DEFAULT_LANGUAGE,
  LOCALES,
  STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  getColorName,
  getLanguage,
  setLanguage,
  t,
} from '../src/i18n/index.js';
import { ALL_MOVES, explainMove } from '../src/cube/constants.js';
import { validateCubeInput } from '../src/cube/validator.js';
import { SolutionPlaybackController } from '../src/cube/solutionController.js';
import { SOLVED_FACELETS } from '../src/cube/cubeState.js';
import { CubeNetEditor } from '../src/ui/cubeNetEditor.js';

function flattenKeys(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v, path));
    } else {
      out[path] = v;
    }
  }
  return out;
}

function extractPlaceholders(str) {
  return Array.from(String(str).matchAll(/\{(\w+)\}/g))
    .map((m) => m[1])
    .sort();
}

describe('i18n: English, Hindi, and Marathi localization', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origLocalStorage = globalThis.localStorage;

  afterEach(() => {
    setLanguage(DEFAULT_LANGUAGE);
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.localStorage = origLocalStorage;
  });

  it('keeps identical key sets, non-empty strings, and matching placeholders across en, hi, and mr', () => {
    const enFlat = flattenKeys(LOCALES.en);
    const enKeys = Object.keys(enFlat).sort();

    for (const lang of SUPPORTED_LANGUAGES) {
      const flat = flattenKeys(LOCALES[lang]);
      expect(Object.keys(flat).sort()).toEqual(enKeys);
      for (const key of enKeys) {
        expect(typeof flat[key], `${lang}.${key} should be string`).toBe('string');
        expect(flat[key].trim().length, `${lang}.${key} should be non-empty`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(flat[key]),
          `${lang}.${key} placeholders mismatch`
        ).toEqual(extractPlaceholders(enFlat[key]));
      }
    }
  });

  it('preserves Latin cube move notation in explanations for all languages', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      setLanguage(lang);
      for (const move of ALL_MOVES) {
        const explanation = explainMove(move);
        expect(explanation, `${lang} moveExplain for ${move}`).toContain(`(${move})`);
      }
    }
  });

  it('persists selected language in localStorage, updates html lang + title, and switches live without resetting net state', () => {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>CubePilot</title></head><body><div id="p"></div><div id="n"></div><div id="s"></div></body></html>', {
      url: 'http://localhost/',
    });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.localStorage = dom.window.localStorage;

    const editor = new CubeNetEditor({
      paletteEl: dom.window.document.getElementById('p'),
      netEl: dom.window.document.getElementById('n'),
      statusEl: dom.window.document.getElementById('s'),
    });

    // Customize a sticker so we verify state survival across instant language switches
    editor.stickers[0] = null;
    editor.render();

    setLanguage('hi');
    expect(getLanguage()).toBe('hi');
    expect(dom.window.localStorage.getItem(STORAGE_KEY)).toBe('hi');
    expect(dom.window.document.documentElement.lang).toBe('hi');
    expect(dom.window.document.title).toBe(LOCALES.hi.pageTitle);

    editor.refreshLocale();
    expect(editor.stickers[0]).toBe(null);
    expect(dom.window.document.getElementById('s').textContent).toBe(
      t('netEditor.paintRemainingSingular', { count: 1 })
    );
    expect(getColorName('U')).toBe(LOCALES.hi.colors.U);

    setLanguage('mr');
    expect(getLanguage()).toBe('mr');
    expect(dom.window.localStorage.getItem(STORAGE_KEY)).toBe('mr');
    expect(dom.window.document.documentElement.lang).toBe('mr');
    editor.refreshLocale();
    expect(editor.stickers[0]).toBe(null);
    expect(dom.window.document.getElementById('s').textContent).toBe(
      t('netEditor.paintRemainingSingular', { count: 1 })
    );
    expect(getColorName('U')).toBe(LOCALES.mr.colors.U);

    // Unsupported language falls back safely to default English
    setLanguage('xx');
    expect(getLanguage()).toBe('en');
    expect(dom.window.document.documentElement.lang).toBe('en');
  });

  it('localizes validation errors and solution playback explanations', () => {
    const broken = SOLVED_FACELETS.split('');
    broken[0] = null;

    setLanguage('hi');
    const errHi = validateCubeInput(broken);
    expect(errHi.valid).toBe(false);
    expect(errHi.error).toBe(t('validator.unpaintedSingular', { count: 1 }));

    const playback = new SolutionPlaybackController();
    playback.load({ startFacelets: SOLVED_FACELETS, moves: ["R'"], alreadySolved: false, solveMs: 4 });
    expect(playback.currentExplanation).toContain("(R')");
    expect(playback.currentExplanation).toBe(LOCALES.hi.moveExplain["R'"]);

    setLanguage('mr');
    const errMr = validateCubeInput(broken);
    expect(errMr.error).toBe(t('validator.unpaintedSingular', { count: 1 }));
    expect(playback.currentExplanation).toBe(LOCALES.mr.moveExplain["R'"]);
  });
});
