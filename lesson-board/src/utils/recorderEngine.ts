import { RecordedClip, RecordingSettings, RESOLUTION_SPECS } from '../types';

export interface BestCodecInfo {
  mimeType: string;
  extension: string;
  label: string;
}

export function detectBestVideoCodec(): BestCodecInfo {
  const candidates: BestCodecInfo[] = [
    { mimeType: 'video/mp4;codecs=avc1.640028,mp4a.40.2', extension: 'mp4', label: 'MP4 (H.264 High + AAC)' },
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4', label: 'MP4 (H.264 + AAC)' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm', label: 'WebM (VP9 + Opus)' },
    { mimeType: 'video/webm;codecs=h264,opus', extension: 'webm', label: 'WebM (H.264 + Opus)' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WebM (VP8 + Opus)' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WebM (Default)' },
  ];

  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm', label: 'Unsupported' };
  }

  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    } catch {
      // ignore unsupported check errors
    }
  }
  return { mimeType: '', extension: 'webm', label: 'Browser Default' };
}

export class AudioMixerController {
  private audioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micGainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private destNode: MediaStreamAudioDestinationNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private muted = false;
  private keepAlive: ConstantSourceNode | null = null;
  /** Human-readable reason the last microphone start failed */
  lastError: string | null = null;

  /**
   * Audio graph with a silent constant source always connected. Chrome's MediaRecorder
   * waits for audio samples before it writes anything; a destination with no active input
   * (no mic, a muted or blocked mic) produces none, which used to give 0-byte videos.
   */
  private ensureGraph(): { ctx: AudioContext; dest: MediaStreamAudioDestinationNode } {
    if (!this.audioCtx || this.audioCtx.state === 'closed' || !this.destNode) {
      this.audioCtx = new AudioContext({ sampleRate: 48000 });
      this.destNode = this.audioCtx.createMediaStreamDestination();
      this.keepAlive = this.audioCtx.createConstantSource();
      this.keepAlive.offset.value = 0;
      this.keepAlive.connect(this.destNode);
      this.keepAlive.start();
    }
    return { ctx: this.audioCtx, dest: this.destNode };
  }

  /** Call right before recording: guarantees a live (possibly silent) audio track. */
  async prepareForRecording(): Promise<MediaStream> {
    const { ctx, dest } = this.ensureGraph();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // ignore
      }
    }
    return dest.stream;
  }

  async initMic(deviceId: string, noiseSuppression: boolean, gain = 1): Promise<MediaStream | null> {
    this.stopMic();
    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: noiseSuppression,
          noiseSuppression,
          autoGainControl: noiseSuppression,
          sampleRate: 48000,
          channelCount: 2,
        },
        video: false,
      };
      this.lastError = null;
      this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
      const { ctx } = this.ensureGraph();
      const src = ctx.createMediaStreamSource(this.micStream);

      this.micGainNode = ctx.createGain();
      this.micGainNode.gain.value = this.muted ? 0 : gain;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.dataArray = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      src.connect(this.micGainNode);
      this.micGainNode.connect(this.analyser);
      this.micGainNode.connect(this.destNode!);

      return this.micStream;
    } catch (err) {
      const name = (err as DOMException)?.name;
      this.lastError =
        name === 'NotAllowedError'
          ? 'Microphone permission was blocked. Allow microphone access for LessonBoard, then press Refresh.'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'No microphone was found. Plug one in and press Refresh.'
            : name === 'NotReadableError'
              ? 'The microphone is busy in another app. Close that app and press Refresh.'
              : 'The microphone could not be started.';
      return null;
    }
  }

  attachExternalAudioStream(stream: MediaStream) {
    const { ctx, dest } = this.ensureGraph();
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length > 0) {
      const src = ctx.createMediaStreamSource(new MediaStream(audioTracks));
      src.connect(dest);
    }
  }

  getMixedAudioStream(): MediaStream | null {
    return this.destNode?.stream ?? null;
  }

  setGain(gain: number) {
    if (this.micGainNode && this.audioCtx) {
      this.micGainNode.gain.setTargetAtTime(this.muted ? 0 : gain, this.audioCtx.currentTime, 0.02);
    }
  }

  setMuted(muted: boolean, currentGain: number) {
    this.muted = muted;
    if (this.micGainNode && this.audioCtx) {
      this.micGainNode.gain.setTargetAtTime(muted ? 0 : currentGain, this.audioCtx.currentTime, 0.015);
    }
  }

  hasMic(): boolean {
    return !!this.micStream;
  }

  getLevel(): number {
    if (!this.analyser || !this.dataArray || this.muted) return 0;
    this.analyser.getByteTimeDomainData(this.dataArray);
    let sumSq = 0;
    for (let i = 0; i < this.dataArray.length; i++) {
      const norm = (this.dataArray[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / this.dataArray.length);
    return Math.min(1, rms * 3.5);
  }

  stopMic() {
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.micGainNode = null;
    this.analyser = null;
    this.destNode = null;
    this.keepAlive = null;
    this.dataArray = null;
  }
}

/** Where encoded chunks go while recording. */
export interface RecordingSink {
  write(chunk: Blob): void;
  finish(): Promise<{ blob?: Blob; url?: string; filePath?: string; size: number }>;
}

/** Browser build: keep chunks in memory. */
export class MemorySink implements RecordingSink {
  private chunks: Blob[] = [];
  constructor(private mimeType: string) {}
  write(chunk: Blob) {
    this.chunks.push(chunk);
  }
  async finish() {
    const blob = new Blob(this.chunks, { type: this.mimeType || this.chunks[0]?.type || 'video/webm' });
    this.chunks = [];
    return { blob, url: URL.createObjectURL(blob), size: blob.size };
  }
}

/**
 * Desktop build: stream each chunk straight to a file on disk, in order.
 * Memory stays flat no matter how long the lesson is, and a crash keeps everything
 * recorded up to the last second.
 */
export class DiskSink implements RecordingSink {
  private queue: Promise<void> = Promise.resolve();
  private size = 0;
  failed: string | null = null;
  constructor(
    private fileId: number,
    readonly filePath: string,
    private writeChunk: (id: number, bytes: Uint8Array) => Promise<void>,
    private close: (id: number) => Promise<void>,
    private onError: (msg: string) => void
  ) {}
  write(chunk: Blob) {
    this.queue = this.queue.then(async () => {
      if (this.failed) return;
      try {
        const bytes = new Uint8Array(await chunk.arrayBuffer());
        await this.writeChunk(this.fileId, bytes);
        this.size += bytes.length;
      } catch (err) {
        this.failed = String(err);
        this.onError(this.failed);
      }
    });
  }
  async finish() {
    await this.queue;
    try {
      await this.close(this.fileId);
    } catch {
      // already closed
    }
    return { filePath: this.filePath, size: this.size };
  }
}

export interface ActiveRecorderSession {
  recorder: MediaRecorder;
  displayStream: MediaStream | null;
  canvasTrack: CanvasCaptureMediaStreamTrack | null;
  codec: BestCodecInfo;
  sink: RecordingSink;
  startedAt: number;
  pausedAccumMs: number;
  pausedAt: number | null;
  estimatedBytes: number;
  fileName: string;
}

export async function startStudioRecording(params: {
  settings: RecordingSettings;
  exportCanvas: HTMLCanvasElement;
  audioMixer: AudioMixerController;
  codec: BestCodecInfo;
  /** Called once capture is granted, so a cancelled screen picker never creates a file */
  createSink: () => Promise<RecordingSink>;
  fileName: string;
  onDataChunk?: (totalBytes: number) => void;
  onDisplayEnded?: () => void;
}): Promise<ActiveRecorderSession> {
  const { settings, exportCanvas, audioMixer, codec, createSink, fileName, onDataChunk, onDisplayEnded } =
    params;

  let videoStream: MediaStream;
  let displayStream: MediaStream | null = null;
  let canvasTrack: CanvasCaptureMediaStreamTrack | null = null;

  if (settings.mode === 'screen') {
    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: settings.fps, max: settings.fps } },
      audio: settings.systemAudio,
    });
    videoStream = displayStream;
    const vTrack = displayStream.getVideoTracks()[0];
    if (vTrack && onDisplayEnded) vTrack.addEventListener('ended', onDisplayEnded);
    if (settings.systemAudio && displayStream.getAudioTracks().length > 0) {
      audioMixer.attachExternalAudioStream(displayStream);
    }
  } else {
    // Frames are pushed explicitly (track.requestFrame) by the worker-driven frame clock,
    // so capture keeps going even when the window is in the background.
    videoStream = exportCanvas.captureStream(0);
    canvasTrack = (videoStream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack) ?? null;
  }

  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
  const mixedAudio = await audioMixer.prepareForRecording();
  combinedTracks.push(...mixedAudio.getAudioTracks());

  const options: MediaRecorderOptions & { videoKeyFrameIntervalDuration?: number } = {
    videoBitsPerSecond: Math.round(settings.bitrateMbps * 1_000_000),
    audioBitsPerSecond: 192_000,
    // A keyframe every 2 s: MP4 fragments get flushed steadily (live size readout, disk
    // streaming, crash safety) and editors can seek/cut the file precisely.
    videoKeyFrameIntervalDuration: 2000,
  };
  if (codec.mimeType) options.mimeType = codec.mimeType;

  let sink: RecordingSink;
  try {
    sink = await createSink();
  } catch (err) {
    displayStream?.getTracks().forEach((t) => t.stop());
    canvasTrack?.stop();
    throw err;
  }

  const recorder = new MediaRecorder(new MediaStream(combinedTracks), options);
  const session: ActiveRecorderSession = {
    recorder,
    displayStream,
    canvasTrack,
    codec,
    sink,
    startedAt: Date.now(),
    pausedAccumMs: 0,
    pausedAt: null,
    estimatedBytes: 0,
    fileName,
  };

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      sink.write(e.data);
      session.estimatedBytes += e.data.size;
      onDataChunk?.(session.estimatedBytes);
    }
  };

  // 1s timeslice: small chunks keep memory/disk writes smooth and the size readout live
  recorder.start(1000);
  return session;
}

export function stopStudioRecording(
  session: ActiveRecorderSession,
  settings: RecordingSettings
): Promise<RecordedClip> {
  return new Promise((resolve) => {
    const finish = async () => {
      session.displayStream?.getTracks().forEach((t) => t.stop());
      session.canvasTrack?.stop();
      const now = Date.now();
      const extraPaused = session.pausedAt ? now - session.pausedAt : 0;
      const durationMs = Math.max(500, now - session.startedAt - session.pausedAccumMs - extraPaused);
      const out = await session.sink.finish();
      const mimeType = session.codec.mimeType || 'video/webm';
      const resLabel =
        settings.mode === 'screen'
          ? 'Screen'
          : `${RESOLUTION_SPECS[settings.resolution].width}×${RESOLUTION_SPECS[settings.resolution].height}`;
      resolve({
        id: crypto.randomUUID(),
        name: session.fileName,
        url: out.url,
        blob: out.blob,
        filePath: out.filePath,
        mimeType,
        durationMs,
        sizeBytes: out.size,
        createdAt: Date.now(),
        resolution: resLabel,
        fps: settings.fps,
      });
    };

    if (session.recorder.state === 'inactive') {
      finish();
      return;
    }
    session.recorder.onstop = () => {
      finish();
    };
    session.recorder.stop();
  });
}

export function recordingFileName(lessonTitle: string, ext: string): string {
  const safeTitle = (lessonTitle || 'Lesson')
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 48);
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `${safeTitle || 'Lesson'}_${stamp}.${ext}`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
