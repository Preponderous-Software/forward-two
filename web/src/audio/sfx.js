// Synthesised one-shots for the interface and game feel: soft chimes for a
// toast, a rising arpeggio for a find, a fanfare per medal, a hull thud,
// animal calls, the cairn stone and river tricks.
// Each recipe takes the Audio system (for its _tone/_noise helpers and sfx
// bus), the context time to start at and an intensity 0..1. No samples.

const NOTE = (semis) => 440 * 2 ** (semis / 12);   // semitones from A4
const C5 = NOTE(3), E5 = NOTE(7), G5 = NOTE(10), C6 = NOTE(15), E6 = NOTE(19), G6 = NOTE(22), A5 = NOTE(12), D6 = NOTE(17);

// name -> (audio, t, k) => void
export const SFX = {
  // A toast: one soft, short glass note.
  toast: (a, t) => { a._tone(t, E6, 0.18, 0.035); },
  // A button: a tiny click.
  click: (a, t) => { a._tone(t, 1800, 0.03, 0.04, "triangle"); },
  // Something found: a bright rising arpeggio.
  discover: (a, t) => { [C5, E5, G5, C6].forEach((f, i) => a._tone(t + i * 0.07, f, 0.5, 0.09)); },
  // A feat: arpeggio plus a sparkle on top.
  feat: (a, t) => {
    [G5, C6, E6, G6].forEach((f, i) => a._tone(t + i * 0.08, f, 0.6, 0.09));
    for (let i = 0; i < 5; i++) a._tone(t + 0.36 + i * 0.045, 2600 + i * 380, 0.12, 0.025);
  },
  // Something unlocked or bought: two notes, a fifth apart.
  unlock: (a, t) => { a._tone(t, A5, 0.3, 0.09); a._tone(t + 0.1, NOTE(19), 0.5, 0.09); },
  // Medals: a short brass-ish fanfare (square through the bus), grander for gold.
  "medal-bronze": (a, t) => { [C5, E5, G5].forEach((f, i) => a._tone(t + i * 0.1, f, 0.45, 0.07, "triangle")); },
  "medal-silver": (a, t) => { [C5, E5, G5, C6].forEach((f, i) => a._tone(t + i * 0.1, f, 0.5, 0.07, "triangle")); },
  "medal-gold": (a, t) => {
    [C5, E5, G5].forEach((f, i) => a._tone(t + i * 0.09, f, 0.3, 0.07, "triangle"));
    [C6, E6, G6].forEach((f) => a._tone(t + 0.3, f, 1.1, 0.06, "triangle"));
    a._tone(t + 0.3, C5 / 2, 1.1, 0.08);
    for (let i = 0; i < 6; i++) a._tone(t + 0.45 + i * 0.05, 3000 + i * 300, 0.1, 0.02);
  },
  // A rank or chapter: warm two-chord swell.
  rank: (a, t) => { [C5, E5, G5].forEach((f) => a._tone(t, f, 0.9, 0.05)); [D6, A5, NOTE(21)].forEach((f) => a._tone(t + 0.35, f, 1.0, 0.05)); },
  // The hull meeting a rock: a dull thump and a scrape.
  thud: (a, t, k = 0.6) => {
    const o = a._tone(t, 90, 0.25, 0.25 * (0.5 + k), "triangle");
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.2);
    a._noise(t, 0.18, "bandpass", 900, 0.8, 0.08 * (0.5 + k), 0.005);
  },
  // Gulls by the sea: a falling two-part cry.
  gull: (a, t, k = 1) => {
    for (let i = 0; i < 2 + ((k * 7) | 0) % 2; i++) {
      const o = a._tone(t + i * 0.28, 1500, 0.22, 0.03, "sawtooth", a.ambBus);
      o.frequency.setValueAtTime(1700, t + i * 0.28); o.frequency.exponentialRampToValueAtTime(900, t + i * 0.28 + 0.2);
    }
  },
  // ---- 0.3.1: animals, the cairn and river tricks. Animal calls ride the
  // ambience bus, so they sit under the river like the gulls; k is loudness
  // by distance (0..1).
  // A startled deer: a sharp snort and three hoof beats running off.
  deer: (a, t, k = 1) => {
    a._noise(t, 0.16, "bandpass", 650, 1.2, 0.12 * k, 0.004, a.ambBus);
    for (let i = 0; i < 3; i++) a._tone(t + 0.22 + i * 0.13, 120 - i * 8, 0.08, 0.1 * k, "triangle", a.ambBus);
  },
  // A heron lifting off: a harsh, falling "fraank".
  heron: (a, t, k = 1) => {
    const o = a._tone(t, 420, 0.42, 0.05 * k, "sawtooth", a.ambBus);
    o.frequency.setValueAtTime(440, t); o.frequency.exponentialRampToValueAtTime(230, t + 0.38);
    a._noise(t, 0.36, "bandpass", 900, 2, 0.04 * k, 0.02, a.ambBus);
  },
  // An otter: two quick, high chirps, then the plop of a dive.
  otter: (a, t, k = 1) => {
    for (let i = 0; i < 2; i++) {
      const o = a._tone(t + i * 0.11, 2300, 0.07, 0.035 * k, "sine", a.ambBus);
      o.frequency.setValueAtTime(2100, t + i * 0.11); o.frequency.exponentialRampToValueAtTime(2900, t + i * 0.11 + 0.06);
    }
    const p = a._tone(t + 0.3, 600, 0.12, 0.08 * k, "sine", a.ambBus);
    p.frequency.setValueAtTime(700, t + 0.3); p.frequency.exponentialRampToValueAtTime(180, t + 0.4);
  },
  // An eagle overhead: a thin, high cry, falling in three steps.
  eagle: (a, t, k = 1) => {
    [2600, 2350, 2100].forEach((f, i) => {
      const o = a._tone(t + i * 0.16, f, 0.14, 0.03 * k, "sine", a.ambBus);
      o.frequency.setValueAtTime(f, t + i * 0.16); o.frequency.exponentialRampToValueAtTime(f * 0.82, t + i * 0.16 + 0.13);
    });
  },
  // A stone set on the cairn: two dry clacks and a low knock.
  cairn: (a, t) => {
    a._noise(t, 0.05, "bandpass", 2600, 3, 0.16, 0.002);
    a._noise(t + 0.09, 0.04, "bandpass", 3100, 3, 0.1, 0.002);
    a._tone(t, 210, 0.12, 0.12, "triangle");
  },
  // A trick on a wave: a whoosh, brighter as the combo grows (k = combo 1..8).
  trick: (a, t, k = 1) => {
    const top = 1600 + Math.min(8, k) * 180;
    const f = a._noise(t, 0.28, "bandpass", 600, 1.6, 0.14, 0.04);
    f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(top, t + 0.22);
  },
  // Rolled up: water pouring off and a rising "up" note.
  rollup: (a, t) => {
    const f = a._noise(t, 0.5, "lowpass", 300, 0.8, 0.25, 0.02, a.sfx, a.brown);
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(1400, t + 0.45);
    const o = a._tone(t + 0.12, 392, 0.4, 0.08);
    o.frequency.setValueAtTime(392, t + 0.12); o.frequency.exponentialRampToValueAtTime(784, t + 0.4);
  },
};

export const SFX_NAMES = Object.keys(SFX);
