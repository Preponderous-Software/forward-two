// Player settings that belong to the device, not the save: volume, reduced
// motion (no camera shake, kicks or slow-motion) and inverted drag-to-look.
// Kept under their own localStorage key, so f2.save.v1 never changes for
// them; a missing, blocked or damaged entry just means the defaults.

export const SETTINGS_KEY = "f2.settings.v1";

export function defaultSettings(prefersReducedMotion = false) {
  return { volume: 0.8, reduceMotion: !!prefersReducedMotion, invertY: false };
}

// Any stored value → a whole, valid settings object (unknown fields kept).
export function normalizeSettings(raw, prefersReducedMotion = false) {
  const d = defaultSettings(prefersReducedMotion);
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  const v = Number(o.volume);
  o.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d.volume;
  o.reduceMotion = typeof o.reduceMotion === "boolean" ? o.reduceMotion : d.reduceMotion;
  o.invertY = typeof o.invertY === "boolean" ? o.invertY : d.invertY;
  return o;
}

const prefersRM = () => { try { return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

export function loadSettings(storage = globalThis.localStorage) {
  let raw = null;
  try { const t = storage?.getItem(SETTINGS_KEY); raw = t ? JSON.parse(t) : null; } catch { raw = null; }
  return normalizeSettings(raw, prefersRM());
}

export function saveSettings(s, storage = globalThis.localStorage) {
  try { storage?.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(s))); return true; } catch { return false; }
}
