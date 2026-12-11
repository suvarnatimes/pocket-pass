import { registerPlugin, Capacitor } from '@capacitor/core';
import { AppSettings, MidiDeviceInfo, MidiLogEntry, PAD_MAPS, PadConfig, PadMapId } from '../types/studio';

export interface NativeMidiPlugin {
  initialize(): Promise<{ available: boolean; devices: MidiDeviceInfo[] }>;
  scanBluetoothMidi(): Promise<{ started: boolean; devices?: MidiDeviceInfo[] }>;
  connectBluetoothDevice(options: { address: string }): Promise<{ connected: boolean }>;
  sendMidi(options: { bytes: number[] }): Promise<void>;
  addListener(
    eventName: 'midiMessage',
    listenerFunc: (data: { bytes: number[]; deviceName?: string }) => void,
  ): Promise<{ remove: () => void }>;
  addListener(
    eventName: 'devicesChanged',
    listenerFunc: (data: { devices: MidiDeviceInfo[] }) => void,
  ): Promise<{ remove: () => void }>;
}

const PocketMidiNative = registerPlugin<NativeMidiPlugin>('PocketMidi');

const BLE_MIDI_SERVICE_UUID = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const BLE_MIDI_CHAR_UUID = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export interface MidiCallbacks {
  onNoteOn: (padIndex: number, note: number, velocity: number, channel: number, source: string) => void;
  onNoteOff: (padIndex: number, note: number, channel: number, source: string) => void;
  onProgramChange: (program: number, channel: number, source: string) => void;
  onControlChange: (cc: number, value: number, channel: number, source: string) => void;
  onExternalClockBpm: (bpm: number) => void;
  onLog: (entry: MidiLogEntry) => void;
  onDevicesUpdated: (devices: MidiDeviceInfo[]) => void;
}

export function resolvePadIndexForMidiNote(
  note: number,
  pads: PadConfig[],
  padMap: PadMapId,
  useBuiltInMapping: boolean,
): number {
  if (useBuiltInMapping) {
    const def = PAD_MAPS[padMap];
    const idx = note - def.baseMidiNote;
    if (idx >= 0 && idx < def.padCount) {
      return idx;
    }
  }
  return pads.findIndex((p) => p.midiNote === note);
}

/**
 * Decode standard BLE MIDI packet (header + timestamp + MIDI event stream).
 */
export function parseBleMidiPacket(data: DataView): number[][] {
  const messages: number[][] = [];
  if (data.byteLength < 3) return messages;
  let i = 1; // Skip header byte
  let runningStatus = 0;

  while (i < data.byteLength) {
    const b = data.getUint8(i);
    if ((b & 0x80) !== 0) {
      // Timestamp byte followed by status or data
      i++;
      if (i >= data.byteLength) break;
      const next = data.getUint8(i);
      if ((next & 0x80) !== 0) {
        runningStatus = next;
        i++;
      }
    }
    if (runningStatus === 0) break;

    const statusType = runningStatus & 0xf0;
    if (statusType === 0xc0 || statusType === 0xd0) {
      if (i < data.byteLength) {
        messages.push([runningStatus, data.getUint8(i)]);
        i++;
      }
    } else if (statusType >= 0x80 && statusType <= 0xe0) {
      if (i + 1 < data.byteLength) {
        messages.push([runningStatus, data.getUint8(i), data.getUint8(i + 1)]);
        i += 2;
      } else {
        break;
      }
    } else {
      i++;
    }
  }
  return messages;
}

export class PocketMidiEngine {
  private midiAccess: MIDIAccess | null = null;
  private bleDevice: BluetoothDevice | null = null;
  private nativeInitialized = false;
  private logCounter = 1;
  private clockTimestamps: number[] = [];
  private clockOutTimer: number | null = null;

  private callbacks: MidiCallbacks | null = null;
  private getContextState: (() => {
    pads: PadConfig[];
    padMap: PadMapId;
    settings: AppSettings;
  }) | null = null;

  public async init(
    callbacks: MidiCallbacks,
    getContextState: () => { pads: PadConfig[]; padMap: PadMapId; settings: AppSettings },
  ): Promise<void> {
    this.callbacks = callbacks;
    this.getContextState = getContextState;

    // 1. Web MIDI API (Electron / Desktop Chrome / Edge)
    if (typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function') {
      try {
        this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
        this.attachWebMidiListeners();
        this.midiAccess.onstatechange = () => {
          this.attachWebMidiListeners();
        };
      } catch (err) {
        this.emitSystemLog('WebMIDI unavailable: ' + String(err));
      }
    }

    // 2. Capacitor Native Android MIDI Plugin
    if (Capacitor.isNativePlatform() && !this.nativeInitialized) {
      try {
        this.nativeInitialized = true;
        await PocketMidiNative.addListener('midiMessage', (payload) => {
          this.handleRawMidiBytes(payload.bytes, payload.deviceName || 'Android MIDI');
        });
        await PocketMidiNative.addListener('devicesChanged', () => {
          this.refreshDevices();
        });
        const res = await PocketMidiNative.initialize();
        if (res.devices?.length) {
          this.callbacks?.onDevicesUpdated(this.collectWebMidiDevices(res.devices));
        }
      } catch (err) {
        this.emitSystemLog('Android MIDI bridge error: ' + String(err));
      }
    }

    this.refreshDevices();
  }

  private attachWebMidiListeners(): void {
    if (!this.midiAccess) return;
    this.midiAccess.inputs.forEach((input) => {
      input.onmidimessage = (event: MIDIMessageEvent) => {
        if (!event.data) return;
        this.handleRawMidiBytes(Array.from(event.data), input.name || 'USB MIDI');
      };
    });
    this.refreshDevices();
  }

  private collectWebMidiDevices(extra: MidiDeviceInfo[] = []): MidiDeviceInfo[] {
    const devices: MidiDeviceInfo[] = [...extra];
    if (this.midiAccess) {
      this.midiAccess.inputs.forEach((input) => {
        devices.push({
          id: input.id,
          name: input.name || 'MIDI Input',
          manufacturer: input.manufacturer || 'Generic',
          transport: (input.name || '').toLowerCase().includes('ble') ||
            (input.name || '').toLowerCase().includes('bluetooth')
            ? 'bluetooth'
            : 'usb',
          state: input.state === 'connected' ? 'connected' : 'disconnected',
        });
      });
    }
    if (this.bleDevice?.gatt?.connected) {
      devices.push({
        id: this.bleDevice.id,
        name: this.bleDevice.name || 'Bluetooth MIDI Device',
        manufacturer: 'BLE MIDI',
        transport: 'bluetooth',
        state: 'connected',
      });
    }
    return devices;
  }

  public refreshDevices(): void {
    this.callbacks?.onDevicesUpdated(this.collectWebMidiDevices());
  }

  /**
   * Scan & connect Bluetooth LE MIDI device (Android native OR Web Bluetooth).
   */
  public async connectBluetoothMidi(): Promise<{ ok: boolean; message: string }> {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await PocketMidiNative.scanBluetoothMidi();
        if (res.devices) {
          this.callbacks?.onDevicesUpdated(this.collectWebMidiDevices(res.devices));
        }
        return { ok: true, message: 'Scanning Android Bluetooth MIDI devices...' };
      } catch (err) {
        return { ok: false, message: 'Android BLE MIDI scan failed: ' + String(err) };
      }
    }

    const navBle = (navigator as unknown as {
      bluetooth?: {
        requestDevice: (opts: { filters: Array<{ services: string[] }> }) => Promise<BluetoothDevice>;
      };
    }).bluetooth;

    if (!navBle) {
      return {
        ok: false,
        message: 'Bluetooth MIDI via Web Bluetooth is unavailable here; pair your BLE MIDI pad in OS Bluetooth settings to appear as a MIDI port.',
      };
    }

    try {
      const device = await navBle.requestDevice({
        filters: [{ services: [BLE_MIDI_SERVICE_UUID] }],
      });
      this.bleDevice = device;
      const server = await device.gatt?.connect();
      const service = await server?.getPrimaryService(BLE_MIDI_SERVICE_UUID);
      const char = await service?.getCharacteristic(BLE_MIDI_CHAR_UUID);
      if (char) {
        await char.startNotifications();
        char.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as unknown as BluetoothRemoteGATTCharacteristic;
          if (!target.value) return;
          const packets = parseBleMidiPacket(target.value);
          for (const msg of packets) {
            this.handleRawMidiBytes(msg, device.name || 'BLE MIDI');
          }
        });
      }
      this.refreshDevices();
      return { ok: true, message: `Connected to ${device.name || 'BLE MIDI'}` };
    } catch (err) {
      return { ok: false, message: 'Bluetooth MIDI connection cancelled or failed: ' + String(err) };
    }
  }

  public updateClockOutput(settings: AppSettings): void {
    if (this.clockOutTimer !== null) {
      window.clearInterval(this.clockOutTimer);
      this.clockOutTimer = null;
    }
    if (!settings.midiClockEnabled || settings.midiClockMode !== 'send') return;

    const intervalMs = 60000 / (Math.max(40, Math.min(240, settings.bpm)) * 24);
    this.clockOutTimer = window.setInterval(() => {
      this.sendRawMidi([0xf8]);
    }, intervalMs);
  }

  public sendRawMidi(bytes: number[]): void {
    if (this.midiAccess) {
      this.midiAccess.outputs.forEach((out) => {
        try {
          out.send(bytes);
        } catch {
          // ignore
        }
      });
    }
    if (Capacitor.isNativePlatform()) {
      void PocketMidiNative.sendMidi({ bytes }).catch(() => {});
    }
  }

  public handleRawMidiBytes(bytes: number[], source: string): void {
    if (!bytes.length || !this.getContextState || !this.callbacks) return;
    const { pads, padMap, settings } = this.getContextState();
    const status = bytes[0];

    // System Real-Time MIDI Clock (0xF8)
    if (status === 0xf8) {
      if (settings.midiClockEnabled && settings.midiClockMode === 'external') {
        const now = performance.now();
        this.clockTimestamps.push(now);
        if (this.clockTimestamps.length > 24) this.clockTimestamps.shift();
        if (this.clockTimestamps.length >= 12) {
          const span = this.clockTimestamps[this.clockTimestamps.length - 1] - this.clockTimestamps[0];
          const avgTickMs = span / (this.clockTimestamps.length - 1);
          const bpm = Math.round(60000 / (avgTickMs * 24));
          if (bpm >= 40 && bpm <= 240) {
            this.callbacks.onExternalClockBpm(bpm);
          }
        }
      }
      return;
    }

    const messageType = status & 0xf0;
    const channel = (status & 0x0f) + 1; // 1..16

    if (settings.midiChannel !== 0 && channel !== settings.midiChannel) {
      return;
    }

    const d1 = bytes[1] ?? 0;
    const d2 = bytes[2] ?? 0;

    if (messageType === 0x90 && d2 > 0) {
      const padIdx = resolvePadIndexForMidiNote(d1, pads, padMap, settings.useBuiltInMidiMapping);
      this.callbacks.onLog({
        id: this.logCounter++,
        timestamp: Date.now(),
        source,
        type: 'note-on',
        channel,
        note: d1,
        velocity: d2,
        mappedPadIndex: padIdx >= 0 ? padIdx : undefined,
        detail: padIdx >= 0 ? `Note ${d1} → Pad ${padIdx + 1} (vel ${d2})` : `Note ${d1} (unmapped, vel ${d2})`,
      });
      this.callbacks.onNoteOn(padIdx, d1, d2 / 127, channel, source);
      return;
    }

    if (messageType === 0x80 || (messageType === 0x90 && d2 === 0)) {
      const padIdx = resolvePadIndexForMidiNote(d1, pads, padMap, settings.useBuiltInMidiMapping);
      this.callbacks.onNoteOff(padIdx, d1, channel, source);
      return;
    }

    if (messageType === 0xb0) {
      this.callbacks.onLog({
        id: this.logCounter++,
        timestamp: Date.now(),
        source,
        type: 'cc',
        channel,
        value: d2,
        detail: `CC #${d1} = ${d2}`,
      });
      this.callbacks.onControlChange(d1, d2, channel, source);
      return;
    }

    if (messageType === 0xc0) {
      this.callbacks.onLog({
        id: this.logCounter++,
        timestamp: Date.now(),
        source,
        type: 'program-change',
        channel,
        value: d1,
        detail: `Program Change #${d1 + 1}`,
      });
      this.callbacks.onProgramChange(d1, channel, source);
    }
  }

  private emitSystemLog(detail: string): void {
    this.callbacks?.onLog({
      id: this.logCounter++,
      timestamp: Date.now(),
      source: 'System',
      type: 'system',
      channel: 0,
      detail,
    });
  }
}

export const midiEngine = new PocketMidiEngine();

interface BluetoothDevice {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<BluetoothRemoteGATTServer>;
  };
}
interface BluetoothRemoteGATTServer {
  getPrimaryService: (uuid: string) => Promise<BluetoothRemoteGATTService>;
}
interface BluetoothRemoteGATTService {
  getCharacteristic: (uuid: string) => Promise<BluetoothRemoteGATTCharacteristic>;
}
interface BluetoothRemoteGATTCharacteristic {
  value?: DataView;
  startNotifications: () => Promise<void>;
  addEventListener: (type: string, listener: (ev: Event) => void) => void;
}
