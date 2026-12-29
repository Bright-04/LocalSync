import { getSettings } from './settings.ts';

export type SoundName = 'tick' | 'slide' | 'open' | 'back' | 'boot' | 'logo' | 'trophy';

/** A sound that comes later than this belongs to something that is over. */
const TOO_LATE_MS = 350;

let context: AudioContext | null = null;

/** Made on the spot, so there are no sound files. Browsers allow it after the first touch. */
export function play(name: SoundName): void {
  if (!getSettings().sound || !('AudioContext' in window)) return;
  if (!context && navigator.userActivation?.hasBeenActive === false) return;
  context ??= new AudioContext();
  const audio = context;
  const asked = performance.now();
  if (audio.state === 'running') SOUNDS[name](audio);
  else {
    audio.resume().then(
      () => {
        if (performance.now() - asked < TOO_LATE_MS) SOUNDS[name](audio);
      },
      () => undefined,
    );
  }
}

interface Note {
  from: number;
  to?: number;
  at?: number;
  length: number;
  volume: number;
  type?: OscillatorType;
}

function note(audio: AudioContext, { from, to = from, at = 0, length, volume, type }: Note): void {
  const start = audio.currentTime + at;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type ?? 'sine';
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + length + 0.02);
}

const SOUNDS: Record<SoundName, (audio: AudioContext) => void> = {
  tick: (audio) => note(audio, { from: 1500, to: 900, length: 0.045, volume: 0.05 }),
  slide: (audio) => note(audio, { from: 1000, to: 620, length: 0.06, volume: 0.055 }),
  open: (audio) => {
    note(audio, { from: 620, to: 640, length: 0.09, volume: 0.05 });
    note(audio, { from: 930, to: 960, at: 0.05, length: 0.14, volume: 0.045 });
  },
  back: (audio) => note(audio, { from: 560, to: 330, length: 0.11, volume: 0.05 }),
  trophy: (audio) => {
    for (const [index, from] of [659, 784, 988, 1319].entries()) {
      note(audio, { from, at: index * 0.09, length: 0.5, volume: 0.045, type: 'triangle' });
    }
  },
  logo: (audio) => {
    note(audio, { from: 220, to: 219, length: 1.3, volume: 0.05, type: 'triangle' });
    note(audio, { from: 110, length: 1, volume: 0.045, type: 'sawtooth' });
    note(audio, { from: 740, to: 1480, at: 0.12, length: 0.75, volume: 0.022 });
    for (const [index, from] of [880, 1108.7, 1318.5].entries()) {
      note(audio, { from, at: 0.5 + index * 0.11, length: 1.2, volume: 0.03 });
    }
  },
  boot: (audio) => {
    note(audio, { from: 180, to: 720, at: 0.1, length: 1.7, volume: 0.03 });
    for (const [index, from] of [587.3, 880, 1174.7, 1480, 1760].entries()) {
      for (const echo of [0, 0.24, 0.48]) {
        const volume = 0.04 * (1 - echo * 1.5);
        note(audio, { from, at: 1.95 + index * 0.085 + echo, length: 1.1, volume });
      }
    }
    swell(audio);
  },
};

/** A soft chord that opens up while the waves rise. */
function swell(audio: AudioContext): void {
  const start = audio.currentTime;
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(250, start);
  filter.frequency.exponentialRampToValueAtTime(2600, start + 1.7);
  filter.frequency.exponentialRampToValueAtTime(300, start + 3.6);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.05, start + 1.5);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 3.7);
  filter.connect(gain).connect(audio.destination);
  for (const frequency of [146.8, 220, 293.7, 370, 440, 587.3]) {
    for (const detune of [-5, 6]) {
      const oscillator = audio.createOscillator();
      oscillator.type = 'sawtooth';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = detune;
      oscillator.connect(filter);
      oscillator.start(start);
      oscillator.stop(start + 3.8);
    }
  }
}
