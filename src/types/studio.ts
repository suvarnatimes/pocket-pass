export type PadMapId = '8-basic' | '12-octapad' | '16-studio';

export interface PadMapDefinition {
  id: PadMapId;
  name: string;
  shortName: string;
  padCount: number;
  columns: number;
  baseMidiNote: number;
  description: string;
}

export const PAD_MAPS: Record<PadMapId, PadMapDefinition> = {
  '8-basic': {
    id: '8-basic',
    name: '8-Pad Basic Octapad',
    shortName: '8 PADS',
    padCount: 8,
    columns: 4,
    baseMidiNote: 31, // 31..38
    description: 'Standard 8-channel octapad layout (MIDI Notes 31–38)',
  },
  '12-octapad': {
    id: '12-octapad',
    name: '12-Pad Extended Map',
    shortName: '12 PADS',
    padCount: 12,
    columns: 4,
    baseMidiNote: 31, // 31..42
    description: 'Extended 12-channel live percussion map (MIDI Notes 31–42)',
  },
  '16-studio': {
    id: '16-studio',
    name: '16-Pad Studio Grid',
    shortName: '16 PADS',
    padCount: 16,
    columns: 4,
    baseMidiNote: 31, // 31..46
    description: 'Full 16-pad sampler matrix (MIDI Notes 31–46)',
  },
};

export type PlaybackMode = 'one-shot' | 'reverse' | 'loop';

export interface EQBand {
  id: 'low' | 'lowMid' | 'highMid' | 'high';
  label: string;
  type: BiquadFilterType;
  frequency: number;
  gain: number; // -18 to +18 dB
  q: number;
}

export const DEFAULT_EQ_BANDS = (): EQBand[] => [
  { id: 'low', label: 'LOW', type: 'lowshelf', frequency: 110, gain: 0, q: 0.7 },
  { id: 'lowMid', label: 'LO-MID', type: 'peaking', frequency: 520, gain: 0, q: 1.1 },
  { id: 'highMid', label: 'HI-MID', type: 'peaking', frequency: 2400, gain: 0, q: 1.1 },
  { id: 'high', label: 'HIGH', type: 'highshelf', frequency: 7500, gain: 0, q: 0.7 },
];

export interface PadConfig {
  index: number; // 0-based
  id: string;
  name: string;
  midiNote: number; // Default 31 + index
  sampleId: string;
  sampleName: string;
  sourceType: 'builtin' | 'audio' | 'video' | 'recorded';
  playbackMode: PlaybackMode;
  volume: number; // 0..1.5 (1.0 = 0dB)
  pitch: number; // -24..+24 semitones (supports fractional for cents)
  pan: number; // -1..+1
  reverbSend: number; // 0..1
  delaySend: number; // 0..1
  drive: number; // 0..1
  eqEnabled: boolean;
  eqBands: EQBand[];
  trimStart: number; // 0..1 normalized
  trimEnd: number; // 0..1 normalized
  fadeIn: number; // seconds 0..0.5
  fadeOut: number; // seconds 0..1.0
  mute: boolean;
  solo: boolean;
  chokeGroup: number; // 0 = none, 1..4 = choke groups
  color: string;
}

export interface PatchConfig {
  id: string;
  name: string;
  padMap: PadMapId;
  pads: PadConfig[];
}

export interface KitConfig {
  id: string;
  name: string;
  category: string;
  accentColor: string;
  activePatchIndex: number; // 0..7 (8 patches per kit)
  patches: PatchConfig[];
}

export interface ProjectData {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  activeKitIndex: number;
  kits: KitConfig[];
  masterVolume: number;
  mixerEnabled: boolean;
}

export interface SampleAsset {
  id: string;
  name: string;
  mimeType: string;
  sampleRate: number;
  duration: number;
  channels: number;
  wavBase64: string; // Stored portable PCM WAV
  peaks: number[]; // Precomputed waveform peaks for fast UI rendering
}

export type ScaleType =
  | 'chromatic'
  | 'major'
  | 'minor'
  | 'pentatonic_major'
  | 'pentatonic_minor'
  | 'bhairav'
  | 'yaman';

export type MidiClockMode = 'internal' | 'external' | 'send';

export interface AppSettings {
  // General
  oneShotEnabled: boolean;
  defaultHoldToRecord: boolean;
  countIn: boolean;
  countInBars: 1 | 2;
  pitchKnobMode: 'semitones' | 'cents';
  importAutoNormalize: boolean;
  exclusiveLoopMode: boolean; // Loop stops when another pad is selected/played

  // Audio
  pocketOperatorSyncOut: boolean;
  metronomeEnabled: boolean;
  metronomeVolume: number; // 0..1
  bpm: number; // 40..240
  stereoInput: boolean;
  useOpenSL: boolean;
  ioSyncEnabled: boolean;
  ioSyncLatencyMs: number; // -100..+100 ms
  autoTrim: boolean;

  // MIDI
  bluetoothMidiEnabled: boolean;
  midiChannel: number; // 0 = Omni, 1..16 = specific channel
  useBuiltInMidiMapping: boolean;
  midiCanSelectPads: boolean;
  midiCanRecordPads: boolean;
  midiSnapToScale: boolean;
  scaleRoot: number; // 0..11 (C..B)
  scaleType: ScaleType;
  midiClockEnabled: boolean;
  midiClockMode: MidiClockMode;
}

export interface GlobalKnobTargets {
  volumeToAll: boolean;
  pitchToAll: boolean;
  panToAll: boolean;
}

export interface MidiLogEntry {
  id: number;
  timestamp: number;
  source: string;
  type: 'note-on' | 'note-off' | 'cc' | 'program-change' | 'clock' | 'system';
  channel: number;
  note?: number;
  velocity?: number;
  value?: number;
  mappedPadIndex?: number;
  detail: string;
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  transport: 'usb' | 'bluetooth' | 'virtual' | 'android-native';
  state: 'connected' | 'disconnected';
}

export interface RecordedTake {
  id: string;
  name: string;
  createdAt: number;
  durationSec: number;
  wavBlob: Blob;
  wavUrl: string;
  midiEvents: Array<{
    timeMs: number;
    padIndex: number;
    midiNote: number;
    velocity: number;
  }>;
}
