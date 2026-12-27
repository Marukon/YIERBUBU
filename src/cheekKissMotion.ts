import { clamp, smoothStep } from './drawUtils';

const approachMs = 1200;
const frameMs = 90;
const leaveMs = approachMs + 19 * frameMs;
export const cheekKissDurationMs = leaveMs + 1500;

export function cheekKissPoseAt(t: number) {
  const frame = t >= approachMs && t < leaveMs ? Math.floor((t - approachMs) / frameMs) : null;
  const leaving = t >= leaveMs;
  const after = t - leaveMs;
  // 先转头再迈步。布布跑出画面后，一二才完全回到键盘前。
  const turn = smoothStep((after - 30) / 300);
  const run = leaving ? clamp((after - 450) / 840) : clamp((t - 180) / (approachMs - 180));
  const settle = leaving ? 1 - smoothStep((after - 420) / 870) : smoothStep((t - 420) / 780);
  const step = run * Math.PI * 4;
  const u = leaving ? run : 1 - run;
  const stride = smoothStep(u / 0.22);
  const distance = (u < 0.2 ? u * u / 0.4 : u - 0.1) / 0.9;
  // 椅子与身体跟随头部一起让出位置，亲脸期间保持静止。
  const seatX = 68 * settle;
  return { frame, turn, settle, step, stride, distance, seatX };
}
export type CheekKissPose = ReturnType<typeof cheekKissPoseAt>;
