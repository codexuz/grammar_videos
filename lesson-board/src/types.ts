export type ToolType =
  | 'select'
  | 'pan'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'doubleArrow'
  | 'rect'
  | 'ellipse'
  | 'callout'
  | 'text'
  | 'sticky'
  | 'badge'
  | 'laser'
  | 'spotlight';

export type BoardBackground =
  | 'white'
  | 'cream'
  | 'dark'
  | 'chalk'
  | 'dot-grid'
  | 'square-grid'
  | 'lined';

export type StickyTheme = 'yellow' | 'mint' | 'sky' | 'rose' | 'lavender';

export interface Point {
  x: number;
  y: number;
}

export interface StrokeItem {
  id: string;
  type: 'pen' | 'highlighter';
  points: Point[];
  color: string;
  width: number;
  opacity: number;
}

export interface ShapeItem {
  id: string;
  type: 'line' | 'arrow' | 'doubleArrow' | 'rect' | 'ellipse' | 'callout';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeColor: string;
  fillColor: string;
  fillOpacity: number;
  strokeWidth: number;
  dashed: boolean;
}

export interface TextItem {
  id: string;
  type: 'text';
  x: number;
  y: number;
  width: number;
  text: string;
  fontSize: number;
  fontFamily: 'Inter' | 'Caveat' | 'JetBrains Mono';
  bold: boolean;
  color: string;
  bgEnabled: boolean;
  bgColor: string;
}

export interface StickyNoteItem {
  id: string;
  type: 'sticky';
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  text: string;
  theme: StickyTheme;
}

export interface BadgeItem {
  id: string;
  type: 'badge';
  x: number;
  y: number;
  number: number;
  color: string;
  radius: number;
}

export interface ImageItem {
  id: string;
  type: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
}

export type AnnotationItem =
  | StrokeItem
  | ShapeItem
  | TextItem
  | StickyNoteItem
  | BadgeItem
  | ImageItem;

export interface LessonPage {
  id: string;
  kind: 'blank' | 'pdf' | 'image';
  label: string;
  /** Which loaded PDF document this page comes from */
  pdfId?: string;
  pdfPageNumber?: number;
  /** Right-hand page when shown as a two-page spread */
  pdfPageNumber2?: number;
  imageSrc?: string;
  background: BoardBackground;
  items: AnnotationItem[];
  history: AnnotationItem[][];
  historyIndex: number;
  speakerNotes: string;
}

export type ResolutionPreset = '720p' | '1080p' | '1440p' | '4k';

export interface ResolutionSpec {
  label: string;
  width: number;
  height: number;
  defaultBitrateMbps: number;
}

export const RESOLUTION_SPECS: Record<ResolutionPreset, ResolutionSpec> = {
  '720p': { label: '720p HD (Lite)', width: 1280, height: 720, defaultBitrateMbps: 4 },
  '1080p': { label: '1080p Full HD (YouTube)', width: 1920, height: 1080, defaultBitrateMbps: 10 },
  '1440p': { label: '1440p 2K QHD', width: 2560, height: 1440, defaultBitrateMbps: 16 },
  '4k': { label: '2160p 4K Ultra', width: 3840, height: 2160, defaultBitrateMbps: 24 },
};

export interface RecordingSettings {
  mode: 'studio-canvas' | 'screen';
  resolution: ResolutionPreset;
  fps: 30 | 60;
  bitrateMbps: number;
  countdown: boolean;
  micEnabled: boolean;
  micDeviceId: string;
  micGain: number;
  noiseSuppression: boolean;
  systemAudio: boolean;
  webcamEnabled: boolean;
  webcamDeviceId: string;
  webcamShape: 'circle' | 'rounded' | 'rect';
  webcamSize: number; // px relative to 1920 stage width
  webcamPos: { x: number; y: number }; // normalized 0..1 center on stage
  webcamMirror: boolean;
  webcamBorderColor: string;
  showClickRipples: boolean;
  showCursorInStudio: boolean;
  /** Desktop only: folder recordings stream into ('' = Videos/LessonBoard) */
  recordingsDir: string;
}

export type PdfLayoutMode = 'single' | 'spread' | 'spread-cover';
export type ThemePref = 'system' | 'light' | 'dark';

export interface LowerThirdConfig {
  visible: boolean;
  title: string;
  subtitle: string;
  accentColor: string;
  position: 'bottom-left' | 'bottom-center' | 'top-left';
}

export interface CurtainState {
  enabled: boolean;
  /** Fraction of stage covered from bottom (0 = hidden at bottom, 1 = full cover) */
  positionY: number;
  fromTop: boolean;
}

export interface RecordedClip {
  id: string;
  name: string;
  /** In-memory clip (browser build) */
  url?: string;
  blob?: Blob;
  /** Clip streamed straight to disk (desktop build) */
  filePath?: string;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
  createdAt: number;
  resolution: string;
  fps: number;
}

export interface ToolStyle {
  color: string;
  fillColor: string;
  fillOpacity: number;
  strokeWidth: number;
  highlighterWidth: number;
  dashed: boolean;
  fontSize: number;
  fontFamily: 'Inter' | 'Caveat' | 'JetBrains Mono';
  bold: boolean;
  textBgEnabled: boolean;
  textBgColor: string;
  stickyTheme: StickyTheme;
  laserColor: string;
}

export interface LaserTrailPoint {
  x: number;
  y: number;
  t: number;
}

export interface ClickRipple {
  x: number;
  y: number;
  t: number;
  color: string;
}

export interface CameraTransform {
  zoom: number;
  panX: number;
  panY: number;
}

export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;

export const STICKY_THEMES: Record<
  StickyTheme,
  { bg: string; header: string; border: string; text: string; label: string }
> = {
  yellow: {
    bg: '#fef3c7',
    header: '#fde047',
    border: '#eab308',
    text: '#422006',
    label: 'Amber',
  },
  mint: {
    bg: '#d1fae5',
    header: '#6ee7b7',
    border: '#10b981',
    text: '#064e3b',
    label: 'Mint',
  },
  sky: {
    bg: '#e0f2fe',
    header: '#7dd3fc',
    border: '#0284c7',
    text: '#0c4a6e',
    label: 'Sky',
  },
  rose: {
    bg: '#ffe4e6',
    header: '#fda4af',
    border: '#e11d48',
    text: '#4c0519',
    label: 'Rose',
  },
  lavender: {
    bg: '#ede9fe',
    header: '#c4b5fd',
    border: '#7c3aed',
    text: '#2e1065',
    label: 'Violet',
  },
};

export const COLOR_SWATCHES = [
  '#ef4444', // red
  '#f97316', // orange
  '#eab308', // yellow
  '#22c55e', // green
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#0f172a', // slate-900
  '#ffffff', // white
];
