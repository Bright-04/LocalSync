import { useEffect, useRef } from 'react';
import { calm } from './settings.ts';

/** Height, swing, width, phase and speed of each line of light, as parts of the screen. */
const CRESTS = [
  [0.36, 0.045, 2.6, 0.4, 0.23],
  [0.375, 0.05, 2.1, 3.3, -0.19],
  [0.67, 0.05, 2.3, 0.2, 0.2],
  [0.715, 0.035, 2.8, 2.6, -0.17],
] as const;

/** Width and strength of the strokes that make one line glow. */
const GLOW = [
  [7, 0.05],
  [3, 0.12],
  [1.2, 0.42],
] as const;

const BANDS = 9;
const FRAME_MS = 32;
const RISE_MS = 1750;
/** When the boot is skipped, the waves hurry to their place instead of jumping. */
const HURRY_MS = 350;

const smooth = (value: number) => {
  const t = Math.max(0, Math.min(value, 1));
  return t * t * (3 - 2 * t);
};

interface Props {
  /** When the line of light appears during the boot. Null when there is no boot. */
  riseAt: number | null;
  moving: boolean;
  /** Files are on their way. The waves come to rest, because drawing them slows transfers. */
  busy: boolean;
}

/** The slow waves behind the menu. */
export function Waves({ riseAt, moving, busy }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ riseAt, moving, busy });
  const wake = useRef(() => {});

  useEffect(() => {
    latest.current = { riseAt, moving, busy };
    wake.current();
  }, [riseAt, moving, busy]);

  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext('2d');
    if (!target || !context) return;
    const density = Math.min(devicePixelRatio || 1, 1.5);
    let time = 8;
    let pace = 1;
    let rise = latest.current.riseAt === null || calm.matches ? 1 : 0;
    let previous = 0;
    let frame = 0;

    const step = (now: number) => {
      frame = 0;
      const { riseAt: start, moving: moves, busy: works } = latest.current;
      if (now - previous >= FRAME_MS) {
        const elapsed = Math.min(100, now - previous);
        previous = now;
        pace += ((works ? 0 : 1) - pace) * 0.08;
        if (moves && !calm.matches) time += (elapsed / 1000) * pace * 0.32;
        if (calm.matches) rise = 1;
        else if (start !== null) rise = Math.max(0, Math.min(1, (now - start) / RISE_MS));
        else rise = Math.min(1, rise + elapsed / HURRY_MS);
        draw(context, target.width, target.height, density, time, rise);
      }
      const drifts = moves && (!works || pace > 0.02);
      if (!calm.matches && (drifts || rise < 1)) schedule();
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(step);
    };
    wake.current = () => {
      previous = 0;
      schedule();
    };

    const observer = new ResizeObserver(() => {
      target.width = target.clientWidth * density;
      target.height = target.clientHeight * density;
      wake.current();
    });
    observer.observe(target);
    calm.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      calm.removeEventListener('change', schedule);
    };
  }, []);

  return <canvas ref={canvas} />;
}

function draw(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  density: number,
  time: number,
  rise: number,
): void {
  context.clearRect(0, 0, width, height);
  context.globalCompositeOperation = 'lighter';
  const points = Math.ceil(width / (20 * density));
  const open = smooth((rise - 0.38) / 0.62);
  const lit = Math.min(1, rise * 3.2);

  for (const [index, [level, swing, wide, phase, speed]] of CRESTS.entries()) {
    const line: number[] = [];
    for (let i = 0; i <= points; i += 1) {
      const p = i / points;
      const end =
        level +
        swing * Math.sin(p * wide + phase + time * speed) +
        0.018 * Math.sin(p * 5.2 - time * speed * 1.6 + index);
      const start = 0.86 + 0.03 * Math.sin(p * 3 + phase) * lit;
      line.push(height * (start + (end - start) * open));
    }

    const step = height * (0.017 + 0.006 * Math.sin(time * 0.4 + index)) * (0.35 + 0.65 * open);
    for (let band = 0; band < BANDS; band += 1) {
      context.beginPath();
      for (let i = 0; i <= points; i += 1) {
        context.lineTo((i / points) * width, (line[i] ?? 0) + band * step);
      }
      for (let i = points; i >= 0; i -= 1) {
        context.lineTo((i / points) * width, (line[i] ?? 0) + (band + 1) * step + 1);
      }
      const strength = 0.15 * (1 - band / BANDS) ** 1.7 * lit;
      context.fillStyle = `rgba(120, 190, 255, ${strength.toFixed(3)})`;
      context.fill();
    }

    for (const [stroke, strength] of GLOW) {
      context.beginPath();
      for (let i = 0; i <= points; i += 1) context.lineTo((i / points) * width, line[i] ?? 0);
      context.lineWidth = stroke * density;
      const glow = strength * lit * (1 + (1 - open) * 0.8);
      context.strokeStyle = `rgba(190, 230, 255, ${glow.toFixed(3)})`;
      context.stroke();
    }
  }
  context.globalCompositeOperation = 'source-over';
}
