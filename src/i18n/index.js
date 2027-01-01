import en from './en.js';
import hi from './hi.js';
import mr from './mr.js';

export const SUPPORTED_LANGUAGES = ['en', 'hi', 'mr'];
export const DEFAULT_LANGUAGE = 'en';
export const STORAGE_KEY = 'cubepilot_lang';

export const LOCALES = {
  en,
  hi,
  mr,
};

let currentLang = loadStoredLanguage();
const listeners = new Set();

function loadStoredLanguage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && SUPPORTED_LANGUAGES.includes(saved)) {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors (private mode / restricted environments)
  }
  return DEFAULT_LANGUAGE;
}

function saveStoredLanguage(lang) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, lang);
    }
  } catch {
    // Ignore storage errors
  }
}

function lookupKey(obj, path) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

export function getLanguage() {
  return currentLang;
}

export function setLanguage(lang) {
  const next = SUPPORTED_LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE;
  currentLang = next;
  saveStoredLanguage(next);

  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
    document.title = t('pageTitle');
  }

  for (const cb of listeners) {
    cb(next);
  }
  return next;
}

export function initLanguage() {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLang;
    document.title = t('pageTitle');
  }
  return currentLang;
}

export function onLanguageChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function t(key, vars = null) {
  let template = lookupKey(LOCALES[currentLang], key);
  if (template === undefined) {
    template = lookupKey(LOCALES[DEFAULT_LANGUAGE], key);
  }
  if (typeof template !== 'string') {
    return key;
  }
  if (!vars) return template;

  return template.replace(/\{(\w+)\}/g, (_, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : `{${name}}`
  );
}

export function getColorName(code) {
  const translated = t(`colors.${code}`);
  return translated === `colors.${code}` ? code : translated;
}

export function getFaceName(code) {
  const translated = t(`faces.${code}`);
  return translated === `faces.${code}` ? code : translated;
}
