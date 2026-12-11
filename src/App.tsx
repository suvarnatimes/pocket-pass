import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dspEngine } from './audio/dspEngine';
import {
  buildFactorySampleAssets,
  createDefaultProject,
  createEmptyPatch,
  createFactoryKits,
} from './audio/soundFactory';
import {
  arrayBufferToBase64,
  audioBufferToWavArrayBuffer,
  cropAndNormalizeAudioBuffer,
  decodeMediaFileToAudioBuffer,
  detectAutoTrimRange,
  extractPeaksFromAudioBuffer,
} from './audio/wavUtils';
import { KitPatchStrip } from './components/KitPatchStrip';
import { MixerView } from './components/MixerView';
import { ProjectModal, RecordingsModal } from './components/Modals';
import { PadGrid } from './components/PadGrid';
import { PerformanceKnobs } from './components/PerformanceKnobs';
import { SettingsView } from './components/SettingsView';
import { SoundEditor } from './components/SoundEditor';
import { ActiveTab, TopBar } from './components/TopBar';
import { midiEngine } from './midi/midiEngine';
import {
  createPortableBundle,
  deleteProjectFromDb,
  downloadBlob,
  getLastProjectId,
  listProjectsFromDb,
  loadAllCustomSamplesFromDb,
  loadSettingsFromStorage,
  PortableProjectBundle,
  saveProjectToDb,
  saveSampleAssetToDb,
  saveSettingsToDb,
} from './storage/projectStore';
import {
  AppSettings,
  DEFAULT_EQ_BANDS,
  GlobalKnobTargets,
  MidiDeviceInfo,
  MidiLogEntry,
  PAD_MAPS,
  PadConfig,
  PadMapId,
  ProjectData,
  RecordedTake,
  SampleAsset,
} from './types/studio';

const KEY_TO_PAD: Record<string, number> = {
  '1': 0,
  '2': 1,
  '3': 2,
  '4': 3,
  '5': 4,
  '6': 5,
  '7': 6,
  '8': 7,
  q: 8,
  w: 9,
  e: 10,
  r: 11,
  a: 12,
  s: 13,
  d: 14,
  f: 15,
};

export function App() {
  const [project, setProject] = useState<ProjectData>(() => createDefaultProject());
  const [savedProjects, setSavedProjects] = useState<ProjectData[]>([]);
  const [samples, setSamples] = useState<Record<string, SampleAsset>>(() =>
    buildFactorySampleAssets(),
  );
  const [settings, setSettings] = useState<AppSettings>(() => loadSettingsFromStorage());
  const [activeTab, setActiveTab] = useState<ActiveTab>('pads');
  const [selectedPadIndex, setSelectedPadIndex] = useState<number>(0);
  const [knobTargets, setKnobTargets] = useState<GlobalKnobTargets>({
    volumeToAll: false,
    pitchToAll: false,
    panToAll: false,
  });

  const [hitTimestamps, setHitTimestamps] = useState<Record<number, number>>({});
  const [loopingPadIndices, setLoopingPadIndices] = useState<Set<number>>(new Set());
  const [midiDevices, setMidiDevices] = useState<MidiDeviceInfo[]>([]);
  const [midiLogs, setMidiLogs] = useState<MidiLogEntry[]>([]);
  const [midiPulse, setMidiPulse] = useState(false);
  const [isMidiLearning, setIsMidiLearning] = useState(false);
  const [beatStep, setBeatStep] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
  const [countInRemaining, setCountInRemaining] = useState<number | null>(null);
  const [recordings, setRecordings] = useState<RecordedTake[]>([]);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [showRecordingsModal, setShowRecordingsModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const recStartTimeRef = useRef<number>(0);
  const recMidiEventsRef = useRef<RecordedTake['midiEvents']>([]);
  const countInTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const activeKit = project.kits[project.activeKitIndex] ?? project.kits[0];
  const activePatch =
    activeKit.patches[activeKit.activePatchIndex] ?? activeKit.patches[0];
  const activePads = activePatch.pads;
  const selectedPad = activePads[selectedPadIndex] ?? activePads[0];

  // Keep refs to latest state for zero-latency MIDI callback without re-registering listeners
  const stateRef = useRef({
    project,
    activeKit,
    activePatch,
    activePads,
    samples,
    settings,
    isRecording,
    isMidiLearning,
    selectedPadIndex,
  });
  stateRef.current = {
    project,
    activeKit,
    activePatch,
    activePads,
    samples,
    settings,
    isRecording,
    isMidiLearning,
    selectedPadIndex,
  };

  // Load persisted projects & custom samples on startup
  useEffect(() => {
    let mounted = true;
    (async () => {
      const custom = await loadAllCustomSamplesFromDb();
      if (mounted && Object.keys(custom).length > 0) {
        setSamples((prev) => ({ ...prev, ...custom }));
      }
      const list = await listProjectsFromDb();
      if (!mounted) return;
      if (list.length > 0) {
        setSavedProjects(list);
        const lastId = await getLastProjectId();
        const found = list.find((p) => p.id === lastId) ?? list[0];
        setProject(found);
      } else {
        const def = createDefaultProject();
        await saveProjectToDb(def);
        if (mounted) {
          setProject(def);
          setSavedProjects([def]);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Preload active patch samples whenever kit/patch/samples changes
  useEffect(() => {
    const ids = activePads.map((p) => p.sampleId);
    void dspEngine.preloadSamples(samples, ids);
  }, [activePads, samples]);

  // Keep master volume & metronome synced
  useEffect(() => {
    dspEngine.setMasterVolume(project.masterVolume);
  }, [project.masterVolume]);

  useEffect(() => {
    dspEngine.updateMetronome(settings, (b) => setBeatStep(b));
    midiEngine.updateClockOutput(settings);
    void saveSettingsToDb(settings);
  }, [settings]);

  const refreshLoopingIndicators = useCallback(() => {
    const next = new Set<number>();
    const pads = stateRef.current.activePads;
    for (let i = 0; i < pads.length; i++) {
      if (dspEngine.isPadLooping(i)) next.add(i);
    }
    setLoopingPadIndices(next);
  }, []);

  const triggerPadByIndex = useCallback(
    (padIndex: number, velocity = 1.0, fromMidi = false, rawMidiNote?: number) => {
      const s = stateRef.current;
      const pad = s.activePads[padIndex];
      if (!pad) return;

      dspEngine.triggerPad(
        pad,
        s.activePads,
        s.samples,
        s.settings,
        s.project.mixerEnabled,
        velocity,
      );

      setHitTimestamps((prev) => ({ ...prev, [padIndex]: Date.now() }));
      window.setTimeout(refreshLoopingIndicators, 20);

      if (fromMidi && s.settings.midiCanSelectPads) {
        setSelectedPadIndex(padIndex);
      }

      if (s.isRecording && (!fromMidi || s.settings.midiCanRecordPads)) {
        recMidiEventsRef.current.push({
          timeMs: Math.round(performance.now() - recStartTimeRef.current),
          padIndex,
          midiNote: rawMidiNote ?? pad.midiNote,
          velocity: Math.round(velocity * 127),
        });
      }
    },
    [refreshLoopingIndicators],
  );

  const releasePadByIndex = useCallback((padIndex: number) => {
    dspEngine.releasePadIfGated(padIndex, stateRef.current.settings);
  }, []);

  const updatePadsInActivePatch = useCallback(
    (updater: (pads: PadConfig[]) => PadConfig[]) => {
      setProject((prev) => {
        const kits = prev.kits.map((kit, kIdx) => {
          if (kIdx !== prev.activeKitIndex) return kit;
          const patches = kit.patches.map((patch, pIdx) => {
            if (pIdx !== kit.activePatchIndex) return patch;
            return { ...patch, pads: updater(patch.pads) };
          });
          return { ...kit, patches };
        });
        return { ...prev, kits, updatedAt: Date.now() };
      });
    },
    [],
  );

  const updateSinglePad = useCallback(
    (padIndex: number, partial: Partial<PadConfig>) => {
      updatePadsInActivePatch((pads) => {
        const nextPads = pads.map((p, i) => (i === padIndex ? { ...p, ...partial } : p));
        const anySolo = nextPads.some((p) => p.solo);
        const updated = nextPads[padIndex];
        if (updated) {
          dspEngine.syncPadParams(updated, stateRef.current.project.mixerEnabled, anySolo);
        }
        return nextPads;
      });

      // Exclusive loop stops others when user selects/sets loop mode
      if (partial.playbackMode === 'loop' && stateRef.current.settings.exclusiveLoopMode) {
        dspEngine.stopLoopingPadsExcept(padIndex);
        window.setTimeout(refreshLoopingIndicators, 20);
      }
    },
    [refreshLoopingIndicators, updatePadsInActivePatch],
  );

  // Initialize MIDI Engine once
  useEffect(() => {
    void midiEngine.init(
      {
        onNoteOn: (padIdx, note, vel) => {
          setMidiPulse(true);
          window.setTimeout(() => setMidiPulse(false), 90);

          if (stateRef.current.isMidiLearning) {
            const targetIdx = stateRef.current.selectedPadIndex;
            updateSinglePad(targetIdx, { midiNote: note });
            setIsMidiLearning(false);
            showToast(`Pad ${targetIdx + 1} learned MIDI Note ${note}`);
            return;
          }

          if (padIdx >= 0) {
            triggerPadByIndex(padIdx, vel, true, note);
          }
        },
        onNoteOff: (padIdx) => {
          if (padIdx >= 0) releasePadByIndex(padIdx);
        },
        onProgramChange: (program) => {
          setProject((prev) => {
            if (program < prev.kits.length) {
              return { ...prev, activeKitIndex: program };
            }
            return prev;
          });
        },
        onControlChange: (cc, value) => {
          if (cc === 7) {
            setProject((prev) => ({ ...prev, masterVolume: (value / 127) * 1.2 }));
          }
        },
        onExternalClockBpm: (bpm) => {
          setSettings((prev) => (prev.bpm === bpm ? prev : { ...prev, bpm }));
        },
        onLog: (entry) => {
          setMidiLogs((prev) => [entry, ...prev].slice(0, 60));
        },
        onDevicesUpdated: (devices) => {
          setMidiDevices(devices);
        },
      },
      () => ({
        pads: stateRef.current.activePads,
        padMap: stateRef.current.activePatch.padMap,
        settings: stateRef.current.settings,
      }),
    );
  }, [releasePadByIndex, showToast, triggerPadByIndex, updateSinglePad]);

  // Step kits smoothly with fast gesture or arrow keys
  const handleStepKit = useCallback((delta: number) => {
    setProject((prev) => {
      const len = prev.kits.length;
      if (len === 0) return prev;
      const nextIdx = (prev.activeKitIndex + delta + len) % len;
      return { ...prev, activeKitIndex: nextIdx };
    });
  }, []);

  // Keyboard shortcuts for desktop live playing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.repeat) return;

      if (e.code === 'Space') {
        e.preventDefault();
        dspEngine.stopAll();
        refreshLoopingIndicators();
        return;
      }
      if (e.key === 'ArrowRight') {
        handleStepKit(1);
        return;
      }
      if (e.key === 'ArrowLeft') {
        handleStepKit(-1);
        return;
      }

      const padIdx = KEY_TO_PAD[e.key.toLowerCase()];
      if (padIdx !== undefined && padIdx < stateRef.current.activePads.length) {
        setSelectedPadIndex(padIdx);
        triggerPadByIndex(padIdx, 1.0);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const padIdx = KEY_TO_PAD[e.key.toLowerCase()];
      if (padIdx !== undefined) {
        releasePadByIndex(padIdx);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleStepKit, refreshLoopingIndicators, releasePadByIndex, triggerPadByIndex]);

  // Knob Handlers (respecting Volume to All / Pitch to All / Pan to All)
  const handleKnobVolume = (val: number) => {
    updatePadsInActivePatch((pads) => {
      const next = pads.map((p, i) =>
        knobTargets.volumeToAll || i === selectedPadIndex ? { ...p, volume: val } : p,
      );
      const anySolo = next.some((p) => p.solo);
      next.forEach((p) => dspEngine.syncPadParams(p, project.mixerEnabled, anySolo));
      return next;
    });
  };

  const handleKnobPitch = (val: number) => {
    updatePadsInActivePatch((pads) =>
      pads.map((p, i) =>
        knobTargets.pitchToAll || i === selectedPadIndex ? { ...p, pitch: val } : p,
      ),
    );
  };

  const handleKnobPan = (val: number) => {
    updatePadsInActivePatch((pads) => {
      const next = pads.map((p, i) =>
        knobTargets.panToAll || i === selectedPadIndex ? { ...p, pan: val } : p,
      );
      const anySolo = next.some((p) => p.solo);
      next.forEach((p) => dspEngine.syncPadParams(p, project.mixerEnabled, anySolo));
      return next;
    });
  };

  const handleResetEQ = (padIdx: number) => {
    updateSinglePad(padIdx, { eqBands: DEFAULT_EQ_BANDS(), eqEnabled: true });
    showToast(`Pad ${padIdx + 1} EQ reset to flat`);
  };

  // Switch between 8-Pad / 12-Pad / 16-Pad map
  const handleChangeMap = (mapId: PadMapId) => {
    const def = PAD_MAPS[mapId];
    const factory = createFactoryKits(mapId);
    const fallbackKit = factory[project.activeKitIndex] ?? factory[0];
    const fallbackPads = fallbackKit.patches[activeKit.activePatchIndex]?.pads ?? fallbackKit.patches[0].pads;

    setProject((prev) => {
      const kits = prev.kits.map((kit, kIdx) => {
        if (kIdx !== prev.activeKitIndex) return kit;
        const patches = kit.patches.map((patch, pIdx) => {
          if (pIdx !== kit.activePatchIndex) return patch;
          const nextPads: PadConfig[] = [];
          for (let i = 0; i < def.padCount; i++) {
            const existing = patch.pads[i];
            if (existing) {
              nextPads.push({
                ...existing,
                index: i,
                midiNote: def.baseMidiNote + i,
              });
            } else {
              nextPads.push({
                ...fallbackPads[i % fallbackPads.length],
                index: i,
                id: `pad-${i}-${Date.now()}`,
                midiNote: def.baseMidiNote + i,
              });
            }
          }
          return { ...patch, padMap: mapId, pads: nextPads };
        });
        return { ...kit, patches };
      });
      return { ...prev, kits };
    });

    if (selectedPadIndex >= def.padCount) setSelectedPadIndex(0);
    showToast(`Switched to ${def.name} (MIDI ${def.baseMidiNote}–${def.baseMidiNote + def.padCount - 1})`);
  };

  // Import Audio or Video into selected pad
  const handleImportFileToPad = async (file: File, isVideo: boolean, padIdx = selectedPadIndex) => {
    try {
      const ctx = await dspEngine.ensureContext(settings.useOpenSL);
      showToast(`Decoding ${isVideo ? 'video audio' : 'audio'}: ${file.name}...`);
      let decoded = await decodeMediaFileToAudioBuffer(file, ctx);

      // Apply Auto-Trim and/or Auto-Normalize based on settings
      const rawChannels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        rawChannels.push(decoded.getChannelData(c));
      }

      let trimStart = 0;
      let trimEnd = 1;
      if (settings.autoTrim) {
        const range = detectAutoTrimRange(rawChannels);
        trimStart = range.trimStart;
        trimEnd = range.trimEnd;
      }

      if (settings.autoTrim || settings.importAutoNormalize) {
        decoded = cropAndNormalizeAudioBuffer(
          ctx,
          decoded,
          trimStart,
          trimEnd,
          settings.importAutoNormalize,
        );
      }

      const wavBuf = audioBufferToWavArrayBuffer(decoded);
      const sampleId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanName = file.name.replace(/\.[^/.]+$/, '');

      const asset: SampleAsset = {
        id: sampleId,
        name: cleanName,
        mimeType: 'audio/wav',
        sampleRate: decoded.sampleRate,
        duration: decoded.duration,
        channels: decoded.numberOfChannels,
        wavBase64: arrayBufferToBase64(wavBuf),
        peaks: extractPeaksFromAudioBuffer(decoded, 128),
      };

      dspEngine.cacheAudioBufferDirect(sampleId, decoded);
      await saveSampleAssetToDb(asset);
      setSamples((prev) => ({ ...prev, [sampleId]: asset }));

      updateSinglePad(padIdx, {
        name: cleanName.slice(0, 18),
        sampleId,
        sampleName: file.name,
        sourceType: isVideo ? 'video' : 'audio',
        trimStart: 0,
        trimEnd: 1,
      });

      showToast(`Loaded "${cleanName}" onto Pad ${padIdx + 1}`);
    } catch (err) {
      showToast(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Crop & Normalize current pad sample permanently into new WAV asset
  const handleCropNormalizePad = async () => {
    const pad = selectedPad;
    const ctx = await dspEngine.ensureContext(settings.useOpenSL);
    let buf = dspEngine.getCachedBuffer(pad.sampleId);
    if (!buf && samples[pad.sampleId]) {
      buf = await dspEngine.decodeAndCacheSample(samples[pad.sampleId]);
    }
    if (!buf) return;

    const cropped = cropAndNormalizeAudioBuffer(ctx, buf, pad.trimStart, pad.trimEnd, true);
    const wavBuf = audioBufferToWavArrayBuffer(cropped);
    const newId = `edited-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const asset: SampleAsset = {
      id: newId,
      name: `${pad.name} (Edit)`,
      mimeType: 'audio/wav',
      sampleRate: cropped.sampleRate,
      duration: cropped.duration,
      channels: cropped.numberOfChannels,
      wavBase64: arrayBufferToBase64(wavBuf),
      peaks: extractPeaksFromAudioBuffer(cropped, 128),
    };

    dspEngine.cacheAudioBufferDirect(newId, cropped);
    await saveSampleAssetToDb(asset);
    setSamples((prev) => ({ ...prev, [newId]: asset }));
    updateSinglePad(pad.index, {
      sampleId: newId,
      sampleName: `${pad.name}_edited.wav`,
      trimStart: 0,
      trimEnd: 1,
    });
  };

  const handleAutoTrimPad = async () => {
    const pad = selectedPad;
    let buf = dspEngine.getCachedBuffer(pad.sampleId);
    if (!buf && samples[pad.sampleId]) {
      buf = await dspEngine.decodeAndCacheSample(samples[pad.sampleId]);
    }
    if (!buf) return;
    const ch: Float32Array[] = [];
    for (let i = 0; i < buf.numberOfChannels; i++) ch.push(buf.getChannelData(i));
    const { trimStart, trimEnd } = detectAutoTrimRange(ch);
    updateSinglePad(pad.index, { trimStart, trimEnd });
  };

  // Recording with optional Count-In & Hold-to-Record
  const beginRecordingActual = async () => {
    recStartTimeRef.current = performance.now();
    recMidiEventsRef.current = [];
    await dspEngine.startLiveRecording();
    setIsRecording(true);
  };

  const finishRecordingActual = () => {
    if (!isRecording) return;
    const { wavBlob, durationSec } = dspEngine.stopLiveRecording();
    setIsRecording(false);
    const take: RecordedTake = {
      id: `take-${Date.now()}`,
      name: `Live Take ${recordings.length + 1}`,
      createdAt: Date.now(),
      durationSec,
      wavBlob,
      wavUrl: URL.createObjectURL(wavBlob),
      midiEvents: [...recMidiEventsRef.current],
    };
    setRecordings((prev) => [take, ...prev]);
    setShowRecordingsModal(true);
    showToast(`Recorded ${durationSec.toFixed(1)}s live take!`);
  };

  const startRecordingFlow = async () => {
    if (isRecording || countInRemaining !== null) return;
    const ctx = await dspEngine.ensureContext(settings.useOpenSL);

    if (!settings.countIn) {
      await beginRecordingActual();
      return;
    }

    const totalBeats = settings.countInBars * 4;
    const beatMs = (60 / settings.bpm) * 1000;
    let remaining = totalBeats;
    setCountInRemaining(remaining);
    dspEngine.playClickAt(ctx.currentTime, 1320, 0.4);

    countInTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countInTimerRef.current) clearInterval(countInTimerRef.current);
        countInTimerRef.current = null;
        setCountInRemaining(null);
        void beginRecordingActual();
      } else {
        setCountInRemaining(remaining);
        dspEngine.playClickAt(ctx.currentTime, remaining % 4 === 0 ? 1320 : 880, 0.35);
      }
    }, beatMs);
  };

  const cancelOrStopRecording = () => {
    if (countInTimerRef.current) {
      clearInterval(countInTimerRef.current);
      countInTimerRef.current = null;
      setCountInRemaining(null);
      return;
    }
    if (isRecording) {
      finishRecordingActual();
    }
  };

  const handleAssignTakeToPad = async (take: RecordedTake, padIdx: number) => {
    const file = new File([take.wavBlob], `${take.name}.wav`, { type: 'audio/wav' });
    await handleImportFileToPad(file, false, padIdx);
    updateSinglePad(padIdx, { playbackMode: 'loop', sourceType: 'recorded' });
  };

  // Settings update + Stereo Input side effect
  const handleUpdateSettings = (partial: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      if (partial.stereoInput !== undefined && partial.stereoInput !== prev.stereoInput) {
        void dspEngine.setStereoInputMonitoring(partial.stereoInput).then((ok) => {
          if (partial.stereoInput && !ok) {
            showToast('Microphone / Stereo input permission denied or unavailable');
          }
        });
      }
      return next;
    });
  };

  // Save / Save As / Load / Export / Import
  const handleSaveCurrentProject = async () => {
    await saveProjectToDb(project);
    const list = await listProjectsFromDb();
    setSavedProjects(list);
    showToast(`Saved "${project.name}"`);
  };

  const handleSaveAsProject = async (newName: string) => {
    const clone: ProjectData = {
      ...JSON.parse(JSON.stringify(project)),
      id: `proj-${Date.now()}`,
      name: newName,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveProjectToDb(clone);
    setProject(clone);
    setSavedProjects(await listProjectsFromDb());
    showToast(`Saved As "${newName}"`);
  };

  const handleExportProjectBundle = () => {
    const bundle = createPortableBundle(project, samples);
    const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
    downloadBlob(blob, `${project.name.replace(/\s+/g, '_')}.pocketpass.json`);
    showToast('Exported portable project bundle (.pocketpass.json)');
  };

  const handleImportProjectBundle = async (file: File) => {
    try {
      const text = await file.text();
      const bundle = JSON.parse(text) as PortableProjectBundle;
      if (bundle.format !== 'pocketpass-project-v1' || !bundle.project) {
        throw new Error('Invalid PocketPass project bundle');
      }
      for (const asset of Object.values(bundle.customSamples || {})) {
        await saveSampleAssetToDb(asset);
      }
      setSamples((prev) => ({ ...prev, ...bundle.customSamples }));
      const importedProj: ProjectData = {
        ...bundle.project,
        id: `proj-${Date.now()}`,
        updatedAt: Date.now(),
      };
      await saveProjectToDb(importedProj);
      setProject(importedProj);
      setSavedProjects(await listProjectsFromDb());
      showToast(`Imported project "${importedProj.name}"`);
    } catch (err) {
      showToast(`Import error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCreateNewKit = () => {
    const mapId = activePatch.padMap;
    const patches = Array.from({ length: 8 }, (_, idx) =>
      createEmptyPatch(`Patch ${idx + 1}`, mapId),
    );
    const newKit = {
      id: `kit-${Date.now()}`,
      name: `Custom Kit ${project.kits.length + 1}`,
      category: 'User Custom',
      accentColor: '#06b6d4',
      activePatchIndex: 0,
      patches,
    };
    setProject((prev) => ({
      ...prev,
      kits: [...prev.kits, newKit],
      activeKitIndex: prev.kits.length,
    }));
    showToast(`Created ${newKit.name} with 8 patches`);
  };

  const handleClonePatch = () => {
    const nextIdx = (activeKit.activePatchIndex + 1) % activeKit.patches.length;
    const cloned = createEmptyPatch(
      `${activePatch.name} (Clone)`,
      activePatch.padMap,
      activePatch.pads,
    );
    setProject((prev) => ({
      ...prev,
      kits: prev.kits.map((k, kIdx) => {
        if (kIdx !== prev.activeKitIndex) return k;
        const patches = k.patches.map((p, pIdx) => (pIdx === nextIdx ? cloned : p));
        return { ...k, patches, activePatchIndex: nextIdx };
      }),
    }));
    showToast(`Cloned current patch to P${nextIdx + 1}`);
  };

  const selectedSampleAsset = useMemo(
    () => samples[selectedPad.sampleId],
    [samples, selectedPad.sampleId],
  );

  return (
    <div className="app-shell">
      <TopBar
        projectName={project.name}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        isRecording={isRecording}
        holdToRecordActive={settings.defaultHoldToRecord}
        countInRemaining={countInRemaining}
        onToggleRecord={() => {
          if (isRecording || countInRemaining !== null) cancelOrStopRecording();
          else void startRecordingFlow();
        }}
        onHoldRecordStart={() => void startRecordingFlow()}
        onHoldRecordEnd={() => cancelOrStopRecording()}
        onStopAll={() => {
          dspEngine.stopAll();
          refreshLoopingIndicators();
        }}
        onSaveProject={() => void handleSaveCurrentProject()}
        onOpenProjectModal={() => setShowProjectModal(true)}
        onOpenRecordingsModal={() => setShowRecordingsModal(true)}
        recordingsCount={recordings.length}
        midiDeviceCount={midiDevices.length}
        midiPulse={midiPulse}
        beatStep={beatStep}
      />

      <KitPatchStrip
        kits={project.kits}
        activeKitIndex={project.activeKitIndex}
        onSelectKit={(idx) => setProject((prev) => ({ ...prev, activeKitIndex: idx }))}
        onStepKit={handleStepKit}
        onCreateKit={handleCreateNewKit}
        onSelectPatch={(pIdx) =>
          setProject((prev) => ({
            ...prev,
            kits: prev.kits.map((k, idx) =>
              idx === prev.activeKitIndex ? { ...k, activePatchIndex: pIdx } : k,
            ),
          }))
        }
        onDuplicatePatch={handleClonePatch}
        currentMap={activePatch.padMap}
        onChangeMap={handleChangeMap}
      />

      {activeTab === 'pads' && (
        <main className="stage-layout">
          <PadGrid
            pads={activePads}
            padMap={activePatch.padMap}
            selectedPadIndex={selectedPadIndex}
            hitTimestamps={hitTimestamps}
            loopingPadIndices={loopingPadIndices}
            onTriggerPad={(idx, vel) => triggerPadByIndex(idx, vel)}
            onReleasePad={(idx) => releasePadByIndex(idx)}
            onSelectPad={(idx) => {
              setSelectedPadIndex(idx);
              if (settings.exclusiveLoopMode) {
                dspEngine.stopLoopingPadsExcept(idx);
                window.setTimeout(refreshLoopingIndicators, 20);
              }
            }}
            onOpenPadEditor={(idx) => {
              setSelectedPadIndex(idx);
              setActiveTab('editor');
            }}
            onStepKit={handleStepKit}
          />

          <PerformanceKnobs
            pad={selectedPad}
            targets={knobTargets}
            settings={settings}
            mixerEnabled={project.mixerEnabled}
            onChangeTargets={setKnobTargets}
            onUpdateVolume={handleKnobVolume}
            onUpdatePitch={handleKnobPitch}
            onUpdatePan={handleKnobPan}
            onUpdateReverb={(rev) => updateSinglePad(selectedPadIndex, { reverbSend: rev })}
            onUpdatePad={(partial) => updateSinglePad(selectedPadIndex, partial)}
            onToggleMixerEnabled={() =>
              setProject((prev) => ({ ...prev, mixerEnabled: !prev.mixerEnabled }))
            }
            onResetEQ={() => handleResetEQ(selectedPadIndex)}
            onImportAudioFile={(file, isVid) => void handleImportFileToPad(file, isVid)}
            onOpenFullEditor={() => setActiveTab('editor')}
          />
        </main>
      )}

      {activeTab === 'mixer' && (
        <MixerView
          pads={activePads}
          masterVolume={project.masterVolume}
          mixerEnabled={project.mixerEnabled}
          onUpdateMasterVolume={(v) => setProject((prev) => ({ ...prev, masterVolume: v }))}
          onToggleMixerEnabled={() =>
            setProject((prev) => ({ ...prev, mixerEnabled: !prev.mixerEnabled }))
          }
          onUpdatePadAt={updateSinglePad}
          onResetPadEQ={handleResetEQ}
          onTriggerPad={(idx) => triggerPadByIndex(idx, 1.0)}
        />
      )}

      {activeTab === 'editor' && (
        <SoundEditor
          pad={selectedPad}
          allPads={activePads}
          sampleAsset={selectedSampleAsset}
          mixerEnabled={project.mixerEnabled}
          isMidiLearning={isMidiLearning}
          onSelectPad={(idx) => setSelectedPadIndex(idx)}
          onUpdatePad={(partial) => updateSinglePad(selectedPadIndex, partial)}
          onResetEQ={() => handleResetEQ(selectedPadIndex)}
          onToggleMixerEnabled={() =>
            setProject((prev) => ({ ...prev, mixerEnabled: !prev.mixerEnabled }))
          }
          onPreviewPad={() => triggerPadByIndex(selectedPadIndex, 1.0)}
          onImportFile={(file, isVid) => void handleImportFileToPad(file, isVid)}
          onAutoTrimSample={() => void handleAutoTrimPad()}
          onNormalizeAndCropSample={() => void handleCropNormalizePad()}
          onExportSampleWav={() => {
            const blob = dspEngine.exportPadWavBlob(selectedPad.sampleId);
            if (blob) downloadBlob(blob, `${selectedPad.name.replace(/\s+/g, '_')}.wav`);
            else showToast('Trigger pad once first to render WAV export');
          }}
          onToggleMidiLearn={() => setIsMidiLearning((prev) => !prev)}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          midiDevices={midiDevices}
          midiLogs={midiLogs}
          onRefreshMidi={() => midiEngine.refreshDevices()}
          onConnectBluetoothMidi={() => midiEngine.connectBluetoothMidi()}
          onSimulateMidiNote={(note) => {
            midiEngine.handleRawMidiBytes([0x90, note, 118], 'Octapad Simulator');
          }}
        />
      )}

      <ProjectModal
        isOpen={showProjectModal}
        currentProject={project}
        savedProjects={savedProjects}
        onClose={() => setShowProjectModal(false)}
        onSaveCurrent={() => void handleSaveCurrentProject()}
        onSaveAs={(name) => void handleSaveAsProject(name)}
        onLoadProject={(proj) => {
          setProject(proj);
          setSelectedPadIndex(0);
          showToast(`Loaded "${proj.name}"`);
        }}
        onDeleteProject={(id) => {
          void deleteProjectFromDb(id).then(async () => {
            setSavedProjects(await listProjectsFromDb());
          });
        }}
        onCreateNewProject={(name) => {
          const proj = { ...createDefaultProject(), name };
          void saveProjectToDb(proj).then(async () => {
            setProject(proj);
            setSavedProjects(await listProjectsFromDb());
            showToast(`Created "${name}"`);
          });
        }}
        onExportBundle={handleExportProjectBundle}
        onImportBundle={(file) => void handleImportProjectBundle(file)}
        onRenameKit={(kIdx, name) =>
          setProject((prev) => ({
            ...prev,
            kits: prev.kits.map((k, i) => (i === kIdx ? { ...k, name } : k)),
          }))
        }
        onDeleteKit={(kIdx) =>
          setProject((prev) => {
            const nextKits = prev.kits.filter((_, i) => i !== kIdx);
            return {
              ...prev,
              kits: nextKits,
              activeKitIndex: Math.min(prev.activeKitIndex, nextKits.length - 1),
            };
          })
        }
      />

      <RecordingsModal
        isOpen={showRecordingsModal}
        recordings={recordings}
        pads={activePads}
        onClose={() => setShowRecordingsModal(false)}
        onAssignTakeToPad={(take, idx) => void handleAssignTakeToPad(take, idx)}
        onDeleteTake={(id) => setRecordings((prev) => prev.filter((r) => r.id !== id))}
      />

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 18,
            right: 18,
            background: '#0f172a',
            border: '1px solid #06b6d4',
            color: '#f8fafc',
            padding: '10px 14px',
            borderRadius: 10,
            fontSize: 12,
            fontWeight: 700,
            boxShadow: '0 8px 28px rgba(0,0,0,0.5)',
            zIndex: 200,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
