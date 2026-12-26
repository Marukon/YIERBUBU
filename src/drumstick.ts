import type { Character } from './bearScene';
import {
  bell, clamp, clipAboveKeyboard, drawChubbyBearArm, easeInOutCubic, easeOutCubic, mix, plateau, smoothStep,
} from './drawUtils';

export const drumstickEnterMs = 1_350;
const drumstickCycleMs = 320; // 还原 680.gif 4 帧 × 80ms 咀嚼节拍
const drumstickCycles = 13;
const drumstickExitMs = 780;
export const drumstickDurationMs = drumstickEnterMs + drumstickCycleMs * drumstickCycles;

export interface DrumstickPose {
  armReach: number;
  drumLift: number;
  biteLift: number;
  biteOpen: number;
  bitten: boolean;
  mouthLatch: number;
  chewStep: number;
  crumbAlpha: number;
  earLift: number;
  cheekPuff: number;
  blink: number;
  headNod: number;
  drumBobY: number;
  drumTilt: number;
}

const ink = '#48241c';
const furColors: Record<Character, string> = {
  一二: '#fffefd',
  布布: '#e4ad92',
};
const tongueColors: Record<Character, string> = {
  一二: '#ff9797',
  布布: '#fd7374',
};

const meatGold = '#f49f35';
const meatShade = '#d88a37';
const boneFill = '#ecebe6';
const boneShade = '#d5d0c8';

// 炸鸡腿局部静态路径（以鸡腿中心为原点，已水平镜像适配朝左桌宠）
const meatWholePath = new Path2D(`
  M -8.6 -13.6
  C -14.6 -11.8 -17.4 -4.6 -14.4 2.2
  C -12.0 7.8 -4.4 10.8 1.6 13.6
  C 3.8 14.7 6.8 13.4 8.0 11.0
  C 10.0 7.2 12.2 0.2 12.6 -6.2
  C 12.8 -11.0 9.4 -14.2 3.2 -14.6
  C -1.0 -14.8 -5.0 -14.6 -8.6 -13.6 Z
`);

const meatBittenPath = new Path2D(`
  M -8.0 -13.6
  C -14.2 -11.4 -17.4 -4.2 -14.2 2.4
  C -11.8 7.8 -4.4 10.8 1.6 13.6
  C 3.8 14.7 6.8 13.4 8.0 11.0
  C 10.0 7.2 12.2 0.4 12.4 -6.0
  C 12.5 -8.0 11.6 -9.4 10.2 -9.4
  C 8.4 -9.4 7.0 -8.0 5.6 -8.9
  C 4.4 -9.6 3.8 -10.8 2.4 -10.4
  C 0.6 -9.9 -0.4 -8.0 -2.2 -8.9
  C -3.6 -9.6 -4.4 -12.0 -6.0 -13.1
  C -6.7 -13.6 -7.3 -13.8 -8.0 -13.6 Z
`);

const meatShadeBandPath = new Path2D(`
  M -9.2 -14.8
  C -16.6 -11.4 -19.0 -1.6 -15.4 4.8
  C -11.6 10.6 -2.6 13.6 3.2 15.2
  L 8.4 12.4
  C 2.2 9.2 -5.6 6.0 -8.6 0.4
  C -11.2 -4.6 -9.6 -10.2 -5.2 -14.0 Z
`);

const bonePath = new Path2D(`
  M 1.0 11.8
  L 3.2 16.6
  C 1.0 17.4 0.3 19.7 1.8 21.1
  C 3.3 22.5 5.8 22.4 7.1 20.9
  C 8.7 21.9 11.3 21.3 12.1 19.4
  C 12.9 17.6 11.6 15.5 9.4 15.1
  C 8.6 15.0 8.0 14.7 7.6 14.2
  L 5.8 10.4 Z
`);

const crustAccentPath = new Path2D(`
  M -7.6 -10.8 C -10.5 -9.4 -12.3 -7.0 -12.8 -4.2
  M -12.8 -1.8 C -12.7 -0.2 -12.4 1.2 -12.0 2.3
`);

const crustSpeckPath = new Path2D(`
  M -5.4 4.8 L -4.1 5.8
  M -3.0 6.0 L -1.8 7.0
  M -0.8 7.0 L 0.3 7.9
`);

const boneHatchPath = new Path2D(`
  M 5.0 12.8 L 6.5 12.2
  M 5.8 14.6 L 7.3 14.0
`);

// 按 680.gif 镜像提取的 4 帧 3 颗面包糠碎屑坐标（位于 headTransform 局部坐标系）
const crumbFrames: readonly (readonly [number, number, number][])[] = [
  [[94.0, 118.8, 1.55], [101.8, 125.0, 1.45], [125.2, 121.2, 1.45]],
  [[92.8, 120.6, 1.50], [101.0, 126.4, 1.45], [127.0, 122.8, 1.40]],
  [[95.4, 122.0, 1.55], [102.4, 127.0, 1.45], [128.4, 121.6, 1.40]],
  [[97.2, 120.2, 1.55], [104.0, 124.6, 1.45], [126.4, 118.4, 1.45]],
];

export function drumstickPoseAt(elapsedMs: number): DrumstickPose {
  if (elapsedMs < drumstickEnterMs) {
    const p = clamp(elapsedMs / drumstickEnterMs, 0, 1);
    const armReach = easeInOutCubic(p / 0.32);
    const drumLift = easeOutCubic((p - 0.04) / 0.30);

    // 进场过渡：双爪捧起完整鸡腿 → 举到嘴边大口咬出缺口 → 落回胸前进入咀嚼循环
    const biteLift = bell(p, 0.30, 0.56, 0.88);
    const biteOpen = bell(p, 0.34, 0.54, 0.72);
    const bitten = p >= 0.58;
    const headNod = bell(p, 0.32, 0.57, 0.86) * 0.9;
    const chewEnter = smoothStep((p - 0.72) / 0.24);
    const mouthLatch = Math.max(smoothStep((p - 0.34) / 0.12), chewEnter);
    const crumbAlpha = smoothStep((p - 0.66) / 0.24);

    return {
      armReach,
      drumLift,
      biteLift,
      biteOpen,
      bitten,
      mouthLatch,
      chewStep: 0,
      crumbAlpha,
      earLift: bell(p, 0.52, 0.62, 0.78) * 0.65,
      cheekPuff: bell(p, 0.58, 0.74, 0.92) * 0.45,
      blink: 0,
      headNod,
      drumBobY: 0,
      drumTilt: biteLift * 0.09,
    };
  }

  const activeMs = elapsedMs - drumstickEnterMs;
  const cyclePhase = (activeMs % drumstickCycleMs) / drumstickCycleMs;
  const chewStep = Math.floor((activeMs % drumstickCycleMs) / 80) % 4;
  const earLift = bell(cyclePhase, 0.18, 0.58, 0.95);
  const cheekPuff = bell(cyclePhase, 0.15, 0.52, 0.88) * 0.55;
  const blinkCycle = activeMs % 1_750;
  const blink = plateau(blinkCycle, 1_360, 1_405, 1_475, 1_525);
  const bobWave = Math.sin(cyclePhase * Math.PI * 2);

  return {
    armReach: 1,
    drumLift: 1,
    biteLift: 0,
    biteOpen: 0,
    bitten: true,
    mouthLatch: 1,
    chewStep,
    crumbAlpha: 1,
    earLift,
    cheekPuff,
    blink,
    headNod: 0,
    drumBobY: -bobWave * 0.55,
    drumTilt: bobWave * 0.014,
  };
}

export function drumstickExitPoseAt(exitElapsedMs: number, from: DrumstickPose): DrumstickPose | null {
  const lifted = from.drumLift > 0.12;
  const duration = lifted ? drumstickExitMs : 240;
  if (exitElapsedMs >= duration) return null;

  const p = clamp(exitElapsedMs / duration, 0, 1);
  if (!lifted) {
    const keep = 1 - smoothStep(p);
    return {
      ...from,
      armReach: from.armReach * keep,
      drumLift: from.drumLift * keep,
      biteLift: 0,
      biteOpen: 0,
      mouthLatch: 0,
      crumbAlpha: 0,
      earLift: 0,
      cheekPuff: 0,
      blink: 0,
      headNod: 0,
      drumBobY: 0,
      drumTilt: 0,
    };
  }

  const fadeFast = 1 - smoothStep(p / 0.26);
  const drumLift = from.drumLift * (1 - easeInOutCubic((p - 0.08) / 0.70));
  const armReach = from.armReach * (1 - easeInOutCubic((p - 0.14) / 0.86));

  return {
    armReach,
    drumLift,
    biteLift: from.biteLift * fadeFast,
    biteOpen: 0,
    bitten: from.bitten,
    mouthLatch: from.mouthLatch * fadeFast,
    chewStep: 0,
    crumbAlpha: from.crumbAlpha * (1 - smoothStep(p / 0.22)),
    earLift: from.earLift * fadeFast,
    cheekPuff: from.cheekPuff * fadeFast,
    blink: 0,
    headNod: from.headNod * fadeFast,
    drumBobY: from.drumBobY * fadeFast,
    drumTilt: from.drumTilt * fadeFast,
  };
}

function drawDrumstickProp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  bitten: boolean,
  alpha: number,
): void {
  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);

  ctx.fillStyle = boneFill;
  ctx.fill(bonePath);
  ctx.save();
  ctx.clip(bonePath);
  ctx.fillStyle = boneShade;
  ctx.fillRect(0.8, 10.5, 2.5, 11.5);
  ctx.restore();

  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.65;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(bonePath);

  ctx.lineWidth = 1.35;
  ctx.stroke(boneHatchPath);

  const body = bitten ? meatBittenPath : meatWholePath;
  ctx.fillStyle = meatGold;
  ctx.fill(body);

  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = meatShade;
  ctx.fill(meatShadeBandPath);
  ctx.restore();

  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(crustAccentPath);
  ctx.lineWidth = 1.85;
  ctx.stroke(crustSpeckPath);

  ctx.lineWidth = 3.15;
  ctx.stroke(body);

  ctx.restore();
}

export interface ChewMouthPose {
  mouthLatch: number;
  biteOpen: number;
  chewStep: number;
}

export function drawDrumstickMouth(
  ctx: CanvasRenderingContext2D,
  character: Character,
  pose: ChewMouthPose,
): void {
  if (pose.mouthLatch < 0.45) return;

  const tongue = tongueColors[character];
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pose.biteOpen > 0.08) {
    const open = pose.biteOpen;
    const cx = 110.5;
    const cy = 115.6 + open * 1.4;
    const rx = mix(5.4, 8.8, open);
    const ry = mix(3.8, 9.2, open);
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy - ry * 0.22);
    ctx.quadraticCurveTo(cx, cy - ry * 0.52, cx + rx, cy - ry * 0.22);
    ctx.bezierCurveTo(cx + rx * 1.04, cy + ry * 1.05, cx - rx * 1.04, cy + ry * 1.05, cx - rx, cy - ry * 0.22);
    ctx.closePath();
    ctx.fillStyle = tongue;
    ctx.fill();
    ctx.lineWidth = 3.0;
    ctx.stroke();
    ctx.restore();
    return;
  }

  const cx = 110.5;
  const step = pose.chewStep;

  if (step === 0) {
    const y = 113.4;
    ctx.lineWidth = 2.9;
    ctx.beginPath();
    ctx.moveTo(cx - 6.8, y - 3.2);
    ctx.quadraticCurveTo(cx - 5.0, y, cx - 6.8, y + 3.0);
    ctx.moveTo(cx + 6.8, y - 3.2);
    ctx.quadraticCurveTo(cx + 5.0, y, cx + 6.8, y + 3.0);
    ctx.moveTo(cx - 5.4, y + 0.2);
    ctx.quadraticCurveTo(cx, y + 1.5, cx + 5.4, y + 0.2);
    ctx.stroke();
  } else if (step === 1) {
    const y = 115.4;
    ctx.beginPath();
    ctx.moveTo(cx - 6.8, y - 1.2);
    ctx.quadraticCurveTo(cx, y - 0.6, cx + 6.8, y - 2.0);
    ctx.bezierCurveTo(cx + 7.2, y + 5.8, cx - 7.2, y + 6.0, cx - 6.8, y - 1.2);
    ctx.closePath();
    ctx.fillStyle = tongue;
    ctx.fill();
    ctx.lineWidth = 2.9;
    ctx.stroke();
  } else if (step === 2) {
    const y = 114.6;
    ctx.beginPath();
    ctx.moveTo(cx - 7.4, y - 2.2);
    ctx.quadraticCurveTo(cx, y - 3.0, cx + 7.4, y - 2.2);
    ctx.bezierCurveTo(cx + 8.8, y + 11.4, cx - 8.8, y + 11.4, cx - 7.4, y - 2.2);
    ctx.closePath();
    ctx.fillStyle = tongue;
    ctx.fill();
    ctx.lineWidth = 3.0;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 8.8, y - 2.4);
    ctx.lineTo(cx - 6.4, y - 2.0);
    ctx.moveTo(cx + 6.4, y - 2.0);
    ctx.lineTo(cx + 8.8, y - 2.4);
    ctx.stroke();
  } else {
    const y = 112.4;
    ctx.beginPath();
    ctx.moveTo(cx - 4.4, y - 0.4);
    ctx.quadraticCurveTo(cx - 1.6, y + 0.6, cx, y - 2.6);
    ctx.quadraticCurveTo(cx + 1.6, y + 0.6, cx + 4.4, y - 0.4);
    ctx.bezierCurveTo(cx + 5.4, y + 13.4, cx - 5.4, y + 13.4, cx - 4.4, y - 0.4);
    ctx.closePath();
    ctx.fillStyle = tongue;
    ctx.fill();
    ctx.lineWidth = 2.9;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 7.6, y - 1.6);
    ctx.quadraticCurveTo(cx - 5.4, y + 0.4, cx - 4.2, y - 0.4);
    ctx.moveTo(cx + 4.2, y - 0.4);
    ctx.quadraticCurveTo(cx + 5.4, y + 0.4, cx + 7.6, y - 1.6);
    ctx.stroke();
  }

  ctx.restore();
}

export interface ChewCrumbsPose {
  crumbAlpha: number;
  chewStep: number;
}

export function drawDrumstickCrumbs(ctx: CanvasRenderingContext2D, pose: ChewCrumbsPose): void {
  if (pose.crumbAlpha <= 0.01) return;
  const dots = crumbFrames[pose.chewStep % crumbFrames.length];
  ctx.save();
  ctx.globalAlpha *= pose.crumbAlpha;
  ctx.fillStyle = ink;
  for (const [x, y, r] of dots) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawDrumstickOverlay(
  ctx: CanvasRenderingContext2D,
  character: Character,
  pose: DrumstickPose,
  headTransform: DOMMatrix,
  bearToScene: DOMMatrix,
): void {
  // 嘴型与碎屑先绘在头部层，鸡腿与双爪绘制在前方，送鸡腿上举啃咬时鸡腿自然遮住张开的嘴。
  ctx.save();
  ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);
  ctx.transform(headTransform.a, headTransform.b, headTransform.c, headTransform.d, headTransform.e, headTransform.f);
  drawDrumstickMouth(ctx, character, pose);
  drawDrumstickCrumbs(ctx, pose);
  ctx.restore();

  if (pose.armReach <= 0.005 && pose.drumLift <= 0.005) return;

  const fur = furColors[character];
  const { armReach: reach, drumLift: lift } = pose;
  const liftY = (1 - lift) * 34;
  const biteShiftX = pose.biteLift * 1.8;
  const biteShiftY = -pose.biteLift * 8.0;

  const drumX = 107.0 + biteShiftX;
  const drumY = 140.0 + liftY + biteShiftY + pose.drumBobY;

  ctx.save();
  clipAboveKeyboard(ctx, -0.8);
  ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);

  if (lift > 0.005) {
    drawDrumstickProp(ctx, drumX, drumY, pose.drumTilt, pose.bitten, smoothStep(lift / 0.28));
  }

  // 左爪自然斜向上捧鸡腿中腹肉块，右爪从右下方带斜角柔和握住下方鸡腿骨柄
  drawChubbyBearArm(
    ctx, fur,
    mix(74.0, 77.5, lift), mix(180.0, 165.5, lift),
    mix(74.0, drumX - 14.4, reach), mix(178.0, drumY + 3.6, lift),
    8.2, -2.4 * reach, 3.0 * lift, ink,
  );
  drawChubbyBearArm(
    ctx, fur,
    mix(164.0, 159.5, lift), mix(182.0, 169.0, lift),
    mix(158.0, drumX + 16.4, reach), mix(180.0, drumY + 13.8, lift),
    8.5, 2.4 * reach, 3.4 * lift, ink,
  );

  ctx.restore();
}
