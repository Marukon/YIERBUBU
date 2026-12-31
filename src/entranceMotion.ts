import { bell, clamp, plateau, smoothStep } from './drawUtils';
import { endFrame, exitMotionAt, frameDurationMs, prepMs, startFrame } from './exitMotion';
import {
  highFiveFrameMs, highFiveReleaseFrame as releaseEnd, highFiveReturnFrames as returnFrames, reviewMs,
} from './sceneTiming';

export { highFiveFrameMs, highFiveMs, reviewMs, typingBeatMs } from './sceneTiming';

export function reviewPoseAt(ms: number) {
  const enter = 420;
  const beat = 200;
  const release = enter + 5 * beat;
  const amount = plateau(ms, 0, enter, release, reviewMs);
  return {
    amount,
    brace: plateau(ms, 0, enter - 50, release + 40, reviewMs),
    chin: plateau(ms, 30, enter, release, reviewMs - 40),
    blink: plateau(ms, enter + 2 * beat - 40, enter + 2 * beat, enter + 3 * beat - 40, enter + 3 * beat),
  };
}

// yes.gif 的前四帧相同，利用这段时间松开按键、转头并滑近。第 6 帧碰掌，第 10 帧分开。
// 原画 12 帧结束后再留两拍，让手臂和字样一起收住。随后用五拍收手并滑回工位。
export function highFivePoseAt(elapsedMs: number) {
  const f = clamp(elapsedMs / highFiveFrameMs, 0, releaseEnd + returnFrames);
  const back = f - releaseEnd;
  const returning = back > 0;
  const turnEnd = 3.4;
  return {
    frame: f,
    returning,
    fold: bell(back, 0, 2, 4.6),
    behindDesk: back >= 2,
    slide: returning ? 1 - smoothStep(back / returnFrames) : smoothStep((f - 0.35) / 3.9),
    turn: returning ? 1 - smoothStep((back - 0.5) / (returnFrames - 0.5)) : smoothStep(f / turnEnd),
    glance: returning ? 1 - smoothStep(back / 3.5) : smoothStep(f / 2.6),
    raise: plateau(f, 4, 5, 10.6, 12.5),
    contact: plateau(f, 5, 6, 10, 11),
    release: smoothStep(f - 9),
    bounce: bell(f, 6, 8.4, 10),
    blink: returning ? bell(back, 1.1, 1.8, 2.5) : bell(f, 0.45, 1.14, 1.85),
    smile: plateau(f, 5.5, 6, 9.8, 11.4),
    flash: f < 6 ? 0 : 1 - smoothStep((f - 6) / 1.9),
    lettering: f < 6 ? 0 : (1 - smoothStep((f - 11) / 2.6))
      * (1 - 0.5 * smoothStep((f - 9) / 3) - 0.14 * bell(f, 6, 7, 8.4)),
  };
}

export type HighFivePose = ReturnType<typeof highFivePoseAt>;

const offscreenFrame = 17;
export const guestZoomStartMs = prepMs + (offscreenFrame - startFrame) * frameDurationMs;

// WebKit retains glyphs at each distinct keyboard scale. Sample the two zooms
// at the same 1% positions before easing. This bounds the scale set without
// changing the scene clock or dropping frames (at most 4.24 ms of rounding).
export function teamZoomTime(ms: number, duration: number): number {
  if (ms <= 0 || ms >= duration) return ms;
  return Math.round(ms * 100 / duration) * duration / 100;
}

// 右侧工位离画面边缘更近。转椅滑出后，余下的退场时间正好用于拉回左侧工位。
export function guestExitPoseAt(elapsedMs: number) {
  const motion = exitMotionAt(elapsedMs);
  const { rawFrame } = motion;
  return {
    motion,
    visible: rawFrame < offscreenFrame,
    slide: 2.7 * Math.max(rawFrame - 10, 0) ** 2,
    zoom: smoothStep((rawFrame - offscreenFrame) / (endFrame + 1 - offscreenFrame)),
  };
}
