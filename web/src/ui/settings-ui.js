// The menu's feel settings: volume, reduced motion, inverted look. They live
// in game/settings.js (their own localStorage key, never the save); the
// Juice system (game/juice.js) owns and applies them.

export function settingsHtml(g) {
  const s = g.juice?.settings;
  if (!s) return "";
  const pct = Math.round(s.volume * 100);
  return `<div class="row juice-settings">
      <label class="vol" title="Volume"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/></svg>
        <input type="range" id="m-vol" min="0" max="100" step="5" value="${pct}" aria-label="Volume"><span id="m-vol-v">${pct}%</span></label>
      <button class="btn ghost" id="m-motion" aria-pressed="${s.reduceMotion}">Motion: ${s.reduceMotion ? "reduced" : "full"}</button>
      <button class="btn ghost" id="m-invert" aria-pressed="${s.invertY}">Look: ${s.invertY ? "inverted" : "normal"}</button>
    </div>`;
}

export function bindSettings(root, g, rerender) {
  const j = g.juice;
  if (!j) return;
  const $ = (q) => root.querySelector(q);
  const vol = $("#m-vol");
  if (vol) {
    vol.oninput = () => { j.set("volume", vol.value / 100); $("#m-vol-v").textContent = `${vol.value}%`; };
    vol.onchange = () => g.audio?.play?.("click");
  }
  const motion = $("#m-motion"), invert = $("#m-invert");
  if (motion) motion.onclick = () => { j.set("reduceMotion", !j.settings.reduceMotion); g.audio?.play?.("click"); rerender?.(); };
  if (invert) invert.onclick = () => { j.set("invertY", !j.settings.invertY); g.audio?.play?.("click"); rerender?.(); };
}
