import { AppSettings, ProjectData, SampleAsset } from '../types/studio';

const DB_NAME = 'pocketpass_studio_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_SAMPLES = 'samples';
const STORE_META = 'meta';

export const DEFAULT_SETTINGS: AppSettings = {
  // General
  oneShotEnabled: true,
  defaultHoldToRecord: false,
  countIn: false,
  countInBars: 1,
  pitchKnobMode: 'semitones',
  importAutoNormalize: true,
  exclusiveLoopMode: true,

  // Audio
  pocketOperatorSyncOut: false,
  metronomeEnabled: false,
  metronomeVolume: 0.7,
  bpm: 120,
  stereoInput: false,
  useOpenSL: true,
  ioSyncEnabled: false,
  ioSyncLatencyMs: 0,
  autoTrim: false,

  // MIDI
  bluetoothMidiEnabled: true,
  midiChannel: 0, // Omni
  useBuiltInMidiMapping: true,
  midiCanSelectPads: true,
  midiCanRecordPads: true,
  midiSnapToScale: false,
  scaleRoot: 0,
  scaleType: 'chromatic',
  midiClockEnabled: false,
  midiClockMode: 'internal',
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SAMPLES)) {
        db.createObjectStore(STORE_SAMPLES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProjectToDb(project: ProjectData): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    tx.objectStore(STORE_PROJECTS).put({ ...project, updatedAt: Date.now() });
    tx.objectStore(STORE_META).put({ key: 'lastProjectId', value: project.id });
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // Fallback if IndexedDB is blocked
    localStorage.setItem(`pocketpass_proj_${project.id}`, JSON.stringify(project));
    localStorage.setItem('pocketpass_last_proj_id', project.id);
  }
}

export async function listProjectsFromDb(): Promise<ProjectData[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    return await new Promise((res, rej) => {
      req.onsuccess = () => res((req.result as ProjectData[]).sort((a, b) => b.updatedAt - a.updatedAt));
      req.onerror = () => rej(req.error);
    });
  } catch {
    return [];
  }
}

export async function getLastProjectId(): Promise<string | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get('lastProjectId');
    return await new Promise((res) => {
      req.onsuccess = () => res(req.result?.value ?? null);
      req.onerror = () => res(null);
    });
  } catch {
    return localStorage.getItem('pocketpass_last_proj_id');
  }
}

export async function deleteProjectFromDb(projectId: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(projectId);
  } catch {
    localStorage.removeItem(`pocketpass_proj_${projectId}`);
  }
}

export async function saveSampleAssetToDb(asset: SampleAsset): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SAMPLES, 'readwrite');
    tx.objectStore(STORE_SAMPLES).put(asset);
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // Ignore storage quota fallback
  }
}

export async function loadAllCustomSamplesFromDb(): Promise<Record<string, SampleAsset>> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SAMPLES, 'readonly');
    const req = tx.objectStore(STORE_SAMPLES).getAll();
    const list = await new Promise<SampleAsset[]>((res, rej) => {
      req.onsuccess = () => res(req.result as SampleAsset[]);
      req.onerror = () => rej(req.error);
    });
    const map: Record<string, SampleAsset> = {};
    for (const item of list) {
      map[item.id] = item;
    }
    return map;
  } catch {
    return {};
  }
}

export async function saveSettingsToDb(settings: AppSettings): Promise<void> {
  localStorage.setItem('pocketpass_settings', JSON.stringify(settings));
}

export function loadSettingsFromStorage(): AppSettings {
  try {
    const raw = localStorage.getItem('pocketpass_settings');
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface PortableProjectBundle {
  format: 'pocketpass-project-v1';
  exportedAt: number;
  project: ProjectData;
  customSamples: Record<string, SampleAsset>;
}

export function createPortableBundle(
  project: ProjectData,
  allSamples: Record<string, SampleAsset>,
): PortableProjectBundle {
  const referencedIds = new Set<string>();
  for (const kit of project.kits) {
    for (const patch of kit.patches) {
      for (const pad of patch.pads) {
        referencedIds.add(pad.sampleId);
      }
    }
  }

  const customSamples: Record<string, SampleAsset> = {};
  for (const id of referencedIds) {
    const sample = allSamples[id];
    if (sample && !id.startsWith('builtin-')) {
      customSamples[id] = sample;
    }
  }

  return {
    format: 'pocketpass-project-v1',
    exportedAt: Date.now(),
    project,
    customSamples,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
