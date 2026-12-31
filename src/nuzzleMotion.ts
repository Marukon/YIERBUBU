import { bell, plateau } from './drawUtils';

const nuzzleStartMs = 600;
const nuzzleStepMs = 90;
export const nuzzleTurnMs = nuzzleStartMs + 25 * nuzzleStepMs;

// 布布绕颈部歪头。两次点头分别跟随一二贴近的节拍，离开时目送到左边。
export function nuzzlePoseAt(t: number) {
  const watch = plateau(t, 300, 870, 1150, 1480);
  const lean = plateau(t, 890, 1370, nuzzleTurnMs, 3250);
  const touch = bell(t, 1450, 1695, 1950) + bell(t, 1990, 2235, 2490);
  const follow = plateau(t, 2950, 3570, 3710, 4150);
  const recover = bell(t, 3890, 4140, 4310);
  return {
    frame: t > 300 && t < nuzzleTurnMs ? Math.max(0, Math.floor((t - nuzzleStartMs) / nuzzleStepMs)) : null,
    lookX: -2.5 * watch - 4 * follow,
    lookY: 1.8 * watch + 1.35 * follow,
    x: 1.6 * lean + 1.2 * follow,
    y: 1.4 * watch + 2 * lean + 2.2 * touch + 2.1 * follow,
    angle: -3.6 * watch - 4.8 * lean - 2.7 * touch - 6 * follow + 0.8 * recover,
    eyesClosed: t >= 1320 && t < 3040,
    pout: plateau(t, 330, 600, 3630, 4050),
  };
}
export type NuzzlePose = ReturnType<typeof nuzzlePoseAt>;
