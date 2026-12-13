import React, { useEffect, useRef } from 'react';
import { formatBytes, formatDuration } from '../utils/recorderEngine';

/**
 * These widgets update themselves (direct DOM writes on a timer) instead of pushing
 * state through <App/>, so the mic meter and recording clock never re-render the
 * whole studio while a lesson is being recorded.
 */

export const MicMeter: React.FC<{ getLevel: () => number; active: boolean }> = ({ getLevel, active }) => {
  const fillRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = fillRef.current;
    if (!el) return;
    if (!active) {
      el.style.transform = 'scaleX(0)';
      return;
    }
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 50) {
        last = t;
        el.style.transform = `scaleX(${getLevel().toFixed(3)})`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, getLevel]);
  return (
    <div className="vu-track" aria-hidden>
      <div ref={fillRef} className="vu-fill" />
    </div>
  );
};

export const RecClock: React.FC<{
  getElapsedMs: () => number;
  getBytes: () => number;
}> = ({ getElapsedMs, getBytes }) => {
  const timeRef = useRef<HTMLSpanElement | null>(null);
  const sizeRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const tick = () => {
      if (timeRef.current) timeRef.current.textContent = formatDuration(getElapsedMs());
      if (sizeRef.current) sizeRef.current.textContent = formatBytes(getBytes());
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => clearInterval(id);
  }, [getElapsedMs, getBytes]);
  return (
    <>
      <span ref={timeRef} className="rec-timer">
        00:00
      </span>
      <span ref={sizeRef} className="rec-size">
        0 B
      </span>
    </>
  );
};
