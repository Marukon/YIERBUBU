import type { PawMotion } from './bearScene';
import { mix, smoothStep } from './drawUtils';
import type { KeyPlacement } from './keyboard';
import type { MouseButton } from './mouse';

// 按键进度从 0 到 1。重敲时只需抬到接触点上方，不必整只爪子收回。
export const contactProgress = 0.75;
export const repeatLiftProgress = 0.46;
export const repeatLiftSeconds = 0.065;
export const keyReleaseSeconds = 0.14;
export const keyPressSeconds = 0.098;
export const chordPressSeconds = 0.085;
export const mouseReachSeconds = 0.215;
export const fullTravelDistance = 130;
// 悬停高度的趋近速率（每秒）与停敲后的悬停保持时长，避免单手连续敲键时另一只空闲爪反复起落抽搐。
export const hoverRate = { raise: 14, release: 7 } as const;
export const hoverHoldMs = 320;
// 副键区（方向键 / 编辑区 / 小键盘）统一使用固定水平跟进位，避免同区连敲时角色随按键逐键左右挪动。
export const sideZoneShift = 22;
export const keyReleaseForMouse = 0.38;

export interface KeyMotion {
  key: KeyPlacement;
  holds: number;
  progress: number;
  completingTap: boolean;
  lifting: boolean;
}

export interface MouseButtonMotion {
  held: boolean;
  progress: number;
  completingTap: boolean;
}

export interface HandTarget {
  id: KeyPlacement | 'mouse' | 'hover';
  pose: PawMotion;
}

export interface HandMotion {
  target: HandTarget['id'] | null;
  pose: PawMotion | null;
  from: PawMotion | null;
  travel: number;
  keyDistance: number;
}

export const mouseButtonOrder: readonly MouseButton[] = ['left', 'right', 'middle'];
export const mouseButtonLabels: Record<MouseButton, string> = {
  left: '左键',
  right: '右键',
  middle: '滚轮键',
};

export function mouseButtonFromDom(button: number): MouseButton | undefined {
  if (button === 0) return 'left';
  if (button === 1) return 'middle';
  if (button === 2) return 'right';
  return undefined;
}

export function pressDepthAt(progress: number): number {
  return Math.max(0, (progress - contactProgress) / (1 - contactProgress));
}

export function needsPaw(motion: KeyMotion): boolean {
  return motion.holds > 0 || motion.completingTap || motion.progress > keyReleaseForMouse;
}

export function approach(value: number, target: number, blend: number, tolerance: number): number {
  const next = value + (target - value) * blend;
  return Math.abs(next - target) < tolerance ? target : next;
}

export function updateHand(hand: HandMotion, target: HandTarget | null, seconds: number): boolean {
  if (!target) {
    hand.target = null;
    hand.pose = null;
    hand.from = null;
    return false;
  }

  const next = target.pose;
  if (hand.target !== target.id) {
    const from = hand.pose;
    hand.keyDistance = hand.target !== 'mouse' && target.id !== 'mouse' && from
      ? Math.min(1, Math.hypot(next.aim.x - from.aim.x, next.aim.y - from.aim.y) / fullTravelDistance) : 0;
    hand.target = target.id;
    hand.from = hand.pose;
    hand.travel = 0;
  }

  // 落键前完成横移（连打快敲也在接触键帽前到位），转去拿鼠标时留出屈臂的时间。
  const travelSeconds = target.id === 'mouse' ? mouseReachSeconds
    : 0.028 + 0.016 * hand.keyDistance;
  hand.travel = Math.min(1, hand.travel + seconds / travelSeconds);
  if (hand.from && hand.travel < 1) {
    const t = smoothStep(hand.travel);
    const from = hand.from;
    const arc = Math.sin(Math.PI * t);
    const betweenKeys = !from.mouseGrip && target.id !== 'mouse';
    hand.pose = {
      aim: {
        x: mix(from.aim.x, next.aim.x, t),
        y: mix(from.aim.y, next.aim.y, t) - (betweenKeys ? 3 + 5 * hand.keyDistance : 0) * arc,
      },
      swing: Math.max(0, mix(from.swing, next.swing, t) - (betweenKeys ? 0 : 0.26 * arc)),
      pressDepth: mix(from.pressDepth, next.pressDepth, t),
      mouseGrip: mix(from.mouseGrip ?? 0, next.mouseGrip ?? 0, t),
    };
    return true;
  }

  hand.pose = next;
  hand.from = null;
  return false;
}

export function advanceKeyMotions(
  motions: Map<KeyPlacement, KeyMotion>,
  activeInputsCount: number,
  seconds: number,
): boolean {
  let keysMoving = false;
  // 单敲留出抬腕的时间，多键同按时沿用较短的落键时长，让两爪能同时按实。
  const pressSeconds = activeInputsCount > 1 ? chordPressSeconds : keyPressSeconds;
  const releaseSeconds = motions.size > 1 ? keyPressSeconds : keyReleaseSeconds;
  for (const [key, motion] of motions) {
    const held = motion.holds > 0 ? 1 : 0;
    // 即使在首帧前松手，短敲也会先碰一次键帽，再开始回弹。
    if (motion.lifting) {
      // 重敲同一个键时先离开键面，再落下第二拍。
      motion.progress = Math.max(repeatLiftProgress, motion.progress - seconds / repeatLiftSeconds);
      motion.lifting = motion.progress > repeatLiftProgress;
    } else if (motion.completingTap || held) {
      // 轻点已经松开时，让剩下的落爪动作加快，在下一键前完成这一拍。
      const speed = held ? 1 : 1 + 4 * motion.progress;
      motion.progress = Math.min(1, motion.progress + speed * seconds / pressSeconds);
      if (motion.progress === 1) motion.completingTap = false;
    } else {
      motion.progress = Math.max(0, motion.progress - seconds / releaseSeconds);
    }
    if (motion.progress === 0 && !motion.completingTap && !held) motions.delete(key);
    keysMoving ||= motion.completingTap || motion.progress !== held;
  }
  return keysMoving;
}

export function advanceMouseButtons(
  mouseButtons: Record<MouseButton, MouseButtonMotion>,
  seconds: number,
): boolean {
  let mouseButtonsMoving = false;
  for (const button of mouseButtonOrder) {
    const motion = mouseButtons[button];
    const held = motion.held ? 1 : 0;
    const target = motion.completingTap ? 1 : held;
    const speed = target > motion.progress ? 26 : 18;
    motion.progress += (target - motion.progress) * (1 - Math.exp(-speed * seconds));
    if (motion.completingTap && motion.progress >= 0.92) motion.completingTap = false;
    if (!motion.completingTap && Math.abs(held - motion.progress) < 0.005) motion.progress = held;
    mouseButtonsMoving ||= motion.completingTap || motion.progress !== held;
  }
  return mouseButtonsMoving;
}
