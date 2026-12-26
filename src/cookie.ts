import type { Character } from './bearScene';
import {
  bell, clamp, clipAboveKeyboard, drawChubbyBearArm, easeInOutCubic, easeOutCubic,
  mix, oval, plateau, smoothStep,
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
  cookieTilt: number;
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
      cookieTilt: mix(-0.14, 0.08, bringToMouth),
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
    cookieTilt: -0.14,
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
      armReach: from.armReach * keep,
      cookieLift: from.cookieLift * keep,
      bringToMouth: 0,
      biteOpen: 0,
      bitten: from.bitten,
      mouthLatch: 0,
      chewStep: 0,
      crumbAlpha: 0,
      earLift: 0,
      cheekPuff: 0,
      blink: 0,
      headNod: 0,
      cookieTilt: from.cookieTilt * keep,
    };
  }

  const fadeFast = 1 - smoothStep(p / 0.28);
  const cookieLift = from.cookieLift * (1 - easeInOutCubic((p - 0.06) / 0.74));
  const armReach = from.armReach * (1 - easeInOutCubic((p - 0.10) / 0.86));

  return {
    armReach,
    cookieLift,
    bringToMouth: from.bringToMouth * fadeFast,
    biteOpen: from.biteOpen * fadeFast,
    bitten: from.bitten,
    mouthLatch: from.mouthLatch * fadeFast,
    chewStep: from.chewStep,
    crumbAlpha: from.crumbAlpha * (1 - smoothStep(p / 0.22)),
    earLift: from.earLift * fadeFast,
    cheekPuff: from.cheekPuff * fadeFast,
    blink: from.blink * fadeFast,
    headNod: from.headNod * fadeFast,
    cookieTilt: mix(0, from.cookieTilt, cookieLift),
  };
}

function drawCookieProp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  bitten: boolean,
  alpha: number,
): void {
  if (alpha <= 0.01) return;

  const body = bitten ? cookieBittenPath : cookieWholePath;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);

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

  ctx.restore();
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

  if (pose.armReach <= 0.005 && pose.cookieLift <= 0.005) return;

  const fur = furColors[character];
  const { armReach: reach, cookieLift: lift, bringToMouth: bring } = pose;

  // 固定稳健的胸前位与送嘴位（直接走熊体坐标系，不随头部微点产生二次抖动）
  const restX = 95.5;
  const restY = 143.5 + (1 - lift) * 38;
  const biteTargetX = 103.8;
  const biteTargetY = 130.5;

  const cookieX = mix(restX, biteTargetX, bring);
  const cookieY = mix(restY, biteTargetY, bring);
  const cookieRot = pose.cookieTilt;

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

  if (lift > 0.005) {
    drawCookieProp(
      ctx,
      cookieX,
      cookieY,
      cookieRot,
      pose.bitten,
      smoothStep(lift / 0.28),
    );
  }

  // 单手熊臂：肩根稳稳扎在键盘后沿以下（y=167.5），不浮空、不割裂下巴线条，粗壮圆润不晃动
  const shX = mix(75.5, 77.5, lift);
  const shY = mix(180.0, 167.5, lift);
  const palmX = mix(75.5, gripX, reach);
  const palmY = mix(178.0, gripY, lift);
  drawChubbyBearArm(ctx, fur, shX, shY, palmX, palmY, 9.2, -1.2 * reach, 1.8 * lift, ink);

  ctx.restore();
}
