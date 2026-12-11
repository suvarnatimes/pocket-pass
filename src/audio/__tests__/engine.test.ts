import { describe, expect, it } from 'vitest';
import {
  buildFactorySampleAssets,
  createDefaultProject,
  createFactoryKits,
} from '../soundFactory';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  detectAutoTrimRange,
  encodeWav,
  extractPeaks,
  normalizeChannels,
} from '../wavUtils';
import { snapSemitonesToScale } from '../scaleUtils';
import { parseBleMidiPacket, resolvePadIndexForMidiNote } from '../../midi/midiEngine';
import { createPortableBundle } from '../../storage/projectStore';

describe('PocketPass Core Audio & MIDI Engine', () => {
  it('maps built-in 8-pad MIDI notes 31..38 and 12-pad notes 31..42 accurately', () => {
    const kits8 = createFactoryKits('8-basic');
    const pads8 = kits8[0].patches[0].pads;
    expect(pads8).toHaveLength(8);
    expect(pads8.map((p) => p.midiNote)).toEqual([31, 32, 33, 34, 35, 36, 37, 38]);

    for (let n = 31; n <= 38; n++) {
      expect(resolvePadIndexForMidiNote(n, pads8, '8-basic', true)).toBe(n - 31);
    }
    expect(resolvePadIndexForMidiNote(39, pads8, '8-basic', true)).toBe(-1);

    const kits12 = createFactoryKits('12-octapad');
    const pads12 = kits12[0].patches[0].pads;
    expect(pads12).toHaveLength(12);
    expect(pads12.map((p) => p.midiNote)).toEqual([31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42]);

    for (let n = 31; n <= 42; n++) {
      expect(resolvePadIndexForMidiNote(n, pads12, '12-octapad', true)).toBe(n - 31);
    }
  });

  it('respects custom pad MIDI notes when built-in mapping is disabled', () => {
    const kits = createFactoryKits('8-basic');
    const pads = kits[0].patches[0].pads;
    pads[2].midiNote = 60;
    expect(resolvePadIndexForMidiNote(60, pads, '8-basic', false)).toBe(2);
    expect(resolvePadIndexForMidiNote(33, pads, '8-basic', false)).toBe(-1);
  });

  it('builds factory kits with 8 patches each and valid RIFF WAV assets', () => {
    const project = createDefaultProject();
    expect(project.kits.length).toBeGreaterThanOrEqual(5);
    expect(project.kits[0].name).toContain('Tabla');
    for (const kit of project.kits) {
      expect(kit.patches).toHaveLength(8);
    }

    const samples = buildFactorySampleAssets();
    const firstPadSample = samples[project.kits[0].patches[0].pads[0].sampleId];
    expect(firstPadSample).toBeDefined();
    const raw = base64ToArrayBuffer(firstPadSample.wavBase64);
    const bytes = new Uint8Array(raw);
    const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    expect(header).toBe('RIFF');
    expect(wave).toBe('WAVE');
  });

  it('encodes WAV, detects silence auto-trim, extracts peaks, and normalizes audio', () => {
    const ch = new Float32Array(1000);
    for (let i = 250; i < 650; i++) {
      ch[i] = 0.4 * Math.sin(i * 0.1);
    }
    const trim = detectAutoTrimRange([ch], 0.02);
    expect(trim.trimStart).toBeGreaterThan(0.15);
    expect(trim.trimEnd).toBeLessThan(0.85);

    const norm = normalizeChannels([ch], 0.9);
    const maxVal = Math.max(...Array.from(norm[0]).map(Math.abs));
    expect(maxVal).toBeCloseTo(0.9, 2);

    const peaks = extractPeaks(norm, 32);
    expect(peaks).toHaveLength(32);

    const wav = encodeWav(norm, 44100);
    expect(wav.byteLength).toBe(44 + 1000 * 2);
    expect(arrayBufferToBase64(wav).length).toBeGreaterThan(100);
  });

  it('snaps semitone pitch offsets to musical scale when enabled', () => {
    // C major has intervals [0, 2, 4, 5, 7, 9, 11] -> +1 (C#) should snap to 0 or 2
    const snapped = snapSemitonesToScale(1.1, 0, 'major');
    expect([0, 2]).toContain(snapped);
    expect(snapSemitonesToScale(4, 0, 'major')).toBe(4);
  });

  it('decodes BLE MIDI GATT packets cleanly', () => {
    // BLE MIDI packet: header 0x80, timestamp 0x80, NoteOn ch1 (0x90), note 31 (0x1F), vel 100 (0x64)
    const buf = new Uint8Array([0x80, 0x80, 0x90, 0x1f, 0x64]);
    const msgs = parseBleMidiPacket(new DataView(buf.buffer));
    expect(msgs).toEqual([[0x90, 31, 100]]);
  });

  it('packages custom samples into portable project bundles without duplicating built-ins', () => {
    const project = createDefaultProject();
    const samples = buildFactorySampleAssets();
    samples['custom-123'] = {
      id: 'custom-123',
      name: 'User Kick',
      mimeType: 'audio/wav',
      sampleRate: 44100,
      duration: 0.5,
      channels: 2,
      wavBase64: 'AAAA',
      peaks: [0.5],
    };
    project.kits[0].patches[0].pads[0].sampleId = 'custom-123';
    const bundle = createPortableBundle(project, samples);
    expect(bundle.format).toBe('pocketpass-project-v1');
    expect(Object.keys(bundle.customSamples)).toEqual(['custom-123']);
  });
});
