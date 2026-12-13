import React from 'react';
import { Keyboard, Mic, Monitor, Palette, Settings2, Video } from 'lucide-react';
import { RecordingSettings, RESOLUTION_SPECS, ResolutionPreset, ThemePref } from '../types';
import { detectBestVideoCodec } from '../utils/recorderEngine';
import { Modal } from './Modal';

interface RecordingSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: RecordingSettings;
  onChangeSettings: (patch: Partial<RecordingSettings>) => void;
  audioDevices: MediaDeviceInfo[];
  videoDevices: MediaDeviceInfo[];
  onRefreshDevices: () => void;
  themePref: ThemePref;
  onChangeThemePref: (t: ThemePref) => void;
  onOpenShortcuts: () => void;
  isRecording: boolean;
  isDesktop: boolean;
  recordingsDirLabel: string;
  onChooseRecordingsDir: () => void;
  micError: string | null;
}

const Switch: React.FC<{ on: boolean; onToggle: () => void; label: string; disabled?: boolean }> = ({ on, onToggle, label, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    className={`switch ${on ? 'on' : ''}`}
    onClick={onToggle}
  />
);

export const RecordingSettingsModal: React.FC<RecordingSettingsModalProps> = (p) => {
  const { settings, onChangeSettings } = p;
  const codec = detectBestVideoCodec();
  const locked = p.isRecording;

  return (
    <Modal open={p.open} onClose={p.onClose} title="Settings" icon={<Settings2 size={18} className="accent-icon" />} width={660}>
      <section className="card-box">
        <div className="card-title">
          <span className="title-with-icon">
            <Palette size={15} /> Appearance
          </span>
        </div>
        <div className="field-row-inline">
          <span className="field-label">Theme</span>
          <div className="segmented" role="radiogroup" aria-label="Theme">
            {(['system', 'light', 'dark'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={p.themePref === t} className={p.themePref === t ? 'on' : ''} onClick={() => p.onChangeThemePref(t)}>
                {t === 'system' ? 'Match system' : t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </div>
        <div className="field-row-inline">
          <span className="field-label">Keyboard shortcuts</span>
          <button className="icon-btn" onClick={p.onOpenShortcuts}>
            <Keyboard size={14} />
            <span>Customize…</span>
          </button>
        </div>
      </section>

      {locked && <div className="notice">Recording is in progress. Capture settings unlock when you stop.</div>}

      <section className="card-box">
        <div className="card-title">
          <span className="title-with-icon">
            <Monitor size={15} /> What to record
          </span>
          <span className="badge-pill ok">{codec.label}</span>
        </div>
        <div className="choice-grid">
          <button
            className={`choice-card ${settings.mode === 'studio-canvas' ? 'on' : ''}`}
            onClick={() => onChangeSettings({ mode: 'studio-canvas' })}
            disabled={locked}
            aria-pressed={settings.mode === 'studio-canvas'}
          >
            <span className="choice-title">The board only (recommended)</span>
            <span className="choice-desc">A clean 16:9 video of the board, PDF, drawings, laser and webcam. No toolbars or panels.</span>
          </button>
          <button
            className={`choice-card ${settings.mode === 'screen' ? 'on' : ''}`}
            onClick={() => onChangeSettings({ mode: 'screen' })}
            disabled={locked}
            aria-pressed={settings.mode === 'screen'}
          >
            <span className="choice-title">Screen or window</span>
            <span className="choice-desc">Capture your whole screen or another app, with system sound and microphone.</span>
          </button>
        </div>
      </section>

      <section className="card-box">
        <div className="card-title">
          <span className="title-with-icon">
            <Video size={15} /> Video quality
          </span>
        </div>
        {settings.mode === 'studio-canvas' && (
          <div className="field-row-inline">
            <span className="field-label">Resolution</span>
            <select
              className="select-compact"
              value={settings.resolution}
              disabled={locked}
              onChange={(e) => {
                const res = e.target.value as ResolutionPreset;
                onChangeSettings({ resolution: res, bitrateMbps: RESOLUTION_SPECS[res].defaultBitrateMbps });
              }}
            >
              {(Object.keys(RESOLUTION_SPECS) as ResolutionPreset[]).map((key) => (
                <option key={key} value={key}>
                  {RESOLUTION_SPECS[key].label} · {RESOLUTION_SPECS[key].width}×{RESOLUTION_SPECS[key].height}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field-row-inline">
          <span className="field-label">Frame rate</span>
          <div className="segmented" role="radiogroup" aria-label="Frame rate">
            {([30, 60] as const).map((fps) => (
              <button key={fps} role="radio" aria-checked={settings.fps === fps} className={settings.fps === fps ? 'on' : ''} disabled={locked} onClick={() => onChangeSettings({ fps })}>
                {fps} fps
              </button>
            ))}
          </div>
        </div>
        <div className="field-row-inline">
          <span className="field-label">
            Bitrate <b>{settings.bitrateMbps} Mbps</b>
          </span>
          <input
            type="range"
            min={2}
            max={30}
            step={1}
            value={settings.bitrateMbps}
            disabled={locked}
            onChange={(e) => onChangeSettings({ bitrateMbps: Number(e.target.value) })}
            className="range-wide"
            aria-label="Video bitrate"
          />
        </div>
        {settings.mode === 'studio-canvas' && settings.resolution === '4k' && (
          <p className="hint">4K needs a fast computer. If the video stutters, use 1440p or 1080p.</p>
        )}
        <div className="field-row-inline">
          <span className="field-label">3-2-1 countdown</span>
          <Switch on={settings.countdown} onToggle={() => onChangeSettings({ countdown: !settings.countdown })} label="Countdown before recording" />
        </div>
        {p.isDesktop && (
          <div className="field-row-inline">
            <span className="field-label">Save folder</span>
            <span className="path-inline" title={p.recordingsDirLabel}>
              {p.recordingsDirLabel || 'Videos\\LessonBoard'}
            </span>
            <button className="icon-btn" onClick={p.onChooseRecordingsDir} disabled={locked}>
              Change…
            </button>
          </div>
        )}
      </section>

      <section className="card-box">
        <div className="card-title">
          <span className="title-with-icon">
            <Mic size={15} /> Microphone & camera
          </span>
          <button className="icon-btn" onClick={p.onRefreshDevices}>
            Refresh
          </button>
        </div>
        {p.micError && <div className="notice warn">{p.micError}</div>}
        <div className="field-row-inline">
          <span className="field-label">Record microphone</span>
          <Switch on={settings.micEnabled} disabled={locked} onToggle={() => onChangeSettings({ micEnabled: !settings.micEnabled })} label="Record microphone" />
        </div>
        {settings.micEnabled && (
          <>
            <div className="field-row-inline">
              <span className="field-label">Microphone</span>
              <select
                className="select-compact device-select"
                value={settings.micDeviceId}
                disabled={locked}
                onChange={(e) => onChangeSettings({ micDeviceId: e.target.value })}
              >
                <option value="">System default</option>
                {p.audioDevices.map((d, idx) => (
                  <option key={d.deviceId || idx} value={d.deviceId}>
                    {d.label || `Microphone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-row-inline">
              <span className="field-label">Mic level {Math.round(settings.micGain * 100)}%</span>
              <input
                type="range"
                min={0.2}
                max={2}
                step={0.05}
                value={settings.micGain}
                onChange={(e) => onChangeSettings({ micGain: Number(e.target.value) })}
                className="range-wide"
                aria-label="Microphone level"
              />
            </div>
            <div className="field-row-inline">
              <span className="field-label">Noise suppression & echo cancelling</span>
              <Switch
                on={settings.noiseSuppression}
                disabled={locked}
                onToggle={() => onChangeSettings({ noiseSuppression: !settings.noiseSuppression })}
                label="Noise suppression"
              />
            </div>
          </>
        )}
        {settings.mode === 'screen' && (
          <div className="field-row-inline">
            <span className="field-label">Record computer sound</span>
            <Switch on={settings.systemAudio} disabled={locked} onToggle={() => onChangeSettings({ systemAudio: !settings.systemAudio })} label="Record computer sound" />
          </div>
        )}
        <div className="field-row-inline">
          <span className="field-label">Camera</span>
          <select
            className="select-compact device-select"
            value={settings.webcamDeviceId}
            onChange={(e) => onChangeSettings({ webcamDeviceId: e.target.value })}
          >
            <option value="">System default</option>
            {p.videoDevices.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId}>
                {d.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
        </div>
      </section>
    </Modal>
  );
};
