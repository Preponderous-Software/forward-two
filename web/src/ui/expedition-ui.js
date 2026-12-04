// The expedition's screens: the briefing at Tarn Hut (route, rules, pack),
// your own fire on a bank (cook, eat, rest), the logbook at the sea, the
// journal section, and the HUD's day/food chip and NEXT line. game/expedition.js
// owns the rules; this file only reads and calls it.
//
// Every card works by touch, mouse, keyboard (Tab/Enter, Esc) and gamepad
// (D-pad or stick moves between buttons, A presses, B closes).
import { RATIONS, PACK_MAX, MIN_RANK, totals, fmtDist, condition } from "../game/expedition-rules.js";
import { RECIPES, PERKS, canCook } from "../game/fishing.js";
import { dishSvg } from "./fishart.js";
import { ART } from "./badges.js";
import { medalArt } from "./medal.js";
import { RANKS } from "../game/progress.js";
import { EXP_ART, icon, packSlot, dayTile, routeStrip } from "./expedition-art.js";

Object.assign(ART, EXP_ART);   // the expedition feats' badge art

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const bar = (v, cls) => `<span class="exp-bar ${cls} ${v <= 0 ? "out" : v < 0.25 ? "low" : ""}"><i style="width:${Math.round(v * 100)}%"></i></span>`;

// A card over the game, like the camp's: pauses while open.
class Card {
  constructor(ui, cls) {
    this.ui = ui; this.game = ui.game;
    this.el = document.createElement("div");
    this.el.className = `panel exp-panel ${cls}`;
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.close(); });
    this.game.uiRoot.appendChild(this.el);
    this.pad = {};
  }
  isOpen() { return this.el.classList.contains("open"); }
  open() { this.render(); this.el.classList.add("open"); this.game.paused = true; (this.el.querySelector("[autofocus]") || this.el.querySelector(".btn"))?.focus(); }
  close() { this.el.classList.remove("open"); this.game.paused = false; this.game.canvas?.focus?.(); this.onClose?.(); }
  refresh() { const f = document.activeElement?.dataset?.exp; this.render(); if (f) this.el.querySelector(`[data-exp="${f}"]`)?.focus(); }
  // Gamepad: the D-pad (or left stick) moves focus, A presses, B closes. hud.update() calls this.
  update() {
    if (!this.isOpen() || typeof navigator === "undefined" || !navigator.getGamepads) return;
    const p = [...navigator.getGamepads()].find((x) => x && x.connected);
    if (!p) return;
    const on = (i) => !!p.buttons[i]?.pressed, ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const now = { a: on(0), b: on(1), next: on(15) || on(13) || ax > 0.6 || ay > 0.6, prev: on(14) || on(12) || ax < -0.6 || ay < -0.6 };
    const edge = (k) => now[k] && !this.pad[k];
    const btns = [...this.el.querySelectorAll("button:not([disabled])")];
    const i = btns.indexOf(document.activeElement);
    if (edge("next")) btns[(i + 1) % btns.length]?.focus();
    if (edge("prev")) btns[(i - 1 + btns.length) % btns.length]?.focus();
    if (edge("a")) (btns[i] || btns[0])?.click();
    if (edge("b")) this.close();
    this.pad = now;
  }
}

// The notice at Tarn Hut: the route, the rules and the pack.
class Briefing extends Card {
  constructor(ui) { super(ui, "exp-brief"); this.draft = []; }
  onClose() { const X = this.ui.exp; while (this.draft.length) X.packRemove(this.draft, 0); }   // unpacked: oatcakes refunded, fish back in the creel
  render() {
    const X = this.ui.exp, g = this.game, A = g.ashore, run = X.run;
    const strip = X.river ? routeStrip(X.river, X.stops) : "";
    const rule = (k, b, t) => `<div class="exp-rule">${icon(k, 30)}<div><b>${b}</b><span class="small">${t}</span></div></div>`;
    const rules = `<div class="exp-rules">
      ${rule("tent", "Camp every night", "At a camp's fire, or land on any bank and light your own.")}
      ${rule("bowl", "Eat", "Food runs down through the day. Hungry paddlers pull weaker.")}
      ${rule("paddle", "Rest", "Paddling tires you. A weary boat wobbles. A night's camp puts it right.")}
      ${rule("truck", "No shuttle", "The truck ends the expedition: every metre is paddled.")}
      ${rule("medal", "Reach the sea", "At Saltmouth: a logbook, a medal for days, swims and style, and pay.")}
    </div>`;
    let body;
    if (run) body = `<p>You're on the river: day ${run.stages.length + 1}. The journal has your pack and the way ahead.</p><div class="row"><button class="btn" data-exp="close" autofocus>Back to it</button></div>`;
    else if (!X.canStart()) body = `<p>The notice asks for paddlers with some river behind them. Come back as a <b>${esc(RANKS[MIN_RANK].name)}</b>: run rapids, deliver loads and find places to earn standing.</p><div class="row"><button class="btn" data-exp="close" autofocus>Not yet</button></div>`;
    else {
      const slots = Array.from({ length: PACK_MAX }, (_, i) => this.draft[i] ? `<button class="exp-slotbtn" data-exp="unpack:${i}" aria-label="Unpack ${esc(RATIONS[this.draft[i].k].name)}">${packSlot(this.draft[i])}</button>` : packSlot(null)).join("");
      const fish = A ? A.creel.filter((f) => f.id !== "boot").length : 0, forage = A ? Object.values(A.pantry).reduce((a, n) => a + n, 0) : 0, full = this.draft.length >= PACK_MAX;
      const add = (k, label, n, ok) => `<button class="btn ghost exp-add" data-exp="pack:${k}" ${ok && !full ? "" : "disabled"}>${icon(k, 22)}<span>${label}<i>${n}</i></span></button>`;
      body = `<h3>Pack <span class="small">${this.draft.length}/${PACK_MAX} · a ration tops up your food</span></h3>
        <div class="exp-pack">${slots}</div>
        <div class="exp-adds">
          ${add("oatcakes", "Oatcakes", `${RATIONS.oatcakes.price} pay · you have ${g.journal?.pay || 0}`, (g.journal?.pay || 0) >= RATIONS.oatcakes.price)}
          ${add("fish", "Smoke a fish", `${fish} in your creel`, fish > 0)}
          ${add("forage", "Pack forage", `${forage} picked`, forage > 0)}
        </div>
        <p class="small">Tap a packed item to take it out. Meals cooked at any fire fill you up on the way.</p>
        <div class="row"><button class="btn" data-exp="set-off" autofocus>Set off</button><button class="btn ghost" data-exp="close">Not now</button></div>`;
    }
    this.el.innerHTML = `<div class="card exp-card"><button class="btn ghost close" data-exp="close">Close</button>
      <div class="kicker">The notice at Tarn Hut</div><h2>Source to sea</h2>
      <p class="small">Paddle the whole Long Water, from the spring to the sea, over as many days as it takes.</p>
      <div class="exp-stripwrap">${strip}</div>${rules}${body}</div>`;
  }
}

// Your own fire on a bank: cook what you carry, eat from the pack, rest.
class WildFire extends Card {
  constructor(ui) { super(ui, "exp-fire"); }
  render() {
    const X = this.ui.exp, g = this.game, A = g.ashore, run = X.run;
    const fish = A?.fishCount?.() ?? 0;
    const recipes = A ? RECIPES.map((r) => { const ok = canCook(r, A.pantry, fish); return `<button class="tile ${ok ? "" : "locked"}" data-exp="cook:${r.id}" ${ok ? "" : "disabled"}>${dishSvg(r.id, 56)}<b>${esc(r.name)}</b><span class="small">${r.perks.map((p) => PERKS[p].name).join(" · ")}</span></button>`; }).join("") : "";
    const pack = run ? run.pack.map((p, i) => `<button class="exp-slotbtn" data-exp="eat:${i}" aria-label="Eat ${esc(RATIONS[p.k].name)}">${packSlot(p)}</button>`).join("") || `<span class="small">The pack is empty.</span>` : "";
    this.el.innerHTML = `<div class="card exp-card"><button class="btn ghost close" data-exp="close">Done</button>
      <div class="kicker">${icon("fire", 18)} A fire on the bank</div><h2>Your fire</h2>
      ${run ? `<div class="exp-meters">${icon("bowl", 22, "Food")}${bar(run.food, "food")}${icon("paddle", 22, "Stamina")}${bar(run.stamina, "stam")}</div>` : ""}
      ${run ? `<h3>Eat from the pack</h3><div class="exp-pack">${pack}</div>` : ""}
      <h3>Cook</h3><div class="tiles exp-recipes">${recipes}</div>
      <div class="row" style="margin-top:12px"><button class="btn" data-exp="rest" autofocus>Rest until ${g.restUntil?.() ?? (g.night > 0.5 ? "morning" : "evening")}</button><button class="btn ghost" data-exp="douse">Put it out</button></div></div>`;
  }
}

// The logbook at the sea: the medal, the route by day, a tile per day.
class Logbook extends Card {
  constructor(ui) { super(ui, "exp-log"); this.log = null; }
  render() {
    const X = this.ui.exp, L = this.log;
    if (!L) { this.el.innerHTML = ""; return; }
    let at = X.startS();
    const days = L.stages.map((s) => { const d = { from: at, to: at + s.m }; at += s.m; return d; });
    const t = totals(L.stages);
    this.el.innerHTML = `<div class="card exp-card exp-logcard"><button class="btn ghost close" data-exp="close">Close</button>
      <div class="exp-loghead">${medalArt(L.medal, 84)}<div><div class="kicker">Expedition logbook</div><h2>Source to sea · ${cap(L.medal)}</h2>
      <p class="small">${L.days} ${L.days === 1 ? "day" : "days"} · ${fmtDist(t.m)} · ${t.rapids} rapids (${t.clean} clean) · ${L.swims} ${L.swims === 1 ? "swim" : "swims"} · ${t.fish} fish · style ${L.style}</p></div></div>
      <div class="exp-stripwrap">${X.river ? routeStrip(X.river, X.stops, { days, label: false }) : ""}</div>
      <div class="exp-days">${L.stages.map((s) => dayTile(s, X.names)).join("")}</div>
      <p class="small">+${L.pay} pay. Two days is the pace; swims and nights on the water cost, clean lines, wild camps, fish and meals earn it back.</p>
      <div class="row"><button class="btn" data-exp="close" autofocus>Close the logbook</button></div></div>`;
  }
}

export class ExpeditionUi {
  constructor(exp) {
    this.exp = exp; this.game = exp.game;
    const g = this.game, root = g.uiRoot;
    if (!document.getElementById("exp-css")) { const st = document.createElement("style"); st.id = "exp-css"; st.textContent = CSS; document.head.appendChild(st); }
    this.brief = new Briefing(this); this.fireCard = new WildFire(this); this.book = new Logbook(this);
    g.hud?.register?.("expedition", this.brief); g.hud?.register?.("expfire", this.fireCard); g.hud?.register?.("logbook", this.book);
    // Under the meters: the chip (day, food, stamina, pack) and the NEXT line for the stage.
    // Placed right after the meters, so every card and panel (added later) draws over it.
    const hud = document.createElement("div");
    hud.className = "exp-hud"; hud.id = "exp-hud";
    hud.innerHTML = `<button class="exp-chip" id="exp-chip" aria-label="Expedition: open the journal"></button><div class="exp-line" id="exp-line" aria-live="polite"></div>`;
    const meters = root.querySelector(".meters");
    if (meters) meters.after(hud); else root.prepend(hud);
    this.hud = hud;
    this.chip = document.getElementById("exp-chip");
    this.line = document.getElementById("exp-line");
    this.chip.onclick = () => g.hud.action("journal");
    // One listener for every expedition button, wherever it is (cards, journal).
    root.addEventListener("click", (e) => { const b = e.target.closest?.("[data-exp]"); if (b && !b.disabled) this.act(b.dataset.exp, b); });
  }

  briefing() { this.brief.draft = this.brief.draft || []; this.brief.open(); }
  fire(camp) { this.fireCamp = camp; this.fireCard.open(); }
  // After the feat cards that come with the finish have had their turn (hud.card queues them).
  logbook(log) { this.book.log = log; const wait = Math.max(1200, (this.game.hud?.cardFree || 0) - performance.now() + 400); setTimeout(() => this.book.open(), Math.min(wait, 16000)); }

  act(a, el) {
    const X = this.exp, g = this.game, [verb, arg] = a.split(":");
    const open = [this.brief, this.fireCard, this.book].find((c) => c.isOpen());
    if (verb === "close") { open?.close(); return; }
    if (verb === "pack") { X.packAdd(this.brief.draft, arg); this.brief.refresh(); return; }
    if (verb === "unpack") { X.packRemove(this.brief.draft, +arg); this.brief.refresh(); return; }
    if (verb === "set-off") { const pack = this.brief.draft; this.brief.draft = []; X.start(pack); this.brief.close(); return; }
    if (verb === "eat") { X.eatNow(+arg); this.rerender(); return; }
    if (verb === "cook") { const r = RECIPES.find((x) => x.id === arg); if (r) g.ashore?.cook(r); this.fireCard.refresh(); return; }
    if (verb === "rest") { g.restAt(this.fireCamp || g.walker?.camp || { name: "your wild camp", wild: true }); this.fireCard.refresh(); return; }
    if (verb === "douse") { X.fire = null; this.fireCard.close(); return; }
    if (verb === "brief") { g.hud.panels.journal?.close?.(); this.briefing(); return; }
    if (verb === "logbook") { g.hud.panels.journal?.close?.(); this.book.log = X.state.last; this.book.open(); return; }
    if (verb === "abandon") {
      if (el?.dataset.armed) { X.abandon(); this.rerender(); return; }
      el.dataset.armed = "1"; el.textContent = "Tap again to abandon"; return;
    }
  }

  rerender() {
    const j = this.game.hud?.panels?.journal;
    if (j?.isOpen?.()) j.render();
    if (this.fireCard.isOpen()) this.fireCard.refresh();
  }

  // The journal's section: the run in progress, or how to start one, and the last logbook.
  journalHtml() {
    const X = this.exp, r = X.run, st = X.state;
    let html = `<h3>Expedition <span class="small">source to sea${st.done ? ` · ${st.done} finished` : ""}${st.best ? ` · best ${st.best.medal}, ${st.best.days} days` : ""}</span></h3>`;
    if (r) {
      let at = X.startS();
      const days = [...r.stages.map((s) => { const d = { from: at, to: at + s.m }; at += s.m; return d; }), { from: r.stageFrom, to: r.far }];
      html += `<div class="exp-stripwrap">${X.river ? routeStrip(X.river, X.stops, { days, at: r.far, label: false }) : ""}</div>
        <p class="exp-next">${esc(X.hudLine())}</p>
        <div class="exp-meters">${icon("bowl", 22, "Food")}${bar(r.food, "food")}${icon("paddle", 22, "Stamina")}${bar(r.stamina, "stam")}</div>
        <div class="exp-pack">${r.pack.map((p, i) => `<button class="exp-slotbtn" data-exp="eat:${i}" aria-label="Eat ${esc(RATIONS[p.k].name)}">${packSlot(p)}</button>`).join("") || `<span class="small">The pack is empty. Cook at a fire to eat.</span>`}</div>
        <p class="small">Tap a ration to eat it. You eat from the pack yourself when you get hungry.</p>
        ${r.stages.length ? `<div class="exp-days">${r.stages.map((s) => dayTile(s, X.names)).join("")}</div>` : ""}
        <div class="row"><button class="btn ghost" data-exp="abandon">Abandon the expedition</button></div>`;
    } else {
      const here = X.atTarn() && this.game.walker?.active;
      html += X.canStart()
        ? `<p class="small">Paddle the whole Long Water, camping every night. Read the notice by the dock at Tarn Hut to set off.</p>${here ? `<div class="row"><button class="btn" data-exp="brief">Read the notice</button></div>` : ""}`
        : `<p class="small">Opens when you are a ${esc(RANKS[MIN_RANK].name)}: a notice at Tarn Hut, at the top of the Long Water.</p>`;
    }
    if (st.last) html += `<div class="row"><button class="btn ghost" data-exp="logbook">${icon("medal", 20)} Last logbook: ${cap(st.last.medal)}, ${st.last.days} days</button></div>`;
    return html;
  }

  // The HUD while a run is on: a chip (day, food, stamina, pack) and the NEXT line.
  update() {
    const X = this.exp, r = X.run, g = this.game;
    const busy = g.caller?.rapid || g.races?.run;
    const text = r && !busy ? `▸ ${X.hudLine().replace(/^Day \d+ · /, "")}` : "";   // the chip shows the day
    if (text !== this.lineText) { this.lineText = text; this.line.textContent = text; this.line.hidden = !text; }
    const on = !!r;
    this.hud.classList.toggle("on", on);
    document.body.classList.toggle("exp-on", on);
    if (!on) { this.chipKey = ""; return; }
    const c = condition(r), key = `${r.stages.length}|${Math.round(r.food * 20)}|${Math.round(r.stamina * 20)}|${r.pack.length}|${c.hungry}|${c.weary}`;
    if (key === this.chipKey) return;
    this.chipKey = key;
    this.chip.classList.toggle("warn", c.hungry || c.weary);
    this.chip.setAttribute("aria-label", `Expedition day ${r.stages.length + 1}, food ${Math.round(r.food * 100)}%, stamina ${Math.round(r.stamina * 100)}%, ${r.pack.length} in the pack. Opens the journal.`);
    this.chip.innerHTML = `<b>Day ${r.stages.length + 1}</b><span class="exp-g">${icon("bowl", 16)}${bar(r.food, "food")}</span><span class="exp-g">${icon("paddle", 16)}${bar(r.stamina, "stam")}</span><span class="exp-g">${icon("oatcakes", 16)}<i>${r.pack.length}</i></span>`;
  }
}

const CSS = `
.exp-hud { position: absolute; left: max(16px, env(safe-area-inset-left)); top: calc(max(12px, env(safe-area-inset-top)) + 160px); display: none; max-width: min(380px, calc(100vw - 32px)); }
.exp-hud.on { display: grid; gap: 4px; justify-items: start; }
.exp-line { color: #ffd166; font: 600 13px/1.3 var(--font); text-shadow: 0 1px 3px #000c; }
.exp-line[hidden] { display: none; }
.exp-chip { display: flex; align-items: center; gap: 8px; background: var(--panel); border: 1px solid #ffd16655; color: var(--ink); border-radius: 999px; padding: 4px 12px; font: 600 12px var(--font); cursor: pointer; }
.exp-chip.warn { border-color: #ff7a5a; }
.exp-chip b { font-size: 13px; color: #ffd166; }
.exp-g { display: inline-flex; align-items: center; gap: 3px; }
.exp-g i { font-style: normal; }
.exp-bar { display: inline-block; width: 38px; height: 6px; border-radius: 4px; background: #0007; border: 1px solid var(--line); overflow: hidden; vertical-align: middle; }
.exp-bar i { display: block; height: 100%; background: #ffd166; }
.exp-bar.stam i { background: #7fd8ff; }
.exp-bar.low i { background: #ff9a3c; }
.exp-bar.out { border-color: #ff6a5a; }
body.exp-on .ash-meal { top: calc(max(12px, env(safe-area-inset-top)) + 222px); }
.exp-card { width: min(760px, 100%); position: relative; }
.exp-card .close { float: right; }
.exp-card .kicker { color: #ffd166; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; display: flex; align-items: center; gap: 6px; }
.exp-stripwrap { margin: 8px 0; background: #ffffff08; border: 1px solid var(--line); border-radius: 12px; padding: 4px; }
.exp-strip { display: block; width: 100%; height: auto; }
.exp-strip text { fill: #e8eef0; stroke: none; font: 600 13px var(--font); }
.exp-strip text.end { fill: #9fb3b8; font-size: 12px; }
.exp-rules { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; margin: 10px 0; }
.exp-rule { display: flex; gap: 10px; align-items: flex-start; background: #ffffff0a; border: 1px solid var(--line); border-radius: 12px; padding: 8px 10px; }
.exp-rule b { display: block; font-size: 14px; }
.exp-rule .exp-ic { flex: none; }
.exp-pack { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0; }
.exp-slot { width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center; background: #ffffff12; border: 1px solid #ffd16655; }
.exp-slot.empty { background: transparent; border: 1px dashed var(--line); }
.exp-slotbtn { appearance: none; padding: 0; border: 0; background: none; cursor: pointer; border-radius: 10px; }
.exp-slotbtn:focus-visible { outline: 3px solid var(--accent-2); outline-offset: 2px; }
.exp-adds { display: flex; flex-wrap: wrap; gap: 8px; }
.exp-add { display: flex; align-items: center; gap: 8px; padding: 8px 12px; font-size: 14px; text-align: left; }
.exp-add span { display: grid; line-height: 1.2; }
.exp-add i { font-style: normal; font-weight: 400; font-size: 12px; color: var(--ink-dim); }
.exp-add[disabled] { opacity: .45; }
.exp-meters { display: flex; align-items: center; gap: 6px; margin: 6px 0; }
.exp-meters .exp-bar { width: 90px; height: 9px; margin-right: 10px; }
.exp-next { color: #ffd166; font-weight: 600; margin: 4px 0; }
.exp-days { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 8px; margin: 10px 0; }
.exp-day { background: #ffffff0c; border: 1px solid var(--line); border-radius: 12px; padding: 8px 10px; display: grid; gap: 4px; font-size: 13px; }
.exp-day.rough { border-color: #ff7a5a88; }
.exp-day-h { display: flex; justify-content: space-between; align-items: center; }
.exp-day-m { font-size: 18px; font-weight: 800; }
.exp-day-p { display: flex; gap: 8px; min-height: 18px; }
.exp-pip { display: inline-flex; align-items: center; gap: 2px; }
.exp-day-c { display: flex; gap: 4px; align-items: center; color: var(--ink-dim); }
.exp-loghead { display: flex; gap: 14px; align-items: center; }
.exp-loghead h2 { margin: 2px 0 4px; }
.exp-loghead .medal-art { width: 84px; height: 84px; flex: none; }
.exp-recipes { grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); }
@media (max-width: 560px) {
  .exp-card { padding: 14px; }
  .exp-rules { grid-template-columns: 1fr 1fr; }
  .exp-rule { padding: 6px 8px; gap: 6px; }
  .exp-rule .small { display: none; }
  .exp-chip { gap: 5px; padding: 3px 9px; }
  .exp-bar { width: 26px; }
  .exp-days { grid-template-columns: 1fr 1fr; }
  .exp-strip text:not(.end) { display: none; }   /* too tight to name every stop on a phone: the dots stay */
  .exp-strip text.end { font-size: 20px; }
}
`;
