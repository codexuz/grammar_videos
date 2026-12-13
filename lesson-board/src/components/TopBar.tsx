import React from 'react';
import {
  Camera,
  CameraOff,
  FilePlus2,
  FolderOpen,
  ImageDown,
  Keyboard,
  Mic,
  MicOff,
  Moon,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Settings2,
  Square,
  Sun,
  Trash2,
  Undo2,
  Video,
} from 'lucide-react';
import { RecordingSettings } from '../types';
import { Keymap, titleWithShortcut } from '../keymap';
import { MicMeter, RecClock } from './LiveMeters';

export type RecState = 'idle' | 'countdown' | 'recording' | 'paused';

interface TopBarProps {
  keymap: Keymap;
  lessonTitle: string;
  onLessonTitleChange: (val: string) => void;
  showPagesSidebar: boolean;
  onTogglePagesSidebar: () => void;
  showPresenterDrawer: boolean;
  onTogglePresenterDrawer: () => void;
  onOpenPdfClick: () => void;
  onAddBlankPage: () => void;
  onSaveProject: () => void;
  onLoadProjectClick: () => void;
  onExportPng: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearPage: () => void;
  micMuted: boolean;
  micAvailable: boolean;
  getMicLevel: () => number;
  onToggleMicMute: () => void;
  webcamEnabled: boolean;
  onToggleWebcam: () => void;
  settings: RecordingSettings;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  recState: RecState;
  getRecElapsedMs: () => number;
  getRecBytes: () => number;
  onStartRecording: () => void;
  onPauseResumeRecording: () => void;
  onStopRecording: () => void;
  clipsCount: number;
  onOpenRecordingsTab: () => void;
  saveState: 'saved' | 'saving' | 'idle';
}

export const TopBar: React.FC<TopBarProps> = (p) => {
  const { keymap, recState, settings } = p;
  const isLive = recState === 'recording' || recState === 'paused';
  const micOff = p.micMuted || !settings.micEnabled || !p.micAvailable;
  const modeBadge =
    settings.mode === 'studio-canvas' ? `${settings.resolution.toUpperCase()} · ${settings.fps}` : `Screen · ${settings.fps}`;

  return (
    <header className="topbar">
      <div className="topbar-group">
        <button
          className={`icon-btn ${p.showPagesSidebar ? 'active' : ''}`}
          onClick={p.onTogglePagesSidebar}
          title={titleWithShortcut(keymap, 'view.pagesPanel')}
          aria-label="Pages panel"
          aria-pressed={p.showPagesSidebar}
        >
          <PanelLeft size={16} />
        </button>

        <div className="brand" aria-hidden>
          <span className="brand-mark">LB</span>
        </div>

        <div className="title-block">
          <input
            className="lesson-name-input"
            value={p.lessonTitle}
            onChange={(e) => p.onLessonTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            placeholder="Untitled lesson"
            aria-label="Lesson title (used for file names)"
            title="Lesson title — used for video and file names"
          />
          <span className={`save-state ${p.saveState}`} aria-live="polite">
            {p.saveState === 'saving' ? 'Saving…' : p.saveState === 'saved' ? 'Saved on this device' : ''}
          </span>
        </div>

        <div className="divider-v" />

        <button className="icon-btn primary" onClick={p.onOpenPdfClick} title={titleWithShortcut(keymap, 'file.openPdf')}>
          <FilePlus2 size={14} />
          <span>Add PDF</span>
        </button>
        <button className="icon-btn" onClick={p.onAddBlankPage} title={titleWithShortcut(keymap, 'page.newBlank')}>
          <Plus size={14} />
          <span className="hide-md">Board</span>
        </button>
        <button className="icon-btn" onClick={p.onLoadProjectClick} title={titleWithShortcut(keymap, 'file.open')} aria-label="Open lesson file">
          <FolderOpen size={15} />
        </button>
        <button className="icon-btn" onClick={p.onSaveProject} title={titleWithShortcut(keymap, 'file.save')} aria-label="Save lesson file">
          <Save size={15} />
        </button>
        <button className="icon-btn" onClick={p.onExportPng} title={titleWithShortcut(keymap, 'file.exportPng')} aria-label="Export slide as PNG">
          <ImageDown size={15} />
        </button>
      </div>

      <div className="topbar-group">
        <button className="icon-btn" onClick={p.onUndo} disabled={!p.canUndo} title={titleWithShortcut(keymap, 'edit.undo')} aria-label="Undo">
          <Undo2 size={16} />
        </button>
        <button className="icon-btn" onClick={p.onRedo} disabled={!p.canRedo} title={titleWithShortcut(keymap, 'edit.redo')} aria-label="Redo">
          <Redo2 size={16} />
        </button>
        <button className="icon-btn" onClick={p.onClearPage} title="Clear this page's annotations (undo brings them back)" aria-label="Clear page">
          <Trash2 size={15} />
        </button>
      </div>

      <div className="topbar-group">
        <button
          className={`mic-pill ${micOff ? 'muted' : ''}`}
          onClick={p.onToggleMicMute}
          title={
            !p.micAvailable && settings.micEnabled
              ? 'Microphone unavailable — check permissions in Settings'
              : titleWithShortcut(keymap, 'mic.toggle', p.micMuted ? 'Unmute microphone' : 'Mute microphone')
          }
          aria-label={p.micMuted ? 'Unmute microphone' : 'Mute microphone'}
          aria-pressed={p.micMuted}
        >
          {micOff ? <MicOff size={14} /> : <Mic size={14} />}
          <MicMeter getLevel={p.getMicLevel} active={!micOff} />
        </button>

        <button
          className={`icon-btn ${p.webcamEnabled ? 'active' : ''}`}
          onClick={p.onToggleWebcam}
          title={titleWithShortcut(keymap, 'cam.toggle', 'Webcam overlay')}
          aria-label="Webcam overlay"
          aria-pressed={p.webcamEnabled}
        >
          {p.webcamEnabled ? <Camera size={16} /> : <CameraOff size={16} />}
        </button>

        <button className="icon-btn" onClick={p.onOpenSettings} title={titleWithShortcut(keymap, 'app.settings')}>
          <Settings2 size={15} />
          <span className="mode-badge">{modeBadge}</span>
        </button>
        <button className="icon-btn" onClick={p.onOpenShortcuts} title={titleWithShortcut(keymap, 'app.shortcuts')} aria-label="Keyboard shortcuts">
          <Keyboard size={16} />
        </button>
        <button
          className="icon-btn"
          onClick={p.onToggleTheme}
          title={titleWithShortcut(keymap, 'view.theme', p.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme')}
          aria-label="Toggle theme"
        >
          {p.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <div className="divider-v" />

        {!isLive ? (
          <button
            className="rec-btn"
            onClick={p.onStartRecording}
            title={titleWithShortcut(keymap, 'rec.toggle', recState === 'countdown' ? 'Cancel countdown' : 'Start recording')}
          >
            <span className="rec-dot" />
            <span>{recState === 'countdown' ? 'Cancel' : 'Record'}</span>
          </button>
        ) : (
          <div className="rec-live" role="status">
            <span className={`rec-dot ${recState === 'paused' ? 'paused' : 'live'}`} />
            <RecClock getElapsedMs={p.getRecElapsedMs} getBytes={p.getRecBytes} />
            <button
              className="icon-btn"
              onClick={p.onPauseResumeRecording}
              title={titleWithShortcut(keymap, 'rec.pause', recState === 'paused' ? 'Resume' : 'Pause')}
              aria-label={recState === 'paused' ? 'Resume recording' : 'Pause recording'}
            >
              {recState === 'paused' ? <Play size={15} /> : <Pause size={15} />}
            </button>
            <button className="icon-btn stop-btn" onClick={p.onStopRecording} title={titleWithShortcut(keymap, 'rec.toggle', 'Stop and save')}>
              <Square size={12} fill="currentColor" />
              <span>Stop</span>
            </button>
          </div>
        )}

        {p.clipsCount > 0 && (
          <button className="icon-btn" onClick={p.onOpenRecordingsTab} title="Recorded videos" aria-label={`${p.clipsCount} recorded videos`}>
            <Video size={15} />
            <span>{p.clipsCount}</span>
          </button>
        )}

        <button
          className={`icon-btn ${p.showPresenterDrawer ? 'active' : ''}`}
          onClick={p.onTogglePresenterDrawer}
          title={titleWithShortcut(keymap, 'view.drawer', 'Script, studio overlays & videos')}
          aria-label="Studio panel"
          aria-pressed={p.showPresenterDrawer}
        >
          <PanelRight size={16} />
        </button>
      </div>
    </header>
  );
};
