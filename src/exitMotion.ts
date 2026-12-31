import { clamp, easeOutCubic } from './drawUtils';
import { exitMs } from './sceneTiming';

export { exitMs };
export const prepMs = 160;
export const startFrame = 3;
export const trembleFrame = 6;
const kickFrame = 9;
export const endFrame = 23;
export const frameDurationMs = (exitMs - prepMs) / (endFrame - startFrame + 1);

// 蹬桌时，单人键盘和双人场景的笔记本使用同一拍蓄力、抖动和滑出。
export function exitMotionAt(elapsedMs: number) {
  const t = clamp(elapsedMs, 0, exitMs);
  const rawFrame = startFrame + (t - prepMs) / frameDurationMs;
  const brace = clamp((rawFrame - trembleFrame) / (kickFrame - trembleFrame));
  const tremble = brace < 1 ? Math.sin(brace * Math.PI * 5) * 1.4 : 0;
  const kick = easeOutCubic((rawFrame - kickFrame) / 4.2);
  return { t, rawFrame, brace, tremble, kick };
}

export type ExitMotion = ReturnType<typeof exitMotionAt>;
