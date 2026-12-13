import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileUp, Info, Square as SquareIcon } from 'lucide-react';
import {
  AnnotationItem,
  BadgeItem,
  BoardBackground,
  CameraTransform,
  ClickRipple,
  CurtainState,
  ImageItem,
  LaserTrailPoint,
  LessonPage,
  LowerThirdConfig,
  PdfLayoutMode,
  Point,
  RecordedClip,
  RecordingSettings,
  RESOLUTION_SPECS,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  ShapeItem,
  StickyNoteItem,
  StrokeItem,
  TextItem,
  ThemePref,
  ToolStyle,
  ToolType,
} from './types';
import { TopBar, RecState } from './components/TopBar';
import { LeftToolbar } from './components/LeftToolbar';
import { PropertiesBar } from './components/PropertiesBar';
import { DropPlacement, PageSidebar } from './components/PageSidebar';
import { DrawerTab, PresenterDrawer } from './components/PresenterDrawer';
import { RecordingSettingsModal } from './components/RecordingSettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import {
  LoadedPdf,
  getCachedPageCanvas,
  loadPdfBytes,
  loadPdfFile,
  pageSize,
  prefetchPages,
  renderPdfPageToCanvas,
  renderPdfThumbnail,
} from './utils/pdfEngine';
import { renderStudioFrame, StageMedia } from './utils/canvasRenderer';
import { ResizeHandle, findTopmostHit, getItemBounds, hitTestResizeHandle, moveItem, resizeItem } from './utils/hitTest';
import {
  ActiveRecorderSession,
  AudioMixerController,
  DiskSink,
  MemorySink,
  detectBestVideoCodec,
  recordingFileName,
  startStudioRecording,
  stopStudioRecording,
} from './utils/recorderEngine';
import { exportProjectJson, importProjectJson, safeFileName } from './utils/projectIO';
import { layoutPages, regroupPages, Size } from './utils/pdfLayout';
import {
  closeFile,
  defaultRecordingsDir,
  isDesktop,
  openPath,
  openRecordingFile,
  pickFolder,
  revealPath,
  saveBlobAs,
  setGlobalHotkeys,
  toggleFullscreen,
  writeFileChunk,
} from './utils/platform';
import { FrameClock } from './utils/frameClock';
import { loadSnapshot, saveSnapshot } from './utils/autosave';
import {
  ACTION_BY_ID,
  ACTIONS,
  ActionId,
  buildLookup,
  comboToAccelerator,
  eventToCombo,
  isTextEntryTarget,
  Keymap,
  loadKeymap,
  saveKeymap,
} from './keymap';
import { loadThemePref, useTheme } from './theme';
import {
  GUARDED,
  MenuSpec,
  closeWindow,
  confirmNative,
  installMenu,
  messageNative,
  onWindowClose,
  pickFiles,
  setNativeTheme,
} from './desktop';
import { primaryLabel } from './keymap';

/* ------------------------------------------------------------------ */
/* Defaults & persisted preferences                                    */
/* ------------------------------------------------------------------ */

function createBlankPage(label: string, background: BoardBackground = 'white'): LessonPage {
  return {
    id: crypto.randomUUID(),
    kind: 'blank',
    label,
    background,
    items: [],
    history: [[]],
    historyIndex: 0,
    speakerNotes: '',
  };
}

const DEFAULT_STYLE: ToolStyle = {
  color: '#ef4444',
  fillColor: '#3b82f6',
  fillOpacity: 0.15,
  strokeWidth: 5,
  highlighterWidth: 32,
  dashed: false,
  fontSize: 34,
  fontFamily: 'Inter',
  bold: true,
  textBgEnabled: true,
  textBgColor: '#fef08a',
  stickyTheme: 'yellow',
  laserColor: '#ef4444',
};

const DEFAULT_RECORDING_SETTINGS: RecordingSettings = {
  mode: 'studio-canvas',
  resolution: '1080p',
  fps: 30,
  bitrateMbps: 10,
  countdown: true,
  micEnabled: true,
  micDeviceId: '',
  micGain: 1,
  noiseSuppression: true,
  systemAudio: true,
  webcamEnabled: false,
  webcamDeviceId: '',
  webcamShape: 'circle',
  webcamSize: 240,
  webcamPos: { x: 0.89, y: 0.81 },
  webcamMirror: true,
  webcamBorderColor: '#3b82f6',
  showClickRipples: true,
  showCursorInStudio: true,
  recordingsDir: '',
};

const DEFAULT_LOWER_THIRD: LowerThirdConfig = {
  visible: false,
  title: 'Present Simple Tense',
  subtitle: 'Lesson 1 · Step by step',
  accentColor: '#3b82f6',
  position: 'bottom-left',
};

interface Prefs {
  recSettings: RecordingSettings;
  toolStyle: ToolStyle;
  showPagesSidebar: boolean;
  showPresenterDrawer: boolean;
  pagesWidth: number;
  drawerWidth: number;
  globalHotkeys: boolean;
}

const PREFS_KEY = 'lessonboard.prefs.v1';

function loadPrefs(): Prefs {
  const base: Prefs = {
    recSettings: DEFAULT_RECORDING_SETTINGS,
    toolStyle: DEFAULT_STYLE,
    showPagesSidebar: true,
    showPresenterDrawer: true,
    pagesWidth: 184,
    drawerWidth: 300,
    globalHotkeys: false,
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      ...base,
      ...p,
      // The webcam always starts off: turning the camera on must be a deliberate act.
      recSettings: { ...DEFAULT_RECORDING_SETTINGS, ...(p.recSettings || {}), webcamEnabled: false },
      toolStyle: { ...DEFAULT_STYLE, ...(p.toolStyle || {}) },
    };
  } catch {
    return base;
  }
}

const SHAPE_TOOLS = new Set<ToolType>(['line', 'arrow', 'doubleArrow', 'rect', 'ellipse', 'callout']);
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;
const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(z.toFixed(3))));

const TOOL_ACTIONS: Partial<Record<ActionId, ToolType>> = {
  'tool.select': 'select',
  'tool.pan': 'pan',
  'tool.pen': 'pen',
  'tool.highlighter': 'highlighter',
  'tool.eraser': 'eraser',
  'tool.line': 'line',
  'tool.arrow': 'arrow',
  'tool.doubleArrow': 'doubleArrow',
  'tool.rect': 'rect',
  'tool.ellipse': 'ellipse',
  'tool.callout': 'callout',
  'tool.text': 'text',
  'tool.sticky': 'sticky',
  'tool.badge': 'badge',
  'tool.laser': 'laser',
  'tool.spotlight': 'spotlight',
};

const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImageFile = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name);
const isLessonFile = (f: File) => /\.json$/i.test(f.name);

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

interface Toast {
  msg: string;
  action?: { label: string; run: () => void };
  tone?: 'info' | 'error';
}

/* ------------------------------------------------------------------ */

export default function App() {
  const prefs = useMemo(loadPrefs, []);

  // Document
  const [lessonTitle, setLessonTitle] = useState('English Grammar Lesson 1');
  const [pages, setPages] = useState<LessonPage[]>(() => [createBlankPage('Board 1', 'dot-grid')]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [pdfDocs, setPdfDocs] = useState<Record<string, LoadedPdf>>({});
  const [pdfLayout, setPdfLayout] = useState<PdfLayoutMode>('single');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [restored, setRestored] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'idle'>('idle');

  // Tools
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [toolStyle, setToolStyle] = useState<ToolStyle>(prefs.toolStyle);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [nextBadgeNum, setNextBadgeNum] = useState(1);

  // Camera
  const [camera, setCamera] = useState<CameraTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [spacePanning, setSpacePanning] = useState(false);

  // Panels
  const [showPagesSidebar, setShowPagesSidebar] = useState(prefs.showPagesSidebar);
  const [showPresenterDrawer, setShowPresenterDrawer] = useState(prefs.showPresenterDrawer);
  const [focusMode, setFocusMode] = useState(false);
  const [pagesWidth, setPagesWidth] = useState(prefs.pagesWidth);
  const [drawerWidth, setDrawerWidth] = useState(prefs.drawerWidth);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('notes');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const [lowerThird, setLowerThird] = useState<LowerThirdConfig>(DEFAULT_LOWER_THIRD);
  const [curtain, setCurtain] = useState<CurtainState>({ enabled: false, positionY: 0.52, fromTop: false });

  // Recording & devices
  const [recSettings, setRecSettings] = useState<RecordingSettings>(prefs.recSettings);
  const [recState, setRecState] = useState<RecState>('idle');
  const [countdownNum, setCountdownNum] = useState<number | null>(null);
  const [clips, setClips] = useState<RecordedClip[]>([]);
  const [micMuted, setMicMuted] = useState(false);
  const [micAvailable, setMicAvailable] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [defaultRecDir, setDefaultRecDir] = useState('');

  // Preferences
  const [themePref, setThemePref] = useState<ThemePref>(loadThemePref);
  const theme = useTheme(themePref);
  const [keymap, setKeymap] = useState<Keymap>(loadKeymap);
  const [globalHotkeys, setGlobalHotkeysPref] = useState(prefs.globalHotkeys);
  const [globalHotkeyErrors, setGlobalHotkeyErrors] = useState<string[]>([]);

  // Stage sizing
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [stageBox, setStageBox] = useState({ width: 960, height: 540 });

  // Canvases & media
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const audioMixerRef = useRef<AudioMixerController>(new AudioMixerController());
  const recSessionRef = useRef<ActiveRecorderSession | null>(null);
  const frameClockRef = useRef(new FrameClock());
  const countdownTimersRef = useRef<number[]>([]);
  const stoppingRef = useRef(false);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);

  // High-frequency interaction state lives in refs (no React re-render per pointer move)
  const draftItemRef = useRef<AnnotationItem | null>(null);
  const laserTrailRef = useRef<LaserTrailPoint[]>([]);
  const clickRipplesRef = useRef<ClickRipple[]>([]);
  const pointerStageRef = useRef<Point | null>(null);
  const pointerDirtyRef = useRef(false);
  const dirtyRef = useRef(true);
  const exportDirtyRef = useRef(true);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const pdfDocsRef = useRef(pdfDocs);
  pdfDocsRef.current = pdfDocs;
  const clipboardRef = useRef<AnnotationItem | null>(null);
  const lastCommitRef = useRef<{ key: string; t: number } | null>(null);

  const dragModeRef = useRef<
    | null
    | { kind: 'draw-stroke'; item: StrokeItem }
    | { kind: 'draw-shape'; item: ShapeItem }
    | { kind: 'erase'; erasedAny: boolean }
    | { kind: 'pan'; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
    | { kind: 'move-item'; id: string; lastWorld: Point; moved: boolean }
    | { kind: 'resize-item'; id: string; handle: ResizeHandle; lastWorld: Point; moved: boolean }
    | { kind: 'drag-webcam'; offsetX: number; offsetY: number }
    | { kind: 'drag-curtain' }
    | { kind: 'laser' }
  >(null);

  const activePage = pages[activePageIndex] || pages[0];
  const isLive = recState === 'recording' || recState === 'paused';

  /* ---------------- toast ---------------- */
  const showToast = useCallback((msg: string, extra?: Omit<Toast, 'msg'>) => setToast({ msg, ...extra }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 6000 : 2800);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---------------- persist prefs ---------------- */
  useEffect(() => {
    const p: Prefs = { recSettings, toolStyle, showPagesSidebar, showPresenterDrawer, pagesWidth, drawerWidth, globalHotkeys };
    const t = setTimeout(() => localStorage.setItem(PREFS_KEY, JSON.stringify(p)), 300);
    return () => clearTimeout(t);
  }, [recSettings, toolStyle, showPagesSidebar, showPresenterDrawer, pagesWidth, drawerWidth, globalHotkeys]);

  useEffect(() => saveKeymap(keymap), [keymap]);

  useEffect(() => {
    defaultRecordingsDir().then(setDefaultRecDir).catch(() => {});
  }, []);

  /* ---------------- media for a page ---------------- */
  const sizeOf = useCallback(
    (docs: Record<string, LoadedPdf>) =>
      (pdfId: string, n: number): Size =>
        pageSize(docs[pdfId], n),
    []
  );

  const mediaForPage = useCallback((page: LessonPage): StageMedia[] => {
    if (page.kind === 'pdf' && page.pdfPageNumber) {
      const pdf = page.pdfId ? pdfDocsRef.current[page.pdfId] : undefined;
      const nums = page.pdfPageNumber2 ? [page.pdfPageNumber, page.pdfPageNumber2] : [page.pdfPageNumber];
      const rects = layoutPages(nums.map((n) => pageSize(pdf, n)));
      return nums.map((n, i) => ({ source: pdf?.pageCanvases.get(n) ?? null, rect: rects[i] }));
    }
    if (page.imageSrc) {
      const img = imageCacheRef.current.get(page.imageSrc);
      if (img && img.complete && img.naturalWidth) {
        return [{ source: img, rect: layoutPages([{ w: img.naturalWidth, h: img.naturalHeight }])[0] }];
      }
    }
    return [];
  }, []);

  // Latest state for the render loops
  const renderStateRef = useRef({
    activePage,
    selectedId,
    editingItemId,
    camera,
    activeTool,
    toolStyle,
    curtain,
    lowerThird,
    recSettings,
    recState,
  });
  renderStateRef.current = {
    activePage,
    selectedId,
    editingItemId,
    camera,
    activeTool,
    toolStyle,
    curtain,
    lowerThird,
    recSettings,
    recState,
  };
  dirtyRef.current = true;
  exportDirtyRef.current = true;

  /* ---------------- stage sizing ---------------- */
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const pad = 32;
      const availW = Math.max(320, rect.width - pad);
      const availH = Math.max(180, rect.height - pad);
      let w = availW;
      let h = w / (16 / 9);
      if (h > availH) {
        h = availH;
        w = h * (16 / 9);
      }
      setStageBox({ width: Math.floor(w), height: Math.floor(h) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------------- PDF page rendering + prefetch ---------------- */
  useEffect(() => {
    const page = activePage;
    if (page.kind !== 'pdf' || !page.pdfId || !page.pdfPageNumber) return;
    const pdf = pdfDocs[page.pdfId];
    if (!pdf) return;
    let cancelled = false;
    const nums = page.pdfPageNumber2 ? [page.pdfPageNumber, page.pdfPageNumber2] : [page.pdfPageNumber];
    const missing = nums.filter((n) => !getCachedPageCanvas(pdf, n));
    Promise.all(missing.map((n) => renderPdfPageToCanvas(pdf, n)))
      .then(() => {
        if (cancelled) return;
        dirtyRef.current = true;
        exportDirtyRef.current = true;
        // Warm the neighbours so the next page turn is instant (even mid-recording)
        const near: number[] = [];
        for (const off of [-1, 1, 2]) {
          const p = pages[activePageIndex + off];
          if (p?.pdfId === page.pdfId && p.pdfPageNumber) {
            near.push(p.pdfPageNumber);
            if (p.pdfPageNumber2) near.push(p.pdfPageNumber2);
          }
        }
        prefetchPages(pdf, near);
      })
      .catch((err) => console.error('PDF page render error:', err));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage.id, activePage.pdfId, activePage.pdfPageNumber, activePage.pdfPageNumber2, pdfDocs]);

  // Make sure image items / image pages are decoded
  useEffect(() => {
    const srcs = activePage.items.filter((i): i is ImageItem => i.type === 'image').map((i) => i.src);
    if (activePage.imageSrc) srcs.push(activePage.imageSrc);
    for (const src of srcs) {
      if (imageCacheRef.current.has(src)) continue;
      const img = new Image();
      img.onload = () => {
        dirtyRef.current = true;
        exportDirtyRef.current = true;
      };
      img.src = src;
      imageCacheRef.current.set(src, img);
    }
  }, [activePage.items, activePage.imageSrc]);

  // Redraw once web fonts are ready (canvas text otherwise uses fallback metrics)
  useEffect(() => {
    document.fonts?.ready.then(() => {
      dirtyRef.current = true;
      exportDirtyRef.current = true;
    });
  }, []);

  const requestThumb = useCallback((pdfId: string, n: number) => {
    const pdf = pdfDocsRef.current[pdfId];
    if (!pdf) return;
    renderPdfThumbnail(pdf, n)
      .then((url) => setThumbs((prev) => (prev[`${pdfId}:${n}`] ? prev : { ...prev, [`${pdfId}:${n}`]: url })))
      .catch(() => {});
  }, []);
  const thumbFor = useCallback((pdfId: string, n: number) => thumbs[`${pdfId}:${n}`], [thumbs]);

  /* ---------------- history helpers ---------------- */
  const commitItemsAt = useCallback(
    (pageIndex: number, updater: (prev: AnnotationItem[]) => AnnotationItem[], coalesceKey?: string) => {
      const now = performance.now();
      const last = lastCommitRef.current;
      const coalesce = !!coalesceKey && !!last && last.key === coalesceKey && now - last.t < 700;
      lastCommitRef.current = coalesceKey ? { key: coalesceKey, t: now } : null;
      setPages((prevPages) =>
        prevPages.map((p, idx) => {
          if (idx !== pageIndex) return p;
          const nextItems = updater(p.items);
          const atTop = p.historyIndex === p.history.length - 1;
          if (coalesce && atTop && p.history.length > 1) {
            const h = p.history.slice();
            h[h.length - 1] = nextItems;
            return { ...p, items: nextItems, history: h };
          }
          const nextHistory = p.history.slice(0, p.historyIndex + 1);
          nextHistory.push(nextItems);
          if (nextHistory.length > 100) nextHistory.shift();
          return { ...p, items: nextItems, history: nextHistory, historyIndex: nextHistory.length - 1 };
        })
      );
    },
    []
  );

  const commitItems = useCallback(
    (updater: (prev: AnnotationItem[]) => AnnotationItem[], coalesceKey?: string) =>
      commitItemsAt(activePageIndex, updater, coalesceKey),
    [activePageIndex, commitItemsAt]
  );

  const replaceItemsSilent = useCallback(
    (updater: (prev: AnnotationItem[]) => AnnotationItem[]) => {
      setPages((prev) => prev.map((p, idx) => (idx === activePageIndex ? { ...p, items: updater(p.items) } : p)));
    },
    [activePageIndex]
  );

  const stepHistory = useCallback(
    (dir: -1 | 1) => {
      setSelectedId(null);
      setEditingItemId(null);
      lastCommitRef.current = null;
      setPages((prev) =>
        prev.map((p, idx) => {
          if (idx !== activePageIndex) return p;
          const next = p.historyIndex + dir;
          if (next < 0 || next >= p.history.length) return p;
          return { ...p, historyIndex: next, items: p.history[next] };
        })
      );
    },
    [activePageIndex]
  );

  const goToPage = useCallback(
    (idx: number) => {
      setActivePageIndex(Math.max(0, Math.min(pages.length - 1, idx)));
      setSelectedId(null);
      setEditingItemId(null);
      dragModeRef.current = null;
      draftItemRef.current = null;
    },
    [pages.length]
  );

  /* ---------------- text editing (commit on finish) ---------------- */
  const editingRef = useRef<string | null>(null);
  editingRef.current = editingItemId;
  const finishEditing = useCallback(() => {
    const id = editingRef.current;
    if (!id) return;
    editingRef.current = null;
    setEditingItemId(null);
    commitItems((prev) => prev.filter((i) => !(i.id === id && i.type === 'text' && !i.text.trim())));
  }, [commitItems]);

  /* ---------------- devices / mic / webcam ---------------- */
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore
    }
  }, []);

  const [micRetry, setMicRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const mixer = audioMixerRef.current;
    if (recSettings.micEnabled) {
      mixer.initMic(recSettings.micDeviceId, recSettings.noiseSuppression, recSettings.micGain).then((stream) => {
        if (!active) return;
        setMicAvailable(!!stream);
        setMicError(stream ? null : mixer.lastError);
        if (stream) {
          mixer.setMuted(micMuted, recSettings.micGain);
          refreshDevices();
        }
      });
    } else {
      mixer.stopMic();
      setMicAvailable(false);
      setMicError(null);
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recSettings.micEnabled, recSettings.micDeviceId, recSettings.noiseSuppression, micRetry]);

  useEffect(() => audioMixerRef.current.setGain(recSettings.micGain), [recSettings.micGain]);
  useEffect(() => audioMixerRef.current.setMuted(micMuted, recSettings.micGain), [micMuted, recSettings.micGain]);
  const getMicLevel = useCallback(() => audioMixerRef.current.getLevel(), []);

  useEffect(() => {
    let cancelled = false;
    const stopWebcam = () => {
      webcamStreamRef.current?.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
      if (webcamVideoRef.current) webcamVideoRef.current.srcObject = null;
    };
    if (!recSettings.webcamEnabled) {
      stopWebcam();
      return;
    }
    navigator.mediaDevices
      .getUserMedia({
        video: {
          deviceId: recSettings.webcamDeviceId ? { exact: recSettings.webcamDeviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        webcamStreamRef.current = stream;
        if (webcamVideoRef.current) {
          webcamVideoRef.current.srcObject = stream;
          webcamVideoRef.current.play().catch(() => {});
        }
        refreshDevices();
      })
      .catch(() => {
        setRecSettings((s) => ({ ...s, webcamEnabled: false }));
        showToast('Could not start the webcam. Check camera permission, or close other apps using it.', { tone: 'error' });
      });
    return () => {
      cancelled = true;
      stopWebcam();
    };
  }, [recSettings.webcamEnabled, recSettings.webcamDeviceId, refreshDevices, showToast]);

  useEffect(() => {
    const mixer = audioMixerRef.current;
    return () => {
      mixer.stopMic();
      webcamStreamRef.current?.getTracks().forEach((t) => t.stop());
      frameClockRef.current.stop();
    };
  }, []);

  /* ---------------- rendering ---------------- */
  useEffect(() => {
    if (!exportCanvasRef.current) exportCanvasRef.current = document.createElement('canvas');
    const spec = RESOLUTION_SPECS[recSettings.resolution];
    exportCanvasRef.current.width = spec.width;
    exportCanvasRef.current.height = spec.height;
  }, [recSettings.resolution]);

  const drawFrame = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number, isExport: boolean, now: number) => {
      const s = renderStateRef.current;
      renderStudioFrame({
        ctx,
        targetWidth: w,
        targetHeight: h,
        background: s.activePage.background,
        media: mediaForPage(s.activePage),
        items: s.activePage.items,
        draftItem: draftItemRef.current,
        selectedId: isExport ? null : s.selectedId,
        editingId: isExport ? null : s.editingItemId,
        camera: s.camera,
        imageCache: imageCacheRef.current,
        laserTrail: laserTrailRef.current,
        laserColor: s.toolStyle.laserColor,
        spotlightActive: s.activeTool === 'spotlight',
        pointerStagePos: pointerStageRef.current,
        clickRipples: clickRipplesRef.current,
        curtain: s.curtain,
        lowerThird: s.lowerThird,
        webcamVideo: webcamVideoRef.current,
        recordingSettings: s.recSettings,
        isExportFrame: isExport,
        now,
      });
    },
    [mediaForPage]
  );

  // Live viewport: requestAnimationFrame, but only repaints when something changed
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const now = performance.now();
      const s = renderStateRef.current;
      if (laserTrailRef.current.length) laserTrailRef.current = laserTrailRef.current.filter((p) => now - p.t < 780);
      if (clickRipplesRef.current.length) clickRipplesRef.current = clickRipplesRef.current.filter((r) => now - r.t < 520);

      const animating =
        laserTrailRef.current.length > 0 ||
        clickRipplesRef.current.length > 0 ||
        !!draftItemRef.current ||
        (s.recSettings.webcamEnabled && !!webcamStreamRef.current);
      const canvas = liveCanvasRef.current;
      if (canvas && (dirtyRef.current || pointerDirtyRef.current || animating)) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.round(canvas.clientWidth * dpr);
        const h = Math.round(canvas.clientHeight * dpr);
        if (w > 0 && h > 0) {
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const ctx = canvas.getContext('2d');
          if (ctx) drawFrame(ctx, w, h, false, now);
        }
        dirtyRef.current = false;
        pointerDirtyRef.current = false;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [drawFrame]);

  // Recording compositor: worker-driven clock at the chosen fps, independent of rAF,
  // so recordings never freeze when the window is covered, minimised or busy.
  useEffect(() => {
    const clock = frameClockRef.current;
    const capturing = (recState === 'countdown' || isLive) && recSettings.mode === 'studio-canvas';
    if (!capturing) {
      clock.stop();
      return;
    }
    exportDirtyRef.current = true;
    clock.start(recSettings.fps, () => {
      const exp = exportCanvasRef.current;
      const ctx = exp?.getContext('2d');
      if (!exp || !ctx) return;
      const now = performance.now();
      if (laserTrailRef.current.length) laserTrailRef.current = laserTrailRef.current.filter((p) => now - p.t < 780);
      if (clickRipplesRef.current.length) clickRipplesRef.current = clickRipplesRef.current.filter((r) => now - r.t < 520);
      const s = renderStateRef.current;
      const animating =
        laserTrailRef.current.length > 0 ||
        clickRipplesRef.current.length > 0 ||
        !!draftItemRef.current ||
        (s.recSettings.webcamEnabled && !!webcamStreamRef.current) ||
        s.activeTool === 'spotlight';
      // A still board is not repainted: the encoder just receives the previous image again
      if (exportDirtyRef.current || animating) {
        exportDirtyRef.current = false;
        drawFrame(ctx, exp.width, exp.height, true, now);
      } else {
        // Chrome only captures a requested frame if the canvas was drawn to: an invisible
        // 1px touch keeps the video timeline flowing at almost zero cost.
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.fillRect(0, 0, 1, 1);
      }
      const sess = recSessionRef.current;
      if (sess?.canvasTrack && sess.recorder.state === 'recording') sess.canvasTrack.requestFrame();
    });
    return () => clock.stop();
  }, [recState, isLive, recSettings.mode, recSettings.fps, drawFrame]);

  /* ---------------- coordinates ---------------- */
  const clientToStage = useCallback((clientX: number, clientY: number): Point => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * STAGE_WIDTH,
      y: ((clientY - rect.top) / rect.height) * STAGE_HEIGHT,
    };
  }, []);

  const stageToWorld = useCallback(
    (pt: Point, cam: CameraTransform = camera): Point => ({
      x: (pt.x - STAGE_WIDTH / 2 - cam.panX) / cam.zoom + STAGE_WIDTH / 2,
      y: (pt.y - STAGE_HEIGHT / 2 - cam.panY) / cam.zoom + STAGE_HEIGHT / 2,
    }),
    [camera]
  );

  const worldToViewportPx = useCallback(
    (pt: Point): Point => {
      const sx = (pt.x - STAGE_WIDTH / 2) * camera.zoom + STAGE_WIDTH / 2 + camera.panX;
      const sy = (pt.y - STAGE_HEIGHT / 2) * camera.zoom + STAGE_HEIGHT / 2 + camera.panY;
      return { x: (sx / STAGE_WIDTH) * stageBox.width, y: (sy / STAGE_HEIGHT) * stageBox.height };
    },
    [camera, stageBox]
  );

  const zoomAt = useCallback((factorOrDelta: number, stagePt?: Point, absolute = false) => {
    setCamera((c) => {
      const z2 = clampZoom(absolute ? factorOrDelta : c.zoom + factorOrDelta);
      if (!stagePt) return { ...c, zoom: z2 };
      const cx = STAGE_WIDTH / 2;
      const cy = STAGE_HEIGHT / 2;
      const wx = (stagePt.x - cx - c.panX) / c.zoom + cx;
      const wy = (stagePt.y - cy - c.panY) / c.zoom + cy;
      return { zoom: z2, panX: stagePt.x - cx - (wx - cx) * z2, panY: stagePt.y - cy - (wy - cy) * z2 };
    });
  }, []);

  /* ---------------- PDFs, images, lesson files ---------------- */
  const isPristine = pages.length === 1 && pages[0].kind === 'blank' && pages[0].items.length === 0 && !pages[0].speakerNotes;

  const insertPdfs = useCallback(
    async (files: File[], insertAt: number | 'replace') => {
      const loaded: LoadedPdf[] = [];
      for (const file of files) {
        try {
          showToast(`Opening ${file.name}…`);
          loaded.push(await loadPdfFile(file));
        } catch (err) {
          console.error(err);
          showToast(`Could not open ${file.name}. The file may be damaged or password-protected.`, { tone: 'error' });
        }
      }
      if (!loaded.length) return;
      const docs = { ...pdfDocsRef.current };
      for (const pdf of loaded) docs[pdf.id] = pdf;
      setPdfDocs(docs);
      const fresh: LessonPage[] = loaded.flatMap((pdf) =>
        Array.from({ length: pdf.pageCount }, (_, i) => ({
          id: crypto.randomUUID(),
          kind: 'pdf' as const,
          label: `PDF p.${i + 1}`,
          pdfId: pdf.id,
          pdfPageNumber: i + 1,
          background: 'white' as const,
          items: [],
          history: [[]],
          historyIndex: 0,
          speakerNotes: '',
        }))
      );
      const look = sizeOf(docs);
      const firstNewId = fresh[0].id;
      setPages((prev) => {
        const base = insertAt === 'replace' ? [] : prev;
        const at = insertAt === 'replace' ? 0 : Math.max(0, Math.min(base.length, insertAt));
        const merged = [...base.slice(0, at), ...fresh, ...base.slice(at)];
        const grouped = pdfLayout === 'single' ? merged : regroupPages(merged, pdfLayout, look);
        setActivePageIndex(Math.max(0, grouped.findIndex((p) => p.id === firstNewId)));
        return grouped;
      });
      if (insertAt === 'replace') setLessonTitle(loaded[0].fileName.replace(/\.pdf$/i, ''));
      setSelectedId(null);
      setEditingItemId(null);
      setCamera({ zoom: 1, panX: 0, panY: 0 });
      const total = loaded.reduce((n, d) => n + d.pageCount, 0);
      showToast(`Added ${total} page${total === 1 ? '' : 's'} from ${loaded.map((d) => d.fileName).join(', ')}`);
    },
    [pdfLayout, showToast, sizeOf]
  );

  const makeImageItem = useCallback(async (file: File, center?: Point): Promise<ImageItem | null> => {
    const src = await readAsDataUrl(file);
    if (!src) return null;
    const img = await loadImage(src);
    imageCacheRef.current.set(src, img);
    const scale = Math.min(1, 720 / img.naturalWidth, 520 / img.naturalHeight);
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const c = center ?? { x: STAGE_WIDTH / 2, y: STAGE_HEIGHT / 2 };
    return { id: crypto.randomUUID(), type: 'image', x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2), width: w, height: h, src };
  }, []);

  const addImagesToPage = useCallback(
    async (pageIndex: number, files: File[], center?: Point) => {
      const made: ImageItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const c = center ? { x: center.x + i * 32, y: center.y + i * 32 } : undefined;
        try {
          const it = await makeImageItem(files[i], c);
          if (it) made.push(it);
        } catch {
          showToast(`Could not read ${files[i].name}`, { tone: 'error' });
        }
      }
      if (!made.length) return;
      commitItemsAt(pageIndex, (prev) => [...prev, ...made]);
      setSelectedId(made[made.length - 1].id);
      setActiveTool('select');
      showToast(made.length === 1 ? 'Image added' : `${made.length} images added`);
    },
    [commitItemsAt, makeImageItem, showToast]
  );
  const addImagesToActivePage = useCallback(
    (files: File[], center?: Point) => addImagesToPage(activePageIndex, files, center),
    [activePageIndex, addImagesToPage]
  );

  const loadLessonFile = useCallback(
    async (file: File) => {
      if (
        !isPristine &&
        !(await confirmNative('Open this lesson file? It replaces the lesson that is open now.', {
          title: 'Open lesson',
          okLabel: 'Open',
          cancelLabel: 'Cancel',
        }))
      )
        return;
      try {
        const { project, pdfBytes } = await importProjectJson(file);
        const docs: Record<string, LoadedPdf> = {};
        for (const p of pdfBytes) docs[p.id] = await loadPdfBytes(p.bytes, p.fileName, p.id);
        setPdfDocs(docs);
        setThumbs({});
        setLessonTitle(project.lessonTitle || 'Imported lesson');
        if (project.lowerThird) setLowerThird(project.lowerThird);
        setPdfLayout(project.pdfLayout || 'single');
        setPages(project.pages.map((p) => ({ ...p, history: [p.items], historyIndex: 0 })));
        setActivePageIndex(0);
        setSelectedId(null);
        setEditingItemId(null);
        setCamera({ zoom: 1, panX: 0, panY: 0 });
        const missing = project.pages.some((p) => p.kind === 'pdf' && (!p.pdfId || !docs[p.pdfId]));
        showToast(missing ? 'Lesson opened. Some PDF pages were saved without their PDF; add the PDF again.' : 'Lesson opened');
      } catch {
        showToast('That file is not a LessonBoard lesson.', { tone: 'error' });
      }
    },
    [isPristine, showToast]
  );

  const importFiles = useCallback(
    async (files: File[], target: { kind: 'stage'; world?: Point } | { kind: 'sidebar'; index: number; placement: DropPlacement }) => {
      const pdfs = files.filter(isPdfFile);
      const images = files.filter((f) => !isPdfFile(f) && isImageFile(f));
      const lessons = files.filter(isLessonFile);
      const unknown = files.length - pdfs.length - images.length - lessons.length;

      if (lessons.length) {
        await loadLessonFile(lessons[0]);
        return;
      }

      if (pdfs.length) {
        const insertAt: number | 'replace' = isPristine
          ? 'replace'
          : target.kind === 'stage'
            ? activePageIndex + 1
            : target.placement === 'before'
              ? target.index
              : target.index + 1;
        await insertPdfs(pdfs, insertAt);
      }

      if (images.length) {
        if (target.kind === 'stage') {
          await addImagesToActivePage(images, target.world);
        } else if (target.placement === 'onto') {
          goToPage(target.index);
          await addImagesToPage(target.index, images);
        } else {
          const newPages: LessonPage[] = [];
          for (const f of images) {
            try {
              const src = await readAsDataUrl(f);
              imageCacheRef.current.set(src, await loadImage(src));
              newPages.push({ ...createBlankPage(f.name.replace(/\.[^.]+$/, ''), 'white'), kind: 'image', imageSrc: src });
            } catch {
              showToast(`Could not read ${f.name}`, { tone: 'error' });
            }
          }
          const at = target.placement === 'before' ? target.index : target.index + 1;
          setPages((prev) => [...prev.slice(0, at), ...newPages, ...prev.slice(at)]);
          goToPage(at);
          showToast(`${newPages.length} image page${newPages.length === 1 ? '' : 's'} added`);
        }
      }
      if (unknown > 0 && !pdfs.length && !images.length) {
        showToast('Drop a PDF, an image, or a .lesson.json file.', { tone: 'error' });
      }
    },
    [activePageIndex, addImagesToActivePage, addImagesToPage, goToPage, insertPdfs, isPristine, loadLessonFile, showToast]
  );

  // Clipboard: paste images, or paste a copied board object
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTextEntryTarget(e.target)) return;
      const items = e.clipboardData?.items;
      const files: File[] = [];
      if (items) {
        for (const it of items) {
          if (it.type.startsWith('image/')) {
            const f = it.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length) {
        e.preventDefault();
        addImagesToActivePage(files);
        return;
      }
      const copied = clipboardRef.current;
      if (copied) {
        e.preventDefault();
        const clone = moveItem({ ...(JSON.parse(JSON.stringify(copied)) as AnnotationItem), id: crypto.randomUUID() }, 24, 24);
        clipboardRef.current = clone;
        commitItems((prev) => [...prev, clone]);
        setSelectedId(clone.id);
        setActiveTool('select');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImagesToActivePage, commitItems]);

  /* ---------------- recording ---------------- */
  const handleStopRecording = useCallback(async () => {
    const sess = recSessionRef.current;
    if (!sess || stoppingRef.current) return;
    stoppingRef.current = true;
    recSessionRef.current = null;
    setRecState('idle');
    try {
      const clip = await stopStudioRecording(sess, recSettings);
      setClips((prev) => [clip, ...prev]);
      if (clip.filePath) {
        const path = clip.filePath;
        showToast(`Saved ${clip.name}`, { action: { label: 'Show in folder', run: () => revealPath(path) } });
      } else {
        setShowPresenterDrawer(true);
        setDrawerTab('recordings');
        showToast(`Recording ready: ${clip.name}`);
      }
    } finally {
      stoppingRef.current = false;
    }
  }, [recSettings, showToast]);

  const cancelCountdown = useCallback(() => {
    countdownTimersRef.current.forEach((t) => clearTimeout(t));
    countdownTimersRef.current = [];
    setCountdownNum(null);
    setRecState('idle');
  }, []);

  const beginCaptureNow = useCallback(async () => {
    try {
      const exp = exportCanvasRef.current;
      if (!exp) throw new Error('no export canvas');
      const ctx = exp.getContext('2d');
      if (ctx) drawFrame(ctx, exp.width, exp.height, true, performance.now());

      const codec = detectBestVideoCodec();
      const ext = codec.mimeType.includes('mp4') ? 'mp4' : 'webm';
      const fileName = recordingFileName(lessonTitle, ext);
      const session = await startStudioRecording({
        settings: recSettings,
        exportCanvas: exp,
        audioMixer: audioMixerRef.current,
        codec,
        fileName,
        createSink: async () => {
          if (!isDesktop) return new MemorySink(codec.mimeType);
          const { id, path } = await openRecordingFile(recSettings.recordingsDir, fileName);
          return new DiskSink(id, path, writeFileChunk, closeFile, (msg) =>
            showToast(`Could not write the video to disk (${msg}). Free up space or choose another folder.`, { tone: 'error' })
          );
        },
        onDisplayEnded: () => actionsRef.current.stopRecording(),
      });
      recSessionRef.current = session;
      setRecState('recording');
      if (recSettings.micEnabled && !audioMixerRef.current.hasMic()) {
        showToast('Recording without sound: the microphone is not available.', { tone: 'error' });
      } else {
        showToast(
          recSettings.mode === 'studio-canvas'
            ? `Recording ${RESOLUTION_SPECS[recSettings.resolution].width}×${RESOLUTION_SPECS[recSettings.resolution].height} at ${recSettings.fps} fps`
            : 'Screen recording started'
        );
      }
    } catch (err) {
      console.error('Recording failed:', err);
      setRecState('idle');
      const name = (err as DOMException)?.name;
      showToast(
        name === 'NotAllowedError' ? 'Recording cancelled.' : `Recording could not start: ${(err as Error)?.message || err}`,
        { tone: name === 'NotAllowedError' ? 'info' : 'error' }
      );
    }
  }, [drawFrame, lessonTitle, recSettings, showToast]);

  const handleStartRecording = useCallback(() => {
    if (recState === 'countdown') {
      cancelCountdown();
      return;
    }
    if (recState !== 'idle') return;
    if (typeof MediaRecorder === 'undefined') {
      showToast('This browser cannot record video.', { tone: 'error' });
      return;
    }
    if (!recSettings.countdown) {
      beginCaptureNow();
      return;
    }
    setRecState('countdown');
    setCountdownNum(3);
    countdownTimersRef.current = [
      window.setTimeout(() => setCountdownNum(2), 850),
      window.setTimeout(() => setCountdownNum(1), 1700),
      window.setTimeout(() => {
        countdownTimersRef.current = [];
        setCountdownNum(null);
        beginCaptureNow();
      }, 2550),
    ];
  }, [recState, recSettings.countdown, beginCaptureNow, cancelCountdown, showToast]);

  const handlePauseResumeRecording = useCallback(() => {
    const sess = recSessionRef.current;
    if (!sess) return;
    if (sess.recorder.state === 'recording') {
      sess.recorder.pause();
      sess.pausedAt = Date.now();
      setRecState('paused');
      showToast('Recording paused');
    } else if (sess.recorder.state === 'paused') {
      if (sess.pausedAt) {
        sess.pausedAccumMs += Date.now() - sess.pausedAt;
        sess.pausedAt = null;
      }
      sess.recorder.resume();
      setRecState('recording');
      showToast('Recording resumed');
    }
  }, [showToast]);

  const getRecElapsedMs = useCallback(() => {
    const s = recSessionRef.current;
    if (!s) return 0;
    const paused = s.pausedAt ? Date.now() - s.pausedAt : 0;
    return Math.max(0, Date.now() - s.startedAt - s.pausedAccumMs - paused);
  }, []);
  const getRecBytes = useCallback(() => recSessionRef.current?.estimatedBytes ?? 0, []);

  // Warn before closing the tab mid-recording
  useEffect(() => {
    if (!isLive) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isLive]);

  /* ---------------- native pickers (desktop) with <input type=file> fallback ---------------- */
  const openPdfPicker = async () => {
    const files = await pickFiles('pdf');
    if (files === null) pdfInputRef.current?.click();
    else if (files.length) importFiles(files, { kind: 'stage' });
  };
  const openImagePicker = async () => {
    const files = await pickFiles('image');
    if (files === null) imageInputRef.current?.click();
    else if (files.length) addImagesToActivePage(files);
  };
  const openLessonPicker = async () => {
    const files = await pickFiles('lesson');
    if (files === null) projectInputRef.current?.click();
    else if (files.length) loadLessonFile(files[0]);
  };

  const newLesson = async () => {
    if (
      !isPristine &&
      !(await confirmNative('Start a new lesson? The current lesson is closed. Save it first (Ctrl+S) if you want to keep a copy.', {
        title: 'New lesson',
        okLabel: 'New lesson',
        cancelLabel: 'Cancel',
      }))
    )
      return;
    setPdfDocs({});
    setThumbs({});
    setPdfLayout('single');
    setLessonTitle('Untitled lesson');
    setPages([createBlankPage('Board 1', 'dot-grid')]);
    setActivePageIndex(0);
    setSelectedId(null);
    setEditingItemId(null);
    setNextBadgeNum(1);
    setCamera({ zoom: 1, panX: 0, panY: 0 });
  };

  /* ---------------- export PNG / save ---------------- */
  const handleExportPng = useCallback(() => {
    const c = document.createElement('canvas');
    c.width = STAGE_WIDTH;
    c.height = STAGE_HEIGHT;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    renderStudioFrame({
      ctx,
      targetWidth: STAGE_WIDTH,
      targetHeight: STAGE_HEIGHT,
      background: activePage.background,
      media: mediaForPage(activePage),
      items: activePage.items,
      draftItem: null,
      selectedId: null,
      editingId: null,
      camera,
      imageCache: imageCacheRef.current,
      laserTrail: [],
      laserColor: toolStyle.laserColor,
      spotlightActive: false,
      pointerStagePos: null,
      clickRipples: [],
      curtain,
      lowerThird,
      webcamVideo: null,
      recordingSettings: { ...recSettings, webcamEnabled: false, showCursorInStudio: false },
      isExportFrame: true,
      now: performance.now(),
    });
    c.toBlob(async (blob) => {
      if (!blob) return;
      const saved = await saveBlobAs(blob, `${safeFileName(lessonTitle)}_page-${activePageIndex + 1}.png`, [
        { name: 'PNG image', extensions: ['png'] },
      ]);
      if (saved) showToast('Slide saved as a 1920×1080 PNG');
    }, 'image/png');
  }, [activePage, activePageIndex, camera, curtain, lessonTitle, lowerThird, mediaForPage, recSettings, showToast, toolStyle.laserColor]);

  const handleSaveProject = useCallback(async () => {
    try {
      const saved = await exportProjectJson(lessonTitle, lowerThird, pdfLayout, pages, Object.values(pdfDocs));
      if (saved) showToast('Lesson file saved (PDFs included)');
    } catch (err) {
      showToast(`Could not save the lesson file: ${(err as Error)?.message || err}`, { tone: 'error' });
    }
  }, [lessonTitle, lowerThird, pdfLayout, pages, pdfDocs, showToast]);

  /* ---------------- autosave ---------------- */
  useEffect(() => {
    let cancelled = false;
    loadSnapshot()
      .then(async (res) => {
        if (!res || cancelled) return;
        const { snap, pdfBytes } = res;
        const docs: Record<string, LoadedPdf> = {};
        for (const meta of snap.pdfs) {
          const bytes = pdfBytes[meta.id];
          if (bytes) {
            try {
              docs[meta.id] = await loadPdfBytes(bytes, meta.fileName, meta.id);
            } catch {
              // skip unreadable
            }
          }
        }
        if (cancelled) return;
        setPdfDocs(docs);
        setLessonTitle(snap.lessonTitle);
        setLowerThird(snap.lowerThird || DEFAULT_LOWER_THIRD);
        setPdfLayout(snap.pdfLayout || 'single');
        const restoredPages = snap.pages.map((p) => ({ ...p, history: [p.items], historyIndex: 0 }));
        if (restoredPages.length) {
          setPages(restoredPages);
          setActivePageIndex(Math.min(snap.activePageIndex || 0, restoredPages.length - 1));
        }
      })
      .finally(() => !cancelled && setRestored(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const autosaveNowRef = useRef<() => Promise<void>>(async () => {});
  autosaveNowRef.current = async () => {
    if (!restored) return;
    const docs = Object.values(pdfDocs);
    await saveSnapshot(
      {
        lessonTitle,
        lowerThird,
        pdfLayout,
        activePageIndex,
        pages: pages.map(({ history: _h, historyIndex: _i, ...rest }) => rest),
        pdfs: docs.map((d) => ({ id: d.id, fileName: d.fileName })),
        savedAt: Date.now(),
      },
      docs.map((d) => ({ id: d.id, bytes: d.bytes }))
    );
  };

  useEffect(() => {
    if (!restored) return;
    setSaveState('saving');
    const t = setTimeout(() => {
      const docs = Object.values(pdfDocs);
      saveSnapshot(
        {
          lessonTitle,
          lowerThird,
          pdfLayout,
          activePageIndex,
          pages: pages.map(({ history: _h, historyIndex: _i, ...rest }) => rest),
          pdfs: docs.map((d) => ({ id: d.id, fileName: d.fileName })),
          savedAt: Date.now(),
        },
        docs.map((d) => ({ id: d.id, bytes: d.bytes }))
      )
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('idle'));
    }, 900);
    return () => clearTimeout(t);
  }, [restored, pages, lessonTitle, lowerThird, pdfLayout, activePageIndex, pdfDocs]);

  /* ---------------- page operations ---------------- */
  const handleInsertBlankAfter = useCallback(
    (idx: number) => {
      const n = pages.filter((p) => p.kind === 'blank').length + 1;
      setPages((prev) => {
        const next = [...prev];
        next.splice(idx + 1, 0, createBlankPage(`Board ${n}`, prev[idx]?.kind === 'blank' ? prev[idx].background : 'white'));
        return next;
      });
      goToPage(idx + 1);
    },
    [pages, goToPage]
  );

  const handleDuplicatePage = useCallback((idx: number) => {
    setPages((prev) => {
      const src = prev[idx];
      if (!src) return prev;
      const items = JSON.parse(JSON.stringify(src.items)) as AnnotationItem[];
      const dup: LessonPage = { ...src, id: crypto.randomUUID(), label: `${src.label} copy`, items, history: [items], historyIndex: 0 };
      return [...prev.slice(0, idx + 1), dup, ...prev.slice(idx + 1)];
    });
    setActivePageIndex(idx + 1);
  }, []);

  const handleDeletePage = useCallback(
    async (idx: number) => {
      if (pages.length <= 1) return;
      const p = pages[idx];
      if (
        (p.items.length || p.speakerNotes.trim()) &&
        !(await confirmNative(`Delete “${p.label}” and its annotations?`, { title: 'Delete page', okLabel: 'Delete', cancelLabel: 'Cancel' }))
      )
        return;
      setPages((prev) => prev.filter((_, i) => i !== idx));
      setActivePageIndex((curr) => Math.max(0, curr > idx || curr === pages.length - 1 ? curr - 1 : curr));
      setSelectedId(null);
      setEditingItemId(null);
    },
    [pages]
  );

  const handleMovePage = useCallback(
    (from: number, to: number) => {
      if (from === to || from + 1 === to) return;
      const activeId = pages[activePageIndex]?.id;
      setPages((prev) => {
        const next = [...prev];
        const [moved] = next.splice(from, 1);
        next.splice(to > from ? to - 1 : to, 0, moved);
        const newIdx = next.findIndex((p) => p.id === activeId);
        setActivePageIndex(Math.max(0, newIdx));
        return next;
      });
    },
    [pages, activePageIndex]
  );

  const changeLayout = useCallback(
    (mode: PdfLayoutMode) => {
      if (mode === pdfLayout) return;
      const current = pages[activePageIndex];
      setPdfLayout(mode);
      setPages((prev) => {
        const next = regroupPages(prev, mode, sizeOf(pdfDocsRef.current));
        let idx = next.findIndex((p) => p.id === current?.id);
        if (idx < 0 && current?.pdfPageNumber) {
          idx = next.findIndex(
            (p) =>
              p.pdfId === current.pdfId &&
              (p.pdfPageNumber === current.pdfPageNumber || p.pdfPageNumber2 === current.pdfPageNumber)
          );
        }
        setActivePageIndex(Math.max(0, idx));
        return next;
      });
      setSelectedId(null);
      setEditingItemId(null);
      setCamera({ zoom: 1, panX: 0, panY: 0 });
    },
    [pdfLayout, pages, activePageIndex, sizeOf]
  );

  /* ---------------- selection operations ---------------- */
  const selectedItem = useMemo(() => activePage.items.find((i) => i.id === selectedId) || null, [activePage.items, selectedId]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedItem) return;
    const copy = moveItem({ ...(JSON.parse(JSON.stringify(selectedItem)) as AnnotationItem), id: crypto.randomUUID() }, 28, 28);
    commitItems((prev) => [...prev, copy]);
    setSelectedId(copy.id);
  }, [selectedItem, commitItems]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    commitItems((prev) => prev.filter((i) => i.id !== selectedId));
    setSelectedId(null);
    setEditingItemId(null);
  }, [selectedId, commitItems]);

  const reorderSelected = useCallback(
    (toFront: boolean) => {
      if (!selectedId) return;
      commitItems((prev) => {
        const it = prev.find((i) => i.id === selectedId);
        if (!it) return prev;
        const rest = prev.filter((i) => i.id !== selectedId);
        return toFront ? [...rest, it] : [it, ...rest];
      });
    },
    [selectedId, commitItems]
  );

  const syncStyleFromItem = useCallback((it: AnnotationItem) => {
    setToolStyle((s) => {
      switch (it.type) {
        case 'pen':
          return { ...s, color: it.color, strokeWidth: it.width };
        case 'highlighter':
          return { ...s, color: it.color, highlighterWidth: it.width };
        case 'text':
          return { ...s, color: it.color, fontSize: Math.round(it.fontSize), fontFamily: it.fontFamily, bold: it.bold, textBgEnabled: it.bgEnabled, textBgColor: it.bgColor };
        case 'sticky':
          return { ...s, stickyTheme: it.theme };
        case 'badge':
          return { ...s, color: it.color };
        case 'image':
          return s;
        default:
          return { ...s, color: it.strokeColor, strokeWidth: it.strokeWidth, fillColor: it.fillColor, fillOpacity: it.fillOpacity, dashed: it.dashed };
      }
    });
  }, []);

  const handleChangeStyle = useCallback(
    (patch: Partial<ToolStyle>) => {
      setToolStyle((s) => ({ ...s, ...patch }));
      if (!selectedId || activeTool !== 'select') return;
      commitItems(
        (prev) =>
          prev.map((it) => {
            if (it.id !== selectedId) return it;
            switch (it.type) {
              case 'pen':
                return { ...it, color: patch.color ?? it.color, width: patch.strokeWidth ?? it.width };
              case 'highlighter':
                return { ...it, color: patch.color ?? it.color, width: patch.highlighterWidth ?? it.width };
              case 'text':
                return {
                  ...it,
                  color: patch.color ?? it.color,
                  fontSize: patch.fontSize ?? it.fontSize,
                  fontFamily: patch.fontFamily ?? it.fontFamily,
                  bold: patch.bold ?? it.bold,
                  bgEnabled: patch.textBgEnabled ?? it.bgEnabled,
                  bgColor: patch.textBgColor ?? it.bgColor,
                };
              case 'sticky':
                return { ...it, theme: patch.stickyTheme ?? it.theme };
              case 'badge':
                return { ...it, color: patch.color ?? it.color };
              case 'image':
                return it;
              default:
                return {
                  ...it,
                  strokeColor: patch.color ?? it.strokeColor,
                  strokeWidth: patch.strokeWidth ?? it.strokeWidth,
                  fillColor: patch.fillColor ?? it.fillColor,
                  fillOpacity: patch.fillOpacity ?? it.fillOpacity,
                  dashed: patch.dashed ?? it.dashed,
                };
            }
          }),
        `style:${selectedId}:${Object.keys(patch).join(',')}`
      );
    },
    [selectedId, activeTool, commitItems]
  );

  const handleClearPage = useCallback(() => {
    if (activePage.items.length === 0) return;
    setSelectedId(null);
    setEditingItemId(null);
    commitItems(() => []);
    showToast('Page cleared', { action: { label: 'Undo', run: () => stepHistory(-1) } });
  }, [activePage.items.length, commitItems, showToast, stepHistory]);

  const selectTool = useCallback(
    (tool: ToolType) => {
      if (editingItemId) finishEditing();
      setActiveTool(tool);
      if (tool !== 'select') setSelectedId(null);
    },
    [editingItemId, finishEditing]
  );

  /* ---------------- action dispatcher (keyboard, global hotkeys) ---------------- */
  const runAction = (id: ActionId) => {
    const tool = TOOL_ACTIONS[id];
    if (tool) {
      selectTool(tool);
      return;
    }
    switch (id) {
      case 'tool.curtain':
        setCurtain((c) => ({ ...c, enabled: !c.enabled }));
        break;
      case 'insert.image':
        openImagePicker();
        break;
      case 'rec.toggle':
        if (recState === 'idle' || recState === 'countdown') handleStartRecording();
        else handleStopRecording();
        break;
      case 'rec.pause':
        if (isLive) handlePauseResumeRecording();
        break;
      case 'mic.toggle':
        setMicMuted((m) => {
          showToast(m ? 'Microphone on' : 'Microphone muted');
          return !m;
        });
        break;
      case 'cam.toggle':
        setRecSettings((s) => ({ ...s, webcamEnabled: !s.webcamEnabled }));
        break;
      case 'page.prev':
        goToPage(activePageIndex - 1);
        break;
      case 'page.next':
        goToPage(activePageIndex + 1);
        break;
      case 'page.first':
        goToPage(0);
        break;
      case 'page.last':
        goToPage(pages.length - 1);
        break;
      case 'page.newBlank':
        handleInsertBlankAfter(activePageIndex);
        break;
      case 'page.moveUp':
        if (activePageIndex > 0) handleMovePage(activePageIndex, activePageIndex - 1);
        break;
      case 'page.moveDown':
        if (activePageIndex < pages.length - 1) handleMovePage(activePageIndex, activePageIndex + 2);
        break;
      case 'page.clear':
        handleClearPage();
        break;
      case 'edit.undo':
        stepHistory(-1);
        break;
      case 'edit.redo':
        stepHistory(1);
        break;
      case 'edit.duplicate':
        handleDuplicateSelected();
        break;
      case 'edit.delete':
        handleDeleteSelected();
        break;
      case 'edit.bringFront':
        reorderSelected(true);
        break;
      case 'edit.sendBack':
        reorderSelected(false);
        break;
      case 'view.zoomIn':
        zoomAt(0.15);
        break;
      case 'view.zoomOut':
        zoomAt(-0.15);
        break;
      case 'view.zoomReset':
        setCamera({ zoom: 1, panX: 0, panY: 0 });
        break;
      case 'view.spread':
        if (Object.keys(pdfDocs).length) changeLayout(pdfLayout === 'single' ? 'spread' : 'single');
        else showToast('Two-page view needs a PDF. Add one first.');
        break;
      case 'view.focus':
        setFocusMode((f) => !f);
        break;
      case 'view.fullscreen':
        toggleFullscreen().catch(() => {});
        break;
      case 'view.pagesPanel':
        setFocusMode(false);
        setShowPagesSidebar((v) => !v);
        break;
      case 'view.drawer':
        setFocusMode(false);
        setShowPresenterDrawer((v) => !v);
        break;
      case 'view.theme':
        setThemePref(theme === 'dark' ? 'light' : 'dark');
        break;
      case 'file.save':
        handleSaveProject();
        break;
      case 'file.open':
        openLessonPicker();
        break;
      case 'file.openPdf':
        openPdfPicker();
        break;
      case 'file.exportPng':
        handleExportPng();
        break;
      case 'app.shortcuts':
        setShortcutsOpen(true);
        break;
      case 'app.settings':
        setSettingsOpen(true);
        break;
    }
  };

  const actionsRef = useRef({
    run: runAction,
    stopRecording: handleStopRecording,
    finishEditing,
    cancelCountdown,
    recState,
    editingItemId,
    selectedId,
    selectedItem,
    modalOpen: false,
    commitItems,
  });
  actionsRef.current = {
    run: runAction,
    stopRecording: handleStopRecording,
    finishEditing,
    cancelCountdown,
    recState,
    editingItemId,
    selectedId,
    selectedItem,
    modalOpen: settingsOpen || shortcutsOpen,
    commitItems,
  };

  const lookup = useMemo(() => buildLookup(keymap), [keymap]);
  const lastRunRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const fire = (id: ActionId) => {
      const now = performance.now();
      // The same physical press can arrive both as an OS hotkey and a DOM key event
      if (now - (lastRunRef.current[id] || 0) < 180) return;
      lastRunRef.current[id] = now;
      actionsRef.current.run(id);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const a = actionsRef.current;
      if (a.modalOpen || (e.defaultPrevented && !(e as unknown as Record<string, boolean>)[GUARDED])) return;
      const typing = isTextEntryTarget(e.target);

      if (e.key === 'Escape') {
        if (a.recState === 'countdown') a.cancelCountdown();
        else if (a.editingItemId) a.finishEditing();
        else {
          setSelectedId(null);
          if (!typing) setFocusMode(false);
        }
        if (typing) (e.target as HTMLElement).blur();
        return;
      }

      if (!typing && e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) setSpacePanning(true);
        return;
      }

      const combo = eventToCombo(e);
      if (!combo) return;
      const id = lookup.get(combo);
      if (id) {
        const def = ACTION_BY_ID[id];
        if (typing && !def.allowWhileTyping) return;
        e.preventDefault();
        if (e.repeat && !def.repeat) return;
        fire(id);
        return;
      }
      if (typing) return;

      // Copy a board object (Ctrl+C); paste is handled by the paste event
      if (combo === 'Ctrl+KeyC' && a.selectedItem) {
        clipboardRef.current = JSON.parse(JSON.stringify(a.selectedItem));
        return;
      }

      // Fixed arrow behaviour: nudge the selection, otherwise turn pages left/right
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (a.selectedId) {
          const step = e.shiftKey ? 10 : 1;
          const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
          const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
          const sid = a.selectedId;
          a.commitItems((prev) => prev.map((i) => (i.id === sid ? moveItem(i, dx, dy) : i)), `nudge:${sid}`);
        } else if (e.code === 'ArrowLeft') fire('page.prev');
        else if (e.code === 'ArrowRight') fire('page.next');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePanning(false);
    };
    // Releasing Space in another window used to leave the board stuck in pan mode
    const onBlur = () => setSpacePanning(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [lookup]);

  // Mouse clicks on toolbar buttons shouldn't keep focus (Space / Enter would re-trigger them)
  useEffect(() => {
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return;
      if (el.tagName === 'BUTTON' || (el.tagName === 'INPUT' && ['range', 'checkbox', 'color'].includes((el as HTMLInputElement).type))) {
        if (!el.closest('.modal-card')) setTimeout(() => el.blur(), 0);
      }
    };
    window.addEventListener('pointerup', onPointerUp, true);
    return () => window.removeEventListener('pointerup', onPointerUp, true);
  }, []);

  // OS-wide recording hotkeys (desktop app, opt-in)
  useEffect(() => {
    if (!isDesktop) return;
    if (!globalHotkeys) {
      setGlobalHotkeys([]).catch(() => {});
      setGlobalHotkeyErrors([]);
      return;
    }
    const bindings: { accelerator: string; onPress: () => void }[] = [];
    for (const a of ACTIONS.filter((x) => x.globalCapable)) {
      for (const combo of keymap[a.id] || []) {
        const acc = comboToAccelerator(combo);
        if (acc) {
          bindings.push({
            accelerator: acc,
            onPress: () => {
              const now = performance.now();
              if (now - (lastRunRef.current[a.id] || 0) < 180) return;
              lastRunRef.current[a.id] = now;
              actionsRef.current.run(a.id);
            },
          });
        }
      }
    }
    setGlobalHotkeys(bindings)
      .then(setGlobalHotkeyErrors)
      .catch(() => setGlobalHotkeyErrors([]));
    return () => {
      setGlobalHotkeys([]).catch(() => {});
    };
  }, [globalHotkeys, keymap]);

  /* ---------------- native desktop shell: menu bar, title bar theme, close ---------------- */
  useEffect(() => {
    setNativeTheme(theme).catch(() => {});
  }, [theme]);

  const anyPdf = Object.keys(pdfDocs).length > 0;
  const canUndo = activePage.historyIndex > 0;
  const canRedo = activePage.historyIndex < activePage.history.length - 1;
  const menuSelectRef = useRef<(id: string) => void>(() => {});
  menuSelectRef.current = (id: string) => {
    switch (id) {
      case 'menu.new':
        newLesson();
        return;
      case 'menu.exit':
        closeWindow();
        return;
      case 'menu.recordingsFolder':
        if (recordingsDirLabel) openPath(recordingsDirLabel);
        return;
      case 'menu.about':
        messageNative(
          'LessonBoard 1.0.0\n\nWhiteboard and PDF studio for recording video lessons.\n\nPress ? at any time to see and change keyboard shortcuts.',
          'About LessonBoard'
        );
        return;
      default:
        if (id in ACTION_BY_ID) runAction(id as ActionId);
    }
  };

  useEffect(() => {
    const k = (id: ActionId) => primaryLabel(keymap, id);
    const item = (id: ActionId, text: string, enabled = true) => ({ kind: 'item' as const, id, text, accel: k(id), enabled });
    const check = (id: ActionId, text: string, checked: boolean, enabled = true) => ({
      kind: 'check' as const,
      id,
      text,
      accel: k(id),
      checked,
      enabled,
    });
    const sep = { kind: 'sep' as const };
    const recording = recState === 'recording' || recState === 'paused';
    const spec: MenuSpec[] = [
      {
        text: '&File',
        items: [
          { kind: 'item', id: 'menu.new', text: 'New lesson' },
          item('file.open', 'Open lesson…'),
          sep,
          item('file.openPdf', 'Add PDF…'),
          item('insert.image', 'Insert image…'),
          sep,
          item('file.save', 'Save lesson as…'),
          item('file.exportPng', 'Export slide as PNG…'),
          sep,
          { kind: 'item', id: 'menu.recordingsFolder', text: 'Open recordings folder' },
          sep,
          { kind: 'item', id: 'menu.exit', text: 'Exit', accel: 'Alt+F4' },
        ],
      },
      {
        text: '&Edit',
        items: [
          item('edit.undo', 'Undo', canUndo),
          item('edit.redo', 'Redo', canRedo),
          sep,
          item('edit.duplicate', 'Duplicate', !!selectedId),
          item('edit.delete', 'Delete', !!selectedId),
          item('edit.bringFront', 'Bring to front', !!selectedId),
          item('edit.sendBack', 'Send to back', !!selectedId),
          sep,
          item('page.clear', 'Clear page', activePage.items.length > 0),
        ],
      },
      {
        text: '&View',
        items: [
          check('view.pagesPanel', 'Pages panel', showPagesSidebar && !focusMode),
          check('view.drawer', 'Studio panel', showPresenterDrawer && !focusMode),
          check('view.focus', 'Focus mode', focusMode),
          sep,
          check('view.spread', 'Two-page PDF view', pdfLayout !== 'single', anyPdf),
          sep,
          item('view.zoomIn', 'Zoom in'),
          item('view.zoomOut', 'Zoom out'),
          item('view.zoomReset', 'Actual size'),
          sep,
          check('view.theme', 'Dark theme', theme === 'dark'),
          item('view.fullscreen', 'Full screen'),
        ],
      },
      {
        text: '&Page',
        items: [
          item('page.prev', 'Previous page', activePageIndex > 0),
          item('page.next', 'Next page', activePageIndex < pages.length - 1),
          item('page.first', 'First page', activePageIndex > 0),
          item('page.last', 'Last page', activePageIndex < pages.length - 1),
          sep,
          item('page.newBlank', 'New blank board'),
          item('page.moveUp', 'Move page up', activePageIndex > 0),
          item('page.moveDown', 'Move page down', activePageIndex < pages.length - 1),
        ],
      },
      {
        text: '&Record',
        items: [
          item('rec.toggle', recording ? 'Stop recording' : recState === 'countdown' ? 'Cancel countdown' : 'Start recording'),
          item('rec.pause', recState === 'paused' ? 'Resume recording' : 'Pause recording', recording),
          sep,
          check('mic.toggle', 'Mute microphone', micMuted),
          check('cam.toggle', 'Webcam', recSettings.webcamEnabled),
          sep,
          item('app.settings', 'Recording settings…'),
        ],
      },
      {
        text: '&Help',
        items: [item('app.shortcuts', 'Keyboard shortcuts…'), sep, { kind: 'item', id: 'menu.about', text: 'About LessonBoard' }],
      },
    ];
    const t = setTimeout(() => {
      installMenu(spec, (id) => menuSelectRef.current(id)).catch((err) => console.error('Menu error:', err));
    }, 120);
    return () => clearTimeout(t);
  }, [
    keymap,
    canUndo,
    canRedo,
    selectedId,
    activePage.items.length,
    showPagesSidebar,
    showPresenterDrawer,
    focusMode,
    pdfLayout,
    anyPdf,
    theme,
    activePageIndex,
    pages.length,
    recState,
    micMuted,
    recSettings.webcamEnabled,
  ]);

  // Closing the window: finish a running recording first, flush the autosave.
  const closeGuardRef = useRef<() => Promise<boolean>>(async () => true);
  closeGuardRef.current = async () => {
    const live = recState === 'recording' || recState === 'paused';
    if (live) {
      const ok = await confirmNative('A recording is still running. Stop it, save the video, and quit?', {
        title: 'Quit LessonBoard',
        okLabel: 'Stop and quit',
        cancelLabel: 'Keep recording',
      });
      if (!ok) return false;
      await handleStopRecording();
    } else if (recState === 'countdown') {
      cancelCountdown();
    }
    try {
      await autosaveNowRef.current();
    } catch {
      // closing anyway
    }
    return true;
  };
  useEffect(() => {
    let off: (() => void) | undefined;
    let disposed = false;
    onWindowClose(() => closeGuardRef.current()).then((fn) => {
      if (disposed) fn();
      else off = fn;
    });
    return () => {
      disposed = true;
      off?.();
    };
  }, []);

  /* ---------------- pointer interactions ---------------- */
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    // Keep focus where it is (the text editor would otherwise blur and vanish), but
    // take it away from sidebar fields so tool shortcuts work again.
    e.preventDefault();
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae !== document.body && !ae.classList.contains('inline-editor-overlay') && !ae.closest('.sticky-editor')) ae.blur();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // synthetic pointers
    }

    const stagePt = clientToStage(e.clientX, e.clientY);
    const worldPt = stageToWorld(stagePt);
    pointerStageRef.current = stagePt;

    if (recSettings.showClickRipples && activeTool !== 'laser' && activeTool !== 'spotlight') {
      clickRipplesRef.current.push({ x: stagePt.x, y: stagePt.y, t: performance.now(), color: toolStyle.color });
    }

    if (curtain.enabled && Math.abs(stagePt.y - curtain.positionY * STAGE_HEIGHT) <= 24) {
      dragModeRef.current = { kind: 'drag-curtain' };
      return;
    }

    if (recSettings.webcamEnabled && webcamStreamRef.current) {
      const wx = recSettings.webcamPos.x * STAGE_WIDTH;
      const wy = recSettings.webcamPos.y * STAGE_HEIGHT;
      const halfW = (recSettings.webcamShape === 'circle' ? recSettings.webcamSize : recSettings.webcamSize * 1.33) / 2;
      const halfH = recSettings.webcamSize / 2;
      if (Math.abs(stagePt.x - wx) <= halfW && Math.abs(stagePt.y - wy) <= halfH) {
        dragModeRef.current = { kind: 'drag-webcam', offsetX: stagePt.x - wx, offsetY: stagePt.y - wy };
        return;
      }
    }

    if (editingItemId) finishEditing();

    if (spacePanning || activeTool === 'pan' || e.button === 1) {
      dragModeRef.current = { kind: 'pan', startClientX: e.clientX, startClientY: e.clientY, startPanX: camera.panX, startPanY: camera.panY };
      return;
    }

    if (activeTool === 'laser') {
      laserTrailRef.current.push({ x: stagePt.x, y: stagePt.y, t: performance.now() });
      dragModeRef.current = { kind: 'laser' };
      return;
    }
    if (activeTool === 'spotlight') return;

    if (activeTool === 'select') {
      if (selectedItem) {
        const handle = hitTestResizeHandle(getItemBounds(selectedItem), worldPt, 16 / camera.zoom);
        if (handle) {
          dragModeRef.current = { kind: 'resize-item', id: selectedItem.id, handle, lastWorld: worldPt, moved: false };
          return;
        }
      }
      const hit = findTopmostHit(activePage.items, worldPt);
      if (hit) {
        setSelectedId(hit.id);
        if (hit.id !== selectedId) syncStyleFromItem(hit);
        dragModeRef.current = { kind: 'move-item', id: hit.id, lastWorld: worldPt, moved: false };
      } else {
        setSelectedId(null);
      }
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      setSelectedId(null);
      const stroke: StrokeItem = {
        id: crypto.randomUUID(),
        type: activeTool,
        points: [worldPt],
        color: toolStyle.color,
        width: activeTool === 'highlighter' ? toolStyle.highlighterWidth : toolStyle.strokeWidth,
        opacity: activeTool === 'highlighter' ? 0.36 : 1,
      };
      draftItemRef.current = stroke;
      dragModeRef.current = { kind: 'draw-stroke', item: stroke };
      return;
    }

    if (activeTool === 'eraser') {
      setSelectedId(null);
      const hit = findTopmostHit(activePage.items, worldPt);
      if (hit) replaceItemsSilent((prev) => prev.filter((i) => i.id !== hit.id));
      dragModeRef.current = { kind: 'erase', erasedAny: !!hit };
      return;
    }

    if (SHAPE_TOOLS.has(activeTool)) {
      setSelectedId(null);
      const shape: ShapeItem = {
        id: crypto.randomUUID(),
        type: activeTool as ShapeItem['type'],
        x1: worldPt.x,
        y1: worldPt.y,
        x2: worldPt.x,
        y2: worldPt.y,
        strokeColor: toolStyle.color,
        fillColor: toolStyle.fillColor,
        fillOpacity: toolStyle.fillOpacity,
        strokeWidth: toolStyle.strokeWidth,
        dashed: toolStyle.dashed,
      };
      draftItemRef.current = shape;
      dragModeRef.current = { kind: 'draw-shape', item: shape };
      return;
    }

    if (activeTool === 'text') {
      // Clicking an existing text box edits it instead of stacking a new one on top
      const hit = findTopmostHit(activePage.items, worldPt);
      if (hit && hit.type === 'text') {
        setSelectedId(hit.id);
        setEditingItemId(hit.id);
        return;
      }
      const textItem: TextItem = {
        id: crypto.randomUUID(),
        type: 'text',
        x: worldPt.x,
        y: worldPt.y - toolStyle.fontSize * 0.7,
        width: 380,
        text: '',
        fontSize: toolStyle.fontSize,
        fontFamily: toolStyle.fontFamily,
        bold: toolStyle.bold,
        color: toolStyle.color,
        bgEnabled: toolStyle.textBgEnabled,
        bgColor: toolStyle.textBgColor,
      };
      replaceItemsSilent((prev) => [...prev, textItem]);
      setSelectedId(textItem.id);
      setEditingItemId(textItem.id);
      return;
    }

    if (activeTool === 'sticky') {
      const sticky: StickyNoteItem = {
        id: crypto.randomUUID(),
        type: 'sticky',
        x: worldPt.x - 145,
        y: worldPt.y - 100,
        width: 290,
        height: 200,
        title: 'Grammar tip',
        text: '',
        theme: toolStyle.stickyTheme,
      };
      commitItems((prev) => [...prev, sticky]);
      setSelectedId(sticky.id);
      setEditingItemId(sticky.id);
      setActiveTool('select');
      return;
    }

    if (activeTool === 'badge') {
      const badge: BadgeItem = {
        id: crypto.randomUUID(),
        type: 'badge',
        x: worldPt.x,
        y: worldPt.y,
        number: nextBadgeNum,
        color: toolStyle.color,
        radius: 26,
      };
      commitItems((prev) => [...prev, badge]);
      setNextBadgeNum((n) => n + 1);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const stagePt = clientToStage(e.clientX, e.clientY);
    const worldPt = stageToWorld(stagePt);
    pointerStageRef.current = stagePt;
    if (activeTool === 'spotlight' || activeTool === 'laser' || recSettings.showCursorInStudio) {
      pointerDirtyRef.current = true;
      exportDirtyRef.current = true;
    }

    if (activeTool === 'laser' && !spacePanning) {
      laserTrailRef.current.push({ x: stagePt.x, y: stagePt.y, t: performance.now() });
    }

    const drag = dragModeRef.current;
    if (!drag) return;

    switch (drag.kind) {
      case 'drag-curtain':
        setCurtain((c) => ({ ...c, positionY: Math.max(0.04, Math.min(0.96, stagePt.y / STAGE_HEIGHT)) }));
        return;
      case 'drag-webcam': {
        const nx = Math.max(0.06, Math.min(0.94, (stagePt.x - drag.offsetX) / STAGE_WIDTH));
        const ny = Math.max(0.08, Math.min(0.92, (stagePt.y - drag.offsetY) / STAGE_HEIGHT));
        setRecSettings((s) => ({ ...s, webcamPos: { x: nx, y: ny } }));
        return;
      }
      case 'pan': {
        const sx = STAGE_WIDTH / stageBox.width;
        const sy = STAGE_HEIGHT / stageBox.height;
        setCamera((c) => ({
          ...c,
          panX: drag.startPanX + (e.clientX - drag.startClientX) * sx,
          panY: drag.startPanY + (e.clientY - drag.startClientY) * sy,
        }));
        return;
      }
      case 'draw-stroke': {
        exportDirtyRef.current = true;
        const coalesced = (e.nativeEvent.getCoalescedEvents?.() ?? []) as PointerEvent[];
        const pts = coalesced.length ? coalesced.map((ce) => stageToWorld(clientToStage(ce.clientX, ce.clientY))) : [worldPt];
        for (const p of pts) {
          const last = drag.item.points[drag.item.points.length - 1];
          if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 1.5) drag.item.points.push(p);
        }
        return;
      }
      case 'draw-shape': {
        let x2 = worldPt.x;
        let y2 = worldPt.y;
        if (e.shiftKey) {
          const dx = x2 - drag.item.x1;
          const dy = y2 - drag.item.y1;
          if (drag.item.type === 'line' || drag.item.type === 'arrow' || drag.item.type === 'doubleArrow') {
            const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
            const dist = Math.hypot(dx, dy);
            x2 = drag.item.x1 + Math.cos(angle) * dist;
            y2 = drag.item.y1 + Math.sin(angle) * dist;
          } else {
            const side = Math.max(Math.abs(dx), Math.abs(dy));
            x2 = drag.item.x1 + Math.sign(dx || 1) * side;
            y2 = drag.item.y1 + Math.sign(dy || 1) * side;
          }
        }
        drag.item.x2 = x2;
        drag.item.y2 = y2;
        exportDirtyRef.current = true;
        return;
      }
      case 'erase': {
        const hit = findTopmostHit(activePage.items, worldPt);
        if (hit) {
          drag.erasedAny = true;
          replaceItemsSilent((prev) => prev.filter((i) => i.id !== hit.id));
        }
        return;
      }
      case 'move-item':
      case 'resize-item': {
        const dx = worldPt.x - drag.lastWorld.x;
        const dy = worldPt.y - drag.lastWorld.y;
        if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
          drag.moved = true;
          drag.lastWorld = worldPt;
          replaceItemsSilent((prev) =>
            prev.map((i) => (i.id !== drag.id ? i : drag.kind === 'move-item' ? moveItem(i, dx, dy) : resizeItem(i, drag.handle, dx, dy)))
          );
        }
        return;
      }
    }
  };

  const handlePointerUp = () => {
    const drag = dragModeRef.current;
    dragModeRef.current = null;
    if (!drag) return;
    if (drag.kind === 'draw-stroke') {
      const finished = drag.item;
      draftItemRef.current = null;
      commitItems((prev) => [...prev, finished]);
    } else if (drag.kind === 'draw-shape') {
      const finished = drag.item;
      draftItemRef.current = null;
      if (Math.hypot(finished.x2 - finished.x1, finished.y2 - finished.y1) > 6) commitItems((prev) => [...prev, finished]);
    } else if (drag.kind === 'erase' && drag.erasedAny) {
      commitItems((prev) => [...prev]);
    } else if ((drag.kind === 'move-item' || drag.kind === 'resize-item') && drag.moved) {
      commitItems((prev) => [...prev]);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const worldPt = stageToWorld(clientToStage(e.clientX, e.clientY));
    const hit = findTopmostHit(activePage.items, worldPt);
    if (hit && (hit.type === 'text' || hit.type === 'sticky')) {
      setSelectedId(hit.id);
      setEditingItemId(hit.id);
    }
  };

  // Wheel: Ctrl+wheel zooms at the cursor, plain wheel pans when zoomed in.
  // Registered natively (non-passive) so the browser page itself doesn't zoom too.
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  useEffect(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      const stagePt = clientToStage(e.clientX, e.clientY);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAt(cameraRef.current.zoom * Math.exp(-e.deltaY * 0.0022), stagePt, true);
      } else if (cameraRef.current.zoom !== 1) {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        const k = STAGE_WIDTH / r.width;
        setCamera((c) => ({ ...c, panX: c.panX - e.deltaX * k, panY: c.panY - e.deltaY * k }));
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [clientToStage, zoomAt]);

  /* ---------------- drag & drop onto the stage ---------------- */
  const dragDepth = useRef(0);
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setIsDragOver(false);
    const files = [...(e.dataTransfer.files || [])];
    if (!files.length) return;
    const canvas = liveCanvasRef.current;
    let world: Point | undefined;
    if (canvas) {
      const r = canvas.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        world = stageToWorld(clientToStage(e.clientX, e.clientY));
      }
    }
    importFiles(files, { kind: 'stage', world });
  };

  /* ---------------- panel resizing ---------------- */
  const startResize = (which: 'pages' | 'drawer') => (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = which === 'pages' ? pagesWidth : drawerWidth;
    const onMove = (ev: PointerEvent) => {
      const d = ev.clientX - startX;
      if (which === 'pages') setPagesWidth(Math.max(140, Math.min(360, startW + d)));
      else setDrawerWidth(Math.max(260, Math.min(520, startW - d)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('resizing');
    };
    document.body.classList.add('resizing');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  /* ---------------- derived ---------------- */
  const stageCursor = useMemo(() => {
    if (spacePanning || activeTool === 'pan') return dragModeRef.current?.kind === 'pan' ? 'grabbing' : 'grab';
    if (activeTool === 'select') return 'default';
    if (activeTool === 'text') return 'text';
    if (activeTool === 'laser' || activeTool === 'spotlight') return 'none';
    return 'crosshair';
  }, [spacePanning, activeTool]);

  const editingItem = useMemo(() => activePage.items.find((i) => i.id === editingItemId) || null, [activePage.items, editingItemId]);
  const hasPdf = Object.keys(pdfDocs).length > 0;
  const pagesVisible = showPagesSidebar && !focusMode;
  const drawerVisible = showPresenterDrawer && !focusMode;
  const recordingsDirLabel = recSettings.recordingsDir || defaultRecDir;

  const chooseRecordingsDir = async () => {
    const dir = await pickFolder(recordingsDirLabel);
    if (dir) setRecSettings((s) => ({ ...s, recordingsDir: dir }));
  };

  /* ---------------- render ---------------- */
  return (
    <div className={`app-shell ${focusMode ? 'focus-mode' : ''}`}>
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = '';
          if (files.length) importFiles(files, { kind: 'stage' });
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = '';
          if (files.length) addImagesToActivePage(files);
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) loadLessonFile(f);
        }}
      />
      <video ref={webcamVideoRef} muted playsInline hidden />

      <TopBar
        keymap={keymap}
        lessonTitle={lessonTitle}
        onLessonTitleChange={setLessonTitle}
        showPagesSidebar={pagesVisible}
        onTogglePagesSidebar={() => runAction('view.pagesPanel')}
        showPresenterDrawer={drawerVisible}
        onTogglePresenterDrawer={() => runAction('view.drawer')}
        onOpenPdfClick={openPdfPicker}
        onAddBlankPage={() => handleInsertBlankAfter(activePageIndex)}
        onSaveProject={handleSaveProject}
        onLoadProjectClick={openLessonPicker}
        onExportPng={handleExportPng}
        canUndo={activePage.historyIndex > 0}
        canRedo={activePage.historyIndex < activePage.history.length - 1}
        onUndo={() => stepHistory(-1)}
        onRedo={() => stepHistory(1)}
        onClearPage={handleClearPage}
        micMuted={micMuted}
        micAvailable={micAvailable}
        getMicLevel={getMicLevel}
        onToggleMicMute={() => {
          if (recSettings.micEnabled && !micAvailable) {
            setMicRetry((n) => n + 1);
            setSettingsOpen(true);
            return;
          }
          setMicMuted((m) => !m);
        }}
        webcamEnabled={recSettings.webcamEnabled}
        onToggleWebcam={() => setRecSettings((s) => ({ ...s, webcamEnabled: !s.webcamEnabled }))}
        settings={recSettings}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        theme={theme}
        onToggleTheme={() => setThemePref(theme === 'dark' ? 'light' : 'dark')}
        recState={recState}
        getRecElapsedMs={getRecElapsedMs}
        getRecBytes={getRecBytes}
        onStartRecording={handleStartRecording}
        onPauseResumeRecording={handlePauseResumeRecording}
        onStopRecording={handleStopRecording}
        clipsCount={clips.length}
        onOpenRecordingsTab={() => {
          setFocusMode(false);
          setShowPresenterDrawer(true);
          setDrawerTab('recordings');
        }}
        saveState={saveState}
      />

      <div className="workspace-body">
        <LeftToolbar
          activeTool={activeTool}
          onSelectTool={selectTool}
          curtainEnabled={curtain.enabled}
          onToggleCurtain={() => setCurtain((c) => ({ ...c, enabled: !c.enabled }))}
          onInsertImageClick={openImagePicker}
          keymap={keymap}
        />

        {pagesVisible && (
          <>
            <PageSidebar
              pages={pages}
              activePageIndex={activePageIndex}
              width={pagesWidth}
              thumbFor={thumbFor}
              requestThumb={requestThumb}
              onSelectPage={goToPage}
              onInsertBlankAfter={handleInsertBlankAfter}
              onDuplicatePage={handleDuplicatePage}
              onDeletePage={handleDeletePage}
              onMovePage={handleMovePage}
              onDropFiles={(files, index, placement) => importFiles(files, { kind: 'sidebar', index, placement })}
            />
            <div className="splitter" onPointerDown={startResize('pages')} role="separator" aria-orientation="vertical" aria-label="Resize pages panel" />
          </>
        )}

        <main className="stage-column">
          <PropertiesBar
            activeTool={activeTool}
            style={toolStyle}
            onChangeStyle={handleChangeStyle}
            background={activePage.background}
            onChangeBackground={(bg) => setPages((prev) => prev.map((p, idx) => (idx === activePageIndex ? { ...p, background: bg } : p)))}
            zoom={camera.zoom}
            onZoomIn={() => zoomAt(0.15)}
            onZoomOut={() => zoomAt(-0.15)}
            onZoomReset={() => setCamera({ zoom: 1, panX: 0, panY: 0 })}
            selectedItem={selectedItem}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
            onBringFront={() => reorderSelected(true)}
            onSendBack={() => reorderSelected(false)}
            onResetBadgeCounter={() => setNextBadgeNum(1)}
            nextBadgeNum={nextBadgeNum}
            keymap={keymap}
          />

          <div
            ref={viewportRef}
            className="stage-viewport"
            onDragEnter={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              dragDepth.current += 1;
              setIsDragOver(true);
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }}
            onDragLeave={() => {
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (dragDepth.current === 0) setIsDragOver(false);
            }}
            onDrop={handleDrop}
          >
            <div className="stage-frame-badge">
              {isLive ? (
                <span className={`badge-pill ${recState === 'paused' ? 'warn' : 'live'}`}>{recState === 'paused' ? 'Paused' : 'Recording'}</span>
              ) : (
                <span>16:9 recording frame</span>
              )}
            </div>

            <div className={`stage-frame ${recState === 'recording' ? 'recording-active' : ''}`} style={{ width: stageBox.width, height: stageBox.height }}>
              <canvas
                ref={liveCanvasRef}
                className="stage-canvas"
                style={{ cursor: stageCursor }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => {
                  pointerStageRef.current = null;
                  pointerDirtyRef.current = true;
                  exportDirtyRef.current = true;
                }}
                onDoubleClick={handleDoubleClick}
                aria-label="Lesson board"
              />

              {editingItem && editingItem.type === 'text' &&
                (() => {
                  const pos = worldToViewportPx({ x: editingItem.x, y: editingItem.y });
                  const scale = (stageBox.width / STAGE_WIDTH) * camera.zoom;
                  return (
                    <textarea
                      autoFocus
                      className="inline-editor-overlay"
                      value={editingItem.text}
                      placeholder="Type here…"
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const val = e.target.value;
                        replaceItemsSilent((prev) => prev.map((i) => (i.id === editingItem.id && i.type === 'text' ? { ...i, text: val } : i)));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          finishEditing();
                        }
                      }}
                      onBlur={finishEditing}
                      style={{
                        left: pos.x,
                        top: pos.y,
                        width: Math.max(160, editingItem.width * scale),
                        minHeight: Math.max(36, editingItem.fontSize * 1.6 * scale),
                        fontSize: Math.max(12, editingItem.fontSize * scale),
                        fontFamily: `"${editingItem.fontFamily}", sans-serif`,
                        fontWeight: editingItem.bold ? 700 : 500,
                        color: editingItem.bgEnabled ? editingItem.color : '#ffffff',
                        background: editingItem.bgEnabled ? editingItem.bgColor : 'rgba(15, 23, 42, 0.85)',
                      }}
                    />
                  );
                })()}

              {editingItem && editingItem.type === 'sticky' &&
                (() => {
                  const pos = worldToViewportPx({ x: editingItem.x, y: editingItem.y });
                  const scale = (stageBox.width / STAGE_WIDTH) * camera.zoom;
                  const update = (patch: Partial<StickyNoteItem>) =>
                    replaceItemsSilent((prev) => prev.map((i) => (i.id === editingItem.id && i.type === 'sticky' ? { ...i, ...patch } : i)));
                  return (
                    <div
                      className="sticky-editor"
                      style={{ left: pos.x, top: pos.y, width: Math.max(220, editingItem.width * scale), minHeight: Math.max(150, editingItem.height * scale) }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finishEditing();
                      }}
                    >
                      <input autoFocus className="text-input" value={editingItem.title} placeholder="Title" onChange={(e) => update({ title: e.target.value })} aria-label="Note title" />
                      <textarea className="text-input" value={editingItem.text} placeholder="Note text" onChange={(e) => update({ text: e.target.value })} aria-label="Note text" />
                      <button className="icon-btn primary" onClick={finishEditing}>
                        Done
                      </button>
                    </div>
                  );
                })()}
            </div>

            {isDragOver && (
              <div className="drop-overlay">
                <FileUp size={40} />
                <div className="drop-title">Drop to add</div>
                <div className="drop-sub">PDFs are added after this page · images land where you drop them · .lesson.json opens a lesson</div>
              </div>
            )}
          </div>

          <footer className="stage-bottom-bar">
            <div className="pager">
              <button className="icon-btn" disabled={activePageIndex === 0} onClick={() => goToPage(activePageIndex - 1)} title="Previous page" aria-label="Previous page">
                ‹
              </button>
              <span className="pager-count">
                {activePageIndex + 1} <span>/ {pages.length}</span>
              </span>
              <button
                className="icon-btn"
                disabled={activePageIndex >= pages.length - 1}
                onClick={() => goToPage(activePageIndex + 1)}
                title="Next page"
                aria-label="Next page"
              >
                ›
              </button>
              <span className="pager-label">{activePage.label}</span>
            </div>

            {hasPdf && (
              <div className="segmented small" role="radiogroup" aria-label="PDF page view">
                <button role="radio" aria-checked={pdfLayout === 'single'} className={pdfLayout === 'single' ? 'on' : ''} onClick={() => changeLayout('single')} title="One PDF page at a time">
                  <SquareIcon size={12} />
                  <span>Single</span>
                </button>
                <button role="radio" aria-checked={pdfLayout === 'spread'} className={pdfLayout === 'spread' ? 'on' : ''} onClick={() => changeLayout('spread')} title="Two pages side by side (1–2, 3–4…)">
                  <BookOpen size={12} />
                  <span>Two-page</span>
                </button>
                <button
                  role="radio"
                  aria-checked={pdfLayout === 'spread-cover'}
                  className={pdfLayout === 'spread-cover' ? 'on' : ''}
                  onClick={() => changeLayout('spread-cover')}
                  title="Like a printed book: cover alone, then 2–3, 4–5…"
                >
                  <span>Book</span>
                </button>
              </div>
            )}

            <button className="footer-hints" onClick={() => setShortcutsOpen(true)} title="All keyboard shortcuts">
              <Info size={12} />
              <span>Space pan · Ctrl+wheel zoom · F9 record · ? shortcuts</span>
            </button>
          </footer>
        </main>

        {drawerVisible && (
          <>
            <div className="splitter" onPointerDown={startResize('drawer')} role="separator" aria-orientation="vertical" aria-label="Resize studio panel" />
            <PresenterDrawer
              width={drawerWidth}
              activeTab={drawerTab}
              onChangeTab={setDrawerTab}
              pageLabel={activePage.label}
              speakerNotes={activePage.speakerNotes}
              onChangeSpeakerNotes={(notes) => setPages((prev) => prev.map((p, idx) => (idx === activePageIndex ? { ...p, speakerNotes: notes } : p)))}
              lowerThird={lowerThird}
              onChangeLowerThird={(patch) => setLowerThird((lt) => ({ ...lt, ...patch }))}
              settings={recSettings}
              onChangeSettings={(patch) => setRecSettings((s) => ({ ...s, ...patch }))}
              curtain={curtain}
              onChangeCurtain={(patch) => setCurtain((c) => ({ ...c, ...patch }))}
              clips={clips}
              onDeleteClip={(id) =>
                setClips((prev) => {
                  const target = prev.find((c) => c.id === id);
                  if (target?.url) URL.revokeObjectURL(target.url);
                  return prev.filter((c) => c.id !== id);
                })
              }
              onDownloadClip={(clip) => clip.blob && saveBlobAs(clip.blob, clip.name, [{ name: 'Video', extensions: [clip.name.split('.').pop() || 'webm'] }])}
              onOpenClip={(clip) => clip.filePath && openPath(clip.filePath)}
              onRevealClip={(clip) => clip.filePath && revealPath(clip.filePath)}
              isDesktop={isDesktop}
              recordingsDirLabel={recordingsDirLabel}
              onChooseRecordingsDir={chooseRecordingsDir}
              onOpenRecordingsDir={() => recordingsDirLabel && openPath(recordingsDirLabel)}
            />
          </>
        )}
      </div>

      <RecordingSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={recSettings}
        onChangeSettings={(patch) => setRecSettings((s) => ({ ...s, ...patch }))}
        audioDevices={audioDevices}
        videoDevices={videoDevices}
        onRefreshDevices={() => {
          refreshDevices();
          setMicRetry((n) => n + 1);
        }}
        themePref={themePref}
        onChangeThemePref={setThemePref}
        onOpenShortcuts={() => {
          setSettingsOpen(false);
          setShortcutsOpen(true);
        }}
        isRecording={isLive || recState === 'countdown'}
        isDesktop={isDesktop}
        recordingsDirLabel={recordingsDirLabel}
        onChooseRecordingsDir={chooseRecordingsDir}
        micError={micError}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        keymap={keymap}
        onChange={setKeymap}
        isDesktop={isDesktop}
        globalHotkeys={globalHotkeys}
        onToggleGlobalHotkeys={() => setGlobalHotkeysPref((v) => !v)}
        globalHotkeyErrors={globalHotkeyErrors}
      />

      {countdownNum !== null && (
        <div className="countdown-overlay" onClick={cancelCountdown}>
          <div key={countdownNum} className="countdown-number">
            {countdownNum}
          </div>
          <div className="countdown-hint">Esc or click to cancel</div>
        </div>
      )}

      {toast && (
        <div className={`toast ${toast.tone === 'error' ? 'error' : ''}`} role="status" aria-live="polite">
          <span>{toast.msg}</span>
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                toast.action?.run();
                setToast(null);
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
