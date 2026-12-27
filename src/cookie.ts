import type { Character } from './bearScene';
import {
  bell, clamp, clipAboveKeyboard, drawChubbyBearArm, easeInOutCubic, easeOutCubic,
  mix, oval, plateau, snackExitLift, snackExitReach, smoothStep,
} from './drawUtils';
import { drawDrumstickCrumbs, drawDrumstickMouth } from './drumstick';

export const cookieEnterMs = 1_450;
const cookieCycleMs = 320; // 与吃鸡腿一致的 4 帧 × 80ms 咀嚼节拍
const cookieCycles = 14;
const cookieExitMs = 720;
export const cookieDurationMs = cookieEnterMs + cookieCycleMs * cookieCycles;

export interface CookiePose {
  armReach: number;
  cookieLift: number;
  bringToMouth: number;
  biteOpen: number;
  bitten: boolean;
  mouthLatch: number;
  chewStep: number;
  crumbAlpha: number;
  earLift: number;
  cheekPuff: number;
  blink: number;
  headNod: number;
}

const ink = '#48241c';
const furColors: Record<Character, string> = {
  一二: '#fffefd',
  布布: '#e4ad92',
};

const cookieBase = '#ebb46d';
const cookieShade = '#d49348';
const cookieHighlight = '#f6d297';
const cookieCrumbRim = '#f5d7a3';
const chipDark = '#562b1c';
const freckleColor = '#c4813a';

// 完整曲奇饼干局部静态轮廓（以饼干中心为原点，带自然手工烘焙微起伏）
const cookieWholePath = new Path2D(`
  M 0.0 -16.2
  C 5.0 -16.4 10.2 -14.0 13.4 -9.9
  C 16.2 -6.3 16.8 -1.2 15.8 3.7
  C 14.8 8.9 11.1 13.6 5.8 15.4
  C 1.0 17.0 -5.0 16.4 -9.9 13.4
  C -14.4 10.7 -16.8 5.4 -16.2 0.0
  C -15.8 -5.6 -13.2 -11.1 -8.6 -14.0
  C -5.8 -15.7 -2.9 -16.1 0.0 -16.2 Z
`);

// 咬掉一口后的饼干轮廓：右上方（送入口中的一侧）留下清晰的三连弧形牙印缺口
const cookieBittenPath = new Path2D(`
  M -2.2 -15.8
  C -5.4 -15.6 -8.8 -14.0 -11.3 -11.7
  C -14.8 -8.4 -16.6 -3.5 -16.2 1.4
  C -15.8 7.0 -12.7 11.9 -7.6 14.4
  C -2.7 16.8 3.5 16.6 8.4 14.0
  C 12.3 11.9 15.0 8.0 15.8 3.7
  C 16.0 2.7 16.0 1.8 15.4 1.4
  C 13.1 1.5 10.9 0.4 10.1 -1.6
  C 7.6 -1.2 5.3 -2.7 4.7 -5.3
  C 2.1 -5.6 0.2 -7.6 0.0 -10.3
  C -1.6 -11.3 -2.3 -13.4 -2.2 -15.8 Z
`);

// 底部左下弧形烘焙暗面（裁剪在饼干轮廓内）
const cookieShadePath = new Path2D(`
  M -17.0 -2.0
  C -16.4 6.6 -10.5 13.8 -1.8 16.4
  C 5.0 18.3 12.3 15.0 16.8 8.0
  L 13.8 5.3
  C 9.4 10.9 2.3 12.7 -4.1 10.3
  C -10.1 8.2 -13.4 2.5 -13.8 -3.3 Z
`);

// 咬口内缘微浅酥脆截面（仅在已咬状态且裁剪在饼干内绘制）
const cookieBiteRimPath = new Path2D(`
  M -2.3 -15.6
  C -2.5 -13.2 -1.7 -11.1 -0.2 -10.1
  C 0.0 -7.4 1.9 -5.4 4.5 -5.1
  C 5.1 -2.5 7.4 -1.0 9.9 -1.4
  C 10.7 0.6 12.9 1.7 15.2 1.6
`);

// 巧克力豆：前 5 颗保留，后 2 颗位于右上咬口区域（咬掉一口后自然消失）
interface ChipSpec {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly rot: number;
  readonly inBiteZone: boolean;
}

const chocolateChips: readonly ChipSpec[] = [
  { x: -7.4, y: -6.0, rx: 2.4, ry: 1.95, rot: -0.35, inBiteZone: false },
  { x: -9.0, y: 3.5, rx: 2.25, ry: 2.05, rot: 0.4, inBiteZone: false },
  { x: -1.6, y: 8.4, rx: 2.55, ry: 1.95, rot: -0.2, inBiteZone: false },
  { x: 7.2, y: 7.0, rx: 2.35, ry: 1.85, rot: 0.55, inBiteZone: false },
  { x: -1.4, y: 0.4, rx: 2.15, ry: 1.95, rot: 0.25, inBiteZone: false },
  { x: 5.3, y: -8.4, rx: 2.45, ry: 1.95, rot: -0.45, inBiteZone: true },
  { x: 10.1, y: -2.3, rx: 2.15, ry: 1.85, rot: 0.3, inBiteZone: true },
];

const cookieFreckles: readonly (readonly [number, number, number])[] = [
  [-4.3, -10.5, 0.9],
  [-11.9, -1.6, 0.85],
  [2.9, 4.1, 0.85],
  [-5.5, 6.0, 0.85],
  [2.5, 11.9, 0.8],
];

export function cookiePoseAt(elapsedMs: number): CookiePose {
  if (elapsedMs < cookieEnterMs) {
    const p = clamp(elapsedMs / cookieEnterMs, 0, 1);

    // 连续一气呵成：单手把饼干从键盘后拿出后无缝直接送到嘴边咬掉一口，再落回胸前咀嚼（中途不停顿）
    const lift = easeOutCubic(p / 0.28);
    const reachUp = easeInOutCubic((p - 0.14) / 0.38);
    const pullDown = easeInOutCubic((p - 0.60) / 0.30);
    const bringToMouth = clamp(reachUp - pullDown, 0, 1);

    // 靠近嘴边张嘴 → 咬断瞬间干脆合拢
    const biteOpen = bell(p, 0.26, 0.46, 0.60);
    const bitten = p >= 0.55;

    // 仅在咬合瞬间微微轻点一下头，全程不左右晃动
    const headNod = bell(p, 0.42, 0.55, 0.72) * 0.9;

    const mouthLatch = smoothStep((p - 0.24) / 0.10);
    const crumbAlpha = smoothStep((p - 0.58) / 0.24);
    const cheekPuff = bell(p, 0.55, 0.72, 0.92) * 0.45;
    const earLift = bell(p, 0.50, 0.60, 0.78) * 0.65;

    return {
      armReach: lift,
      cookieLift: lift,
      bringToMouth,
      biteOpen,
      bitten,
      mouthLatch,
      chewStep: 0,
      crumbAlpha,
      earLift,
      cheekPuff,
      blink: 0,
      headNod,
    };
  }

  // 咀嚼阶段：头部与持饼干的手稳稳保持静止，复用吃鸡腿的 4 帧咀嚼嘴型、嘴边黑点碎屑与鼓腮/眨眼节拍
  const activeMs = elapsedMs - cookieEnterMs;
  const cyclePhase = (activeMs % cookieCycleMs) / cookieCycleMs;
  const chewStep = Math.floor((activeMs % cookieCycleMs) / 80) % 4;
  const earLift = bell(cyclePhase, 0.18, 0.58, 0.95);
  const cheekPuff = bell(cyclePhase, 0.15, 0.52, 0.88) * 0.55;
  const blinkCycle = activeMs % 1_750;
  const blink = plateau(blinkCycle, 1_360, 1_405, 1_475, 1_525);

  return {
    armReach: 1,
    cookieLift: 1,
    bringToMouth: 0,
    biteOpen: 0,
    bitten: true,
    mouthLatch: 1,
    chewStep,
    crumbAlpha: 1,
    earLift,
    cheekPuff,
    blink,
    headNod: 0,
  };
}

export function cookieExitPoseAt(exitElapsedMs: number, from: CookiePose): CookiePose | null {
  const lifted = from.cookieLift > 0.12;
  const duration = lifted ? cookieExitMs : 240;
  if (exitElapsedMs >= duration) return null;

  const p = clamp(exitElapsedMs / duration, 0, 1);
  if (!lifted) {
    const keep = 1 - smoothStep(p);
    return {
      ...from,
      armReach: from.armReach * keep,
      cookieLift: from.cookieLift * keep,
    };
  }

  const fadeFast = 1 - smoothStep(p / 0.28);

  // 被打断时直接从当前握姿放下，避免先回到胸前再改变方向。
  return {
    ...from,
    armReach: from.armReach * snackExitReach(p),
    cookieLift: from.cookieLift * snackExitLift(p),
    biteOpen: from.biteOpen * fadeFast,
    mouthLatch: from.mouthLatch * fadeFast,
    crumbAlpha: from.crumbAlpha * (1 - smoothStep(p / 0.22)),
    earLift: from.earLift * fadeFast,
    cheekPuff: from.cheekPuff * fadeFast,
    blink: from.blink * fadeFast,
    headNod: from.headNod * fadeFast,
  };
}

function drawCookieProp(ctx: CanvasRenderingContext2D, bitten: boolean): void {
  const body = bitten ? cookieBittenPath : cookieWholePath;

  ctx.fillStyle = cookieBase;
  ctx.fill(body);

  ctx.save();
  ctx.clip(body);

  ctx.fillStyle = cookieShade;
  ctx.fill(cookieShadePath);

  ctx.strokeStyle = cookieHighlight;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 12.2, Math.PI * 1.08, Math.PI * 1.44);
  ctx.stroke();

  if (bitten) {
    ctx.strokeStyle = cookieCrumbRim;
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(cookieBiteRimPath);
  }

  ctx.fillStyle = freckleColor;
  for (const [fx, fy, fr] of cookieFreckles) {
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = chipDark;
  for (const chip of chocolateChips) {
    if (bitten && chip.inBiteZone) continue;
    oval(ctx, chip.x, chip.y, chip.rx, chip.ry, chip.rot);
  }

  ctx.restore();

  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(body);
}

export function drawCookieOverlay(
  ctx: CanvasRenderingContext2D,
  character: Character,
  pose: CookiePose,
  headTransform: DOMMatrix,
  bearToScene: DOMMatrix,
): void {
  // 先在头部层复用吃鸡腿的咬合/咀嚼嘴型与嘴边黑点碎屑
  ctx.save();
  ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);
  ctx.transform(headTransform.a, headTransform.b, headTransform.c, headTransform.d, headTransform.e, headTransform.f);
  drawDrumstickMouth(ctx, character, pose);
  drawDrumstickCrumbs(ctx, pose);
  ctx.restore();

  if (pose.cookieLift <= 0.005) return;

  const fur = furColors[character];
  const { cookieLift: lift, bringToMouth: bring } = pose;

  // 送嘴时抬高 13，退场时从当前高度回到键盘后同一落点。
  const cookieX = mix(95.5, 103.8, bring);
  const drop = 1 - lift;
  const cookieY = 143.5 - 13 * bring * lift + drop * (28 + 12 * drop * drop);
  const cookieRot = mix(-0.14, 0.08, bring);

  // 固定握持饼干左下缘，熊爪圆润短粗、干脆利落不甩动
  const gripLocalX = -11.4;
  const gripLocalY = 7.6;
  const cosR = Math.cos(cookieRot);
  const sinR = Math.sin(cookieRot);
  const gripX = cookieX + gripLocalX * cosR - gripLocalY * sinR;
  const gripY = cookieY + gripLocalX * sinR + gripLocalY * cosR;

  ctx.save();
  clipAboveKeyboard(ctx, -0.8);
  ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);

  ctx.save();
  ctx.translate(cookieX, cookieY);
  ctx.rotate(cookieRot);
  drawCookieProp(ctx, pose.bitten);
  ctx.restore();

  // 握点已经包含饼干的完整位移。只让臂根回落，掌心不再单独向键盘插值。
  drawChubbyBearArm(
    ctx, fur, mix(74, 77.5, lift), mix(180, 167.5, lift),
    gripX, gripY, 9.2, -1.2 * pose.armReach, 1.8 * lift, ink,
  );

  ctx.restore();
}
