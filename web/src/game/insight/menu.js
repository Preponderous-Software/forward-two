// The "Share anonymous play stats" switch in Menu > Settings (ui/panels.js
// calls these two). The switch is the only thing that writes the setting.
import { insight } from "./insight.js";
import { LEARN_MORE } from "./consent.js";

const LOCKED = {
  dnt: "off: your browser asks sites not to track",
  gpc: "off: your browser sends Global Privacy Control",
  offline: "off: playing offline",
  local: "off: local build",
  automated: "off: automated browser",
};

export function statsRow() {
  const s = insight.status();
  const label = s.locked ? (LOCKED[s.locked] || "off") : s.on ? "on" : "off";
  return `<div class="row" style="margin-top:8px"><button class="btn ghost" id="m-stats" role="switch" aria-checked="${s.on}"${s.locked ? " disabled" : ""}>Share anonymous play stats: ${label}</button><a class="small" href="${LEARN_MORE}" target="_blank" rel="noopener" style="color:inherit">What's shared</a></div>`;
}

export function wireStats(root, rerender) {
  const b = root.querySelector("#m-stats");
  if (b) b.onclick = () => { insight.setShare(!insight.status().on); rerender(); };
}
