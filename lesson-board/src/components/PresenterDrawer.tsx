import React, { useState } from 'react';
import { Camera, Download, ExternalLink, FileText, Film, FolderOpen, Layers, PanelTopClose, Trash2 } from 'lucide-react';
import { CurtainState, LowerThirdConfig, RecordedClip, RecordingSettings } from '../types';
import { formatBytes, formatDuration } from '../utils/recorderEngine';

export type DrawerTab = 'notes' | 'overlays' | 'recordings';

interface PresenterDrawerProps {
  width: number;
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  pageLabel: string;
  speakerNotes: string;
  onChangeSpeakerNotes: (notes: string) => void;
  lowerThird: LowerThirdConfig;
  onChangeLowerThird: (patch: Partial<LowerThirdConfig>) => void;
  settings: RecordingSettings;
  onChangeSettings: (patch: Partial<RecordingSettings>) => void;
  curtain: CurtainState;
  onChangeCurtain: (patch: Partial<CurtainState>) => void;
  clips: RecordedClip[];
  onDeleteClip: (id: string) => void;
  onDownloadClip: (clip: RecordedClip) => void;
  onOpenClip: (clip: RecordedClip) => void;
  onRevealClip: (clip: RecordedClip) => void;
  isDesktop: boolean;
  recordingsDirLabel: string;
  onChooseRecordingsDir: () => void;
  onOpenRecordingsDir: () => void;
}

const Switch: React.FC<{ on: boolean; onToggle: () => void; label: string }> = ({ on, onToggle, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={onToggle} />
);

export const PresenterDrawer: React.FC<PresenterDrawerProps> = (p) => {
  const [notesFontSize, setNotesFontSize] = useState(() => Number(localStorage.getItem('lessonboard.notesSize')) || 16);
  const setSize = (n: number) => {
    setNotesFontSize(n);
    localStorage.setItem('lessonboard.notesSize', String(n));
  };
  const { settings, lowerThird, curtain } = p;

  return (
    <aside className="presenter-drawer" style={{ width: p.width }} aria-label="Studio panel">
      <div className="drawer-tabs" role="tablist">
        {(
          [
            ['notes', <FileText size={14} key="i" />, 'Script'],
            ['overlays', <Layers size={14} key="i" />, 'Studio'],
            ['recordings', <Film size={14} key="i" />, `Videos${p.clips.length ? ` ${p.clips.length}` : ''}`],
          ] as const
        ).map(([id, icon, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={p.activeTab === id}
            className={`drawer-tab ${p.activeTab === id ? 'active' : ''}`}
            onClick={() => p.onChangeTab(id)}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="drawer-content">
        {p.activeTab === 'notes' && (
          <>
            <div className="drawer-section-head">
              <div>
                <div className="section-title">Script · {p.pageLabel}</div>
                <div className="section-sub">Only you see this. It never appears in the studio recording.</div>
              </div>
            </div>
            <textarea
              className="notes-textarea"
              style={{ fontSize: notesFontSize }}
              value={p.speakerNotes}
              onChange={(e) => p.onChangeSpeakerNotes(e.target.value)}
              placeholder={'Talking points for this page…\n\n• Hook\n• The rule\n• Two example sentences\n• Common mistake'}
              aria-label={`Script for ${p.pageLabel}`}
            />
            <div className="field-row-inline">
              <span className="field-label">Text size</span>
              <input
                type="range"
                min={12}
                max={30}
                value={notesFontSize}
                onChange={(e) => setSize(Number(e.target.value))}
                className="range-compact"
                aria-label="Script text size"
              />
            </div>
          </>
        )}

        {p.activeTab === 'overlays' && (
          <>
            <section className="card-box">
              <div className="card-title">
                <span>Lower-third title</span>
                <Switch on={lowerThird.visible} onToggle={() => p.onChangeLowerThird({ visible: !lowerThird.visible })} label="Show lower-third title" />
              </div>
              <div className="field-row">
                <label className="field-label" htmlFor="lt-title">Title</label>
                <input
                  id="lt-title"
                  className="text-input"
                  value={lowerThird.title}
                  onChange={(e) => p.onChangeLowerThird({ title: e.target.value })}
                  placeholder="Present Perfect vs Past Simple"
                />
              </div>
              <div className="field-row">
                <label className="field-label" htmlFor="lt-sub">Subtitle</label>
                <input
                  id="lt-sub"
                  className="text-input"
                  value={lowerThird.subtitle}
                  onChange={(e) => p.onChangeLowerThird({ subtitle: e.target.value })}
                  placeholder="Lesson 4 · Grammar"
                />
              </div>
              <div className="field-row-inline">
                <span className="field-label">Position</span>
                <select
                  className="select-compact"
                  value={lowerThird.position}
                  onChange={(e) => {
                    p.onChangeLowerThird({ position: e.target.value as LowerThirdConfig['position'] });
                    e.target.blur();
                  }}
                >
                  <option value="bottom-left">Bottom left</option>
                  <option value="bottom-center">Bottom centre</option>
                  <option value="top-left">Top left</option>
                </select>
              </div>
              <div className="field-row-inline">
                <span className="field-label">Accent</span>
                <label className="color-well">
                  <input type="color" value={lowerThird.accentColor} onChange={(e) => p.onChangeLowerThird({ accentColor: e.target.value })} aria-label="Accent colour" />
                </label>
              </div>
            </section>

            <section className="card-box">
              <div className="card-title">
                <span className="title-with-icon">
                  <Camera size={14} /> Webcam overlay
                </span>
                <Switch on={settings.webcamEnabled} onToggle={() => p.onChangeSettings({ webcamEnabled: !settings.webcamEnabled })} label="Show webcam" />
              </div>
              <div className="field-row-inline">
                <span className="field-label">Shape</span>
                <div className="segmented" role="radiogroup" aria-label="Webcam shape">
                  {(['circle', 'rounded', 'rect'] as const).map((s) => (
                    <button key={s} role="radio" aria-checked={settings.webcamShape === s} className={settings.webcamShape === s ? 'on' : ''} onClick={() => p.onChangeSettings({ webcamShape: s })}>
                      {s === 'circle' ? 'Circle' : s === 'rounded' ? 'Rounded' : 'Square'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field-row-inline">
                <span className="field-label">Size</span>
                <input
                  type="range"
                  min={160}
                  max={480}
                  value={settings.webcamSize}
                  onChange={(e) => p.onChangeSettings({ webcamSize: Number(e.target.value) })}
                  className="range-compact"
                  aria-label="Webcam size"
                />
              </div>
              <div className="field-row-inline">
                <span className="field-label">Mirror</span>
                <Switch on={settings.webcamMirror} onToggle={() => p.onChangeSettings({ webcamMirror: !settings.webcamMirror })} label="Mirror webcam" />
              </div>
              <div className="field-row-inline">
                <span className="field-label">Ring colour</span>
                <label className="color-well">
                  <input type="color" value={settings.webcamBorderColor} onChange={(e) => p.onChangeSettings({ webcamBorderColor: e.target.value })} aria-label="Ring colour" />
                </label>
              </div>
              <p className="hint">Drag the webcam bubble on the board to move it.</p>
            </section>

            <section className="card-box">
              <div className="card-title">
                <span className="title-with-icon">
                  <PanelTopClose size={14} /> Presenter effects
                </span>
              </div>
              <div className="field-row-inline">
                <span className="field-label">Reveal curtain</span>
                <Switch on={curtain.enabled} onToggle={() => p.onChangeCurtain({ enabled: !curtain.enabled })} label="Reveal curtain" />
              </div>
              {curtain.enabled && (
                <>
                  <div className="field-row-inline">
                    <span className="field-label">Covers from</span>
                    <div className="segmented" role="radiogroup" aria-label="Curtain direction">
                      <button role="radio" aria-checked={!curtain.fromTop} className={!curtain.fromTop ? 'on' : ''} onClick={() => p.onChangeCurtain({ fromTop: false })}>
                        Bottom
                      </button>
                      <button role="radio" aria-checked={curtain.fromTop} className={curtain.fromTop ? 'on' : ''} onClick={() => p.onChangeCurtain({ fromTop: true })}>
                        Top
                      </button>
                    </div>
                  </div>
                  <div className="field-row-inline">
                    <span className="field-label">Position</span>
                    <input
                      type="range"
                      min={0.05}
                      max={0.95}
                      step={0.01}
                      value={curtain.positionY}
                      onChange={(e) => p.onChangeCurtain({ positionY: Number(e.target.value) })}
                      className="range-compact"
                      aria-label="Curtain position"
                    />
                  </div>
                </>
              )}
              <div className="field-row-inline">
                <span className="field-label">Click ripples</span>
                <Switch on={settings.showClickRipples} onToggle={() => p.onChangeSettings({ showClickRipples: !settings.showClickRipples })} label="Click ripples" />
              </div>
              <div className="field-row-inline">
                <span className="field-label">Show cursor in video</span>
                <Switch on={settings.showCursorInStudio} onToggle={() => p.onChangeSettings({ showCursorInStudio: !settings.showCursorInStudio })} label="Show cursor in video" />
              </div>
            </section>
          </>
        )}

        {p.activeTab === 'recordings' && (
          <>
            {p.isDesktop && (
              <section className="card-box compact">
                <div className="field-label">Recordings are saved to</div>
                <div className="path-line" title={p.recordingsDirLabel}>
                  {p.recordingsDirLabel || 'Videos\\LessonBoard'}
                </div>
                <div className="btn-row">
                  <button className="icon-btn" onClick={p.onOpenRecordingsDir}>
                    <FolderOpen size={14} />
                    <span>Open folder</span>
                  </button>
                  <button className="icon-btn" onClick={p.onChooseRecordingsDir}>
                    Change…
                  </button>
                </div>
              </section>
            )}
            {p.clips.length === 0 ? (
              <div className="empty-state">
                <Film size={28} />
                <div className="empty-title">No recordings yet</div>
                <p>
                  Press <b>Record</b> or <span className="kbd">F9</span> to capture the board as a clean 16:9 video.
                  {p.isDesktop ? ' Videos are written to disk as you record.' : ' Finished clips show up here to play and download.'}
                </p>
              </div>
            ) : (
              p.clips.map((clip) => (
                <article key={clip.id} className="clip-card">
                  {clip.url ? (
                    <video className="clip-video" src={clip.url} controls playsInline preload="metadata" />
                  ) : (
                    <button className="clip-video clip-placeholder" onClick={() => p.onOpenClip(clip)} title="Play in your video player">
                      <Film size={26} />
                      <span>Play</span>
                    </button>
                  )}
                  <div className="clip-meta">
                    <div className="clip-name">{clip.name}</div>
                    <div className="pill-row">
                      <span className="badge-pill">{clip.resolution}</span>
                      <span className="badge-pill">{clip.fps} fps</span>
                      <span className="badge-pill">{formatDuration(clip.durationMs)}</span>
                      <span className="badge-pill">{formatBytes(clip.sizeBytes)}</span>
                    </div>
                    <div className="btn-row">
                      {clip.filePath ? (
                        <>
                          <button className="icon-btn primary grow" onClick={() => p.onRevealClip(clip)}>
                            <FolderOpen size={14} />
                            <span>Show in folder</span>
                          </button>
                          <button className="icon-btn" onClick={() => p.onOpenClip(clip)} title="Open in video player" aria-label="Open in video player">
                            <ExternalLink size={14} />
                          </button>
                        </>
                      ) : (
                        <button className="icon-btn primary grow" onClick={() => p.onDownloadClip(clip)}>
                          <Download size={14} />
                          <span>Save video</span>
                        </button>
                      )}
                      <button
                        className="icon-btn danger-soft"
                        onClick={() => p.onDeleteClip(clip.id)}
                        title={clip.filePath ? 'Remove from list (file stays on disk)' : 'Delete clip'}
                        aria-label="Remove clip"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </>
        )}
      </div>
    </aside>
  );
};
