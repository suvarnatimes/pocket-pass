import { ScaleType } from '../types/studio';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const SCALE_INTERVALS: Record<ScaleType, number[]> = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic_major: [0, 2, 4, 7, 9],
  pentatonic_minor: [0, 3, 5, 7, 10],
  bhairav: [0, 1, 4, 5, 7, 8, 11],
  yaman: [0, 2, 4, 6, 7, 9, 11],
};

export function midiNoteToName(note: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(note)));
  const octave = Math.floor(clamped / 12) - 1;
  return `${NOTE_NAMES[clamped % 12]}${octave}`;
}

/**
 * Snap a semitone pitch offset (relative to C = 0) to the nearest scale degree.
 */
export function snapSemitonesToScale(
  semitones: number,
  scaleRoot: number,
  scaleType: ScaleType,
): number {
  if (scaleType === 'chromatic') return semitones;
  const intervals = SCALE_INTERVALS[scaleType];
  const rootOffset = ((scaleRoot % 12) + 12) % 12;

  const rounded = Math.round(semitones);
  const octave = Math.floor(rounded / 12);
  let best = rounded;
  let minDiff = Infinity;

  for (let oct = octave - 1; oct <= octave + 1; oct++) {
    for (const deg of intervals) {
      const candidate = oct * 12 + deg + rootOffset;
      const diff = Math.abs(candidate - semitones);
      if (diff < minDiff) {
        minDiff = diff;
        best = candidate;
      }
    }
  }
  return best;
}

export function semitonesToPlaybackRate(semitones: number): number {
  return Math.pow(2, semitones / 12);
}
