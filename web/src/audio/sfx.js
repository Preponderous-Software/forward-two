// Synthesised one-shots for the interface and game feel: soft chimes for a
// toast, a rising arpeggio for a find, a fanfare per medal, a hull thud.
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
};

export const SFX_NAMES = Object.keys(SFX);
