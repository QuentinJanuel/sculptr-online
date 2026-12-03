/**
 * The co-op sounds, synthesised: no files to ship, and nothing in the game to load them with. Quiet
 * on purpose -- they play over the game's own audio, which this mod cannot read the volume of.
 */

export type Sound = "ping" | "bubble" | "pop" | "bounce" | "tick" | "go";

/** One note: from a frequency, sliding to another, after a delay. */
type Note = [from: number, to: number, seconds: number, delay: number, shape: OscillatorType, gain: number];

const SOUNDS: Record<Sound, Note[]> = {
  ping: [
    [1318, 1318, 0.09, 0, "sine", 0.18],
    [1760, 1760, 0.22, 0.08, "sine", 0.18],
  ],
  bubble: [
    [240, 520, 0.14, 0, "sine", 0.2],
    [360, 780, 0.16, 0.1, "sine", 0.14],
  ],
  pop: [
    [900, 120, 0.07, 0, "square", 0.12],
    [660, 660, 0.07, 0.07, "triangle", 0.18],
    [880, 880, 0.07, 0.14, "triangle", 0.18],
    [1320, 1320, 0.18, 0.21, "triangle", 0.18],
  ],
  bounce: [[180, 620, 0.13, 0, "triangle", 0.2]],
  tick: [[660, 660, 0.12, 0, "square", 0.09]],
  go: [
    [523, 523, 0.3, 0, "square", 0.06],
    [659, 659, 0.3, 0, "square", 0.06],
    [784, 784, 0.3, 0, "square", 0.06],
    [1047, 1047, 0.35, 0.06, "triangle", 0.14],
  ],
};

let context: AudioContext | null = null;
/** The game's own sound volume, 0..1: these play over its audio, so they follow it. */
let level = 1;

export const setVolume = function (value: number): void {
  level = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
};

export const play = function (sound: Sound): void {
  try {
    context ??= new AudioContext();
    // Until the page has been clicked or typed in, a browser holds audio back.
    if (context.state === "suspended") void context.resume();
    const now = context.currentTime;
    for (const [from, to, seconds, delay, shape, gain] of SOUNDS[sound]) {
      const start = now + delay;
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.type = shape;
      tone.frequency.setValueAtTime(from, start);
      tone.frequency.exponentialRampToValueAtTime(to, start + seconds);
      // An exponential ramp cannot start at 0, so a muted game is just very quiet.
      volume.gain.setValueAtTime(Math.max(0.0001, gain * level), start);
      volume.gain.exponentialRampToValueAtTime(0.001, start + seconds);
      tone.connect(volume).connect(context.destination);
      tone.start(start);
      tone.stop(start + seconds);
    }
  } catch (error) {
    console.warn("[online] could not play a sound:", error);
  }
};
