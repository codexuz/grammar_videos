/**
 * A frame clock driven by a Web Worker timer, with back-pressure.
 *
 * requestAnimationFrame stops or slows to a crawl when the window is minimised, covered or
 * in the background, which used to freeze studio recordings. Worker timers keep ticking.
 *
 * The worker never sends a new tick until the previous one has been handled ("ack").
 * A plain setInterval would queue ticks whenever a frame takes longer than the interval
 * (slow GPU, 4K, software rendering): the backlog then starves the main thread and the
 * whole app stops responding to the mouse and keyboard. With back-pressure the recording
 * simply drops to the frame rate the machine can sustain, and input always gets a turn.
 */
const WORKER_SRC = `
let interval = 0, timer = null, last = 0;
function schedule() {
  const now = performance.now();
  const wait = Math.max(4, interval - (now - last));
  timer = setTimeout(() => { last = performance.now(); postMessage(0); }, wait);
}
onmessage = (e) => {
  const m = e.data;
  if (m.type === 'start') { interval = m.interval; last = performance.now() - interval; clearTimeout(timer); schedule(); }
  else if (m.type === 'ack') { if (interval > 0) schedule(); }
  else if (m.type === 'stop') { interval = 0; clearTimeout(timer); timer = null; }
};
`;

export class FrameClock {
  private worker: Worker | null = null;
  private url: string | null = null;

  start(fps: number, onTick: () => void) {
    this.stop();
    this.url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    const worker = new Worker(this.url);
    this.worker = worker;
    worker.onmessage = () => {
      try {
        onTick();
      } catch (err) {
        console.error('Frame render failed:', err);
      } finally {
        if (this.worker === worker) worker.postMessage({ type: 'ack' });
      }
    };
    worker.postMessage({ type: 'start', interval: Math.max(4, Math.round(1000 / fps)) });
  }

  stop() {
    if (this.worker) {
      this.worker.postMessage({ type: 'stop' });
      this.worker.terminate();
      this.worker = null;
    }
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.url = null;
    }
  }
}
