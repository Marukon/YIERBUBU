import type { Character } from './bearScene';
import {
  clamp, clipAboveKeyboard, drawChubbyBearArm, easeInOutCubic, easeOutCubic,
  fillRoundRect, mix, oval, plateau, snackExitLift, snackExitReach, smoothStep,
} from './drawUtils';

export const colaEnterMs = 1_100;
// 还原 640 (1).gif 16 帧 × 90ms = 1440ms 一轮：4 口吸允（每口 360ms），第 3 口顶点轻眨眼
const colaCycleMs = 1_440;
const colaCycles = 4;
const colaExitMs = 780;
export const colaDurationMs = colaEnterMs + colaCycleMs * colaCycles;

export interface ColaPose {
  armReach: number;
  canLift: number;
  exitGripOffsetY?: number;
  suck: number;
  blink: number;
  mouthLatch: number;
  browAlpha: number;
}

const ink = '#48241c';
const furColors: Record<Character, string> = {
  一二: '#fffefd',
  布布: '#e4ad92',
};

// 严格取样 640 (1).gif 扁平贴纸配色：纯正红罐身 + 纯白图案 + 浅灰铝底 + 冰蓝吸管
const colaRed = '#fc5858';
const canBottomGray = '#ece8e8';
const strawBlue = '#8cd3ea';

// 加长修长化的易拉罐尺寸（高 35.6 × 宽 27.6，高宽比 1.29:1 严格对齐 640 (1).gif 56×43 罐身比例）
const canHW = 13.8;
const canTopY = -16.8;
const canBotY = 18.8;

// 平滑全红圆顶修长罐身轮廓（对齐 640 (1).gif：纯红圆弧顶、无多余灰盖）
const canBodyPath = new Path2D();
canBodyPath.moveTo(-canHW, canTopY + 5.6);
canBodyPath.bezierCurveTo(-canHW, canTopY + 0.4, -canHW * 0.56, canTopY - 0.6, 0, canTopY - 0.6);
canBodyPath.bezierCurveTo(canHW * 0.56, canTopY - 0.6, canHW, canTopY + 0.4, canHW, canTopY + 5.6);
canBodyPath.lineTo(canHW, canBotY - 4.4);
canBodyPath.bezierCurveTo(canHW, canBotY + 0.9, canHW * 0.52, canBotY + 2.6, 0, canBotY + 2.6);
canBodyPath.bezierCurveTo(-canHW * 0.52, canBotY + 2.6, -canHW, canBotY + 0.9, -canHW, canBotY - 4.4);
canBodyPath.closePath();

// 640 (1).gif 标志性下段白色拱形波浪条纹（适配修长罐身位置）
const waveRibbonPath = new Path2D(`
  M ${-canHW - 2} 7.2
  C -5.2 3.4, 5.2 2.8, ${canHW + 2} 5.4
  L ${canHW + 2} 8.6
  C 5.0 6.1, -5.0 6.7, ${-canHW - 2} 10.4
  Z
`);

// 手绘圆润白色 "COLA"（适配修长罐身，略偏右避开左侧熊爪）
const colaTextPath = new Path2D(`
  M -5.4 -3.6 C -8.1 -3.8 -8.1 1.4 -5.3 1.4
  M -1.4 -3.7 C -3.5 -3.7 -3.5 1.4 -1.4 1.4 C 0.7 1.4 0.7 -3.7 -1.4 -3.7
  M 2.4 -3.6 L 2.4 1.4 L 5.1 1.4
  M 6.5 1.4 L 8.3 -3.7 L 10.2 1.4
  M 7.1 -0.3 L 9.5 -0.3
`);

function suckPulse(phase: number): number {
  const raw = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  return raw * raw * (3 - 2 * raw);
}

export function colaPoseAt(elapsedMs: number): ColaPose {
  if (elapsedMs < colaEnterMs) {
    const p = clamp(elapsedMs / colaEnterMs, 0, 1);
    return {
      armReach: easeInOutCubic(p / 0.72),
      canLift: easeOutCubic((p - 0.10) / 0.74),
      suck: 0,
      blink: 0,
      mouthLatch: smoothStep((p - 0.68) / 0.24),
      browAlpha: smoothStep((p - 0.58) / 0.30),
    };
  }

  const activeMs = elapsedMs - colaEnterMs;
  const loopMs = activeMs % colaCycleMs;
  const sipPhase = (loopMs % 360) / 360;
  // 第 3 口吸允顶点（loopMs ≈ 900ms，对应原 GIF 第 10~12 帧）水平一字轻眨眼
  const blink = plateau(loopMs, 785, 850, 950, 1_020);

  return {
    armReach: 1,
    canLift: 1,
    suck: suckPulse(sipPhase),
    blink,
    mouthLatch: 1,
    browAlpha: 1,
  };
}

function colaBaseY(lift: number, suck: number): number {
  const drop = 1 - lift;
  return 145.8 - 0.3 * suck + drop * (28 + 32 * drop * drop);
}

function colaPalmY(baseY: number, lift: number): number {
  return mix(178, baseY + 4.4, lift);
}

export function colaExitPoseAt(exitElapsedMs: number, from: ColaPose): ColaPose | null {
  const lifted = from.canLift > 0.12;
  const duration = lifted ? colaExitMs : 240;
  if (exitElapsedMs >= duration) return null;

  const p = clamp(exitElapsedMs / duration, 0, 1);
  if (!lifted) {
    const keep = 1 - smoothStep(p);
    return {
      ...from,
      armReach: from.armReach * keep,
      canLift: from.canLift * keep,
    };
  }

  const suckFade = 1 - smoothStep(p / 0.24);
  // 记录退场开始时的握点，抬罐途中被打断也不会跳位。
  const startY = colaBaseY(from.canLift, from.suck);
  return {
    armReach: from.armReach * snackExitReach(p),
    canLift: from.canLift * snackExitLift(p),
    exitGripOffsetY: colaPalmY(startY, from.canLift) - startY,
    suck: from.suck * suckFade,
    blink: from.blink * suckFade,
    mouthLatch: from.mouthLatch * (1 - smoothStep(p / 0.28)),
    browAlpha: from.browAlpha * (1 - smoothStep(p / 0.34)),
  };
}

export function drawColaEye(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  blink: number,
  eyeShiftX: number,
): void {
  ctx.fillStyle = ink;
  const ex = cx + eyeShiftX;
  if (blink > 0.42) {
    fillRoundRect(ctx, ex - 7.8, cy - 1.55, 15.6, 3.1, 1.55);
    return;
  }
  const rx = mix(6.9, 7.6, blink * 2);
  const ry = mix(7.2, 2.2, blink * 2);
  oval(ctx, ex, cy, rx, ry);
}

export function drawColaBrows(
  ctx: CanvasRenderingContext2D,
  alpha: number,
  suck: number,
): void {
  if (alpha <= 0.01) return;
  const lift = suck * 1.15;
  const pullIn = suck * 0.75;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.65;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(76.2 + pullIn, 91.5 - lift);
  ctx.quadraticCurveTo(80.2 + pullIn, 89.2 - lift, 84.2 + pullIn, 89.0 - lift);
  ctx.moveTo(137.4 - pullIn, 89.8 - lift);
  ctx.quadraticCurveTo(141.4 - pullIn, 90.0 - lift, 145.2 - pullIn, 92.2 - lift);
  ctx.stroke();
  ctx.restore();
}

function drawColaCan(
  ctx: CanvasRenderingContext2D,
  squeeze: number,
): void {
  ctx.save();
  ctx.scale(1 - 0.02 * squeeze, 1 + 0.016 * squeeze);

  ctx.fillStyle = colaRed;
  ctx.fill(canBodyPath);

  ctx.save();
  ctx.clip(canBodyPath);

  ctx.fillStyle = '#fcfcfc';
  ctx.fill(waveRibbonPath);

  ctx.strokeStyle = '#fcfcfc';
  ctx.lineWidth = 2.05;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(colaTextPath);

  ctx.beginPath();
  ctx.ellipse(0, canBotY - 1.4, canHW - 0.6, 3.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = canBottomGray;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.55;
  ctx.stroke();

  ctx.restore();

  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(canBodyPath);

  ctx.restore();
}

function drawBentStraw(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  kneeX: number,
  kneeY: number,
  tipX: number,
  tipY: number,
): void {
  const traceStraw = () => {
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    const v1x = baseX - kneeX;
    const v1y = baseY - kneeY;
    const l1 = Math.max(0.001, Math.hypot(v1x, v1y));
    const v2x = tipX - kneeX;
    const v2y = tipY - kneeY;
    const l2 = Math.max(0.001, Math.hypot(v2x, v2y));
    const r = Math.min(4.0, l1 * 0.45, l2 * 0.45);
    const p1x = kneeX + (v1x / l1) * r;
    const p1y = kneeY + (v1y / l1) * r;
    const p2x = kneeX + (v2x / l2) * r;
    const p2y = kneeY + (v2y / l2) * r;
    ctx.lineTo(p1x, p1y);
    ctx.quadraticCurveTo(kneeX, kneeY, p2x, p2y);
    ctx.lineTo(tipX, tipY);
  };

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';

  traceStraw();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 5.4;
  ctx.stroke();

  traceStraw();
  ctx.strokeStyle = strawBlue;
  ctx.lineWidth = 2.3;
  ctx.stroke();

  ctx.restore();
}

// 两半非对称吸允几何：
// 1. w 底部线纵坐标全程锁死在 botY 不向下移动，随右竖线收紧同步向左缩短；
// 2. 右侧竖线（吸管指向侧）底端向下微延至 botY + 1.9，由外凸 ")" 过渡为直立 "|" 再反弯为柔和内凹 "("，
//    内凹弧顶正对并精准衔接在 w 底线 botY 处；
// 3. 左半边（吸管进入侧）底线同高锁死，仅被右半边轻微向右带收。
function drawSuckingMouth(
  ctx: CanvasRenderingContext2D,
  character: Character,
  pose: ColaPose,
): void {
  if (pose.mouthLatch < 0.45) return;

  const suck = pose.suck;
  const fur = furColors[character];
  const cx = 110.8;
  const cy = 112.6;
  const botY = cy + 3.6;

  const centerX = cx;
  const centerY = cy + 0.1;

  const leftTopX = mix(cx - 7.3, cx - 6.0, suck);
  const leftTopY = cy - 0.2;
  const leftBotX = mix(cx - 5.2, cx - 4.2, suck);
  const leftCtrlX = mix(cx - 7.8, cx - 6.5, suck);

  const rightTopX = mix(cx + 7.2, cx + 4.4, suck);
  const rightTopY = cy - 0.2;
  const rightEndX = mix(cx + 5.6, cx + 4.6, suck);
  const rightEndY = botY + 1.9 * suck;
  const rightCtrlX = mix(cx + 7.9, cx + 2.75, suck);
  const rightCtrlY = (rightTopY + rightEndY) * 0.5;

  const tJoin = (botY - rightTopY) / (rightEndY - rightTopY);
  const invT = 1 - tJoin;
  const rightJoinX = invT * invT * rightTopX + 2 * invT * tJoin * rightCtrlX + tJoin * tJoin * rightEndX;

  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.fillStyle = fur;
  oval(ctx, cx - 0.6, cy + 0.4, 3.4, 2.3);

  ctx.lineWidth = 2.95;

  ctx.beginPath();
  ctx.moveTo(leftTopX, leftTopY);
  ctx.quadraticCurveTo(leftCtrlX, cy + 2.0, leftBotX, botY);
  ctx.quadraticCurveTo(mix(cx - 2.2, cx - 1.8, suck), botY, centerX, centerY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(centerX, centerY);
  ctx.quadraticCurveTo(mix(cx + 2.4, cx + 1.4, suck), botY, rightJoinX, botY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(rightTopX, rightTopY);
  ctx.quadraticCurveTo(rightCtrlX, rightCtrlY, rightEndX, rightEndY);
  ctx.stroke();

  ctx.restore();
}

export function drawColaOverlay(
  ctx: CanvasRenderingContext2D,
  character: Character,
  pose: ColaPose,
  headTransform: DOMMatrix,
  bearToScene: DOMMatrix,
): void {
  if (pose.canLift <= 0.005) return;
  const fur = furColors[character];
  const { canLift: lift, suck, exitGripOffsetY } = pose;
  const canSqueeze = suck * 0.4;

  const canX = 101.2;
  const drop = 1 - lift;
  const baseY = colaBaseY(lift, suck);
  const palmY = colaPalmY(baseY, lift);
  // 手臂沿原轨迹下摆，罐身跟随掌心。手藏到键盘后，再让吸管走完剩余行程。
  const canY = exitGripOffsetY === undefined ? baseY
    : mix(baseY, palmY - exitGripOffsetY, smoothStep((lift - 0.20) / 0.27));

  ctx.save();
  clipAboveKeyboard(ctx, -0.8);
  ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);

  const sy = 1 + 0.016 * canSqueeze;
  const strawBaseY = canY + (canTopY + 1.4) * sy;
  const mouthCenter = headTransform.transformPoint({
    x: 110.8,
    y: 113.8 + suck * 0.5,
  });
  const tipX = mix(canX + 6.0, mouthCenter.x, pose.mouthLatch);
  const tipY = mix(strawBaseY - 19.5, mouthCenter.y, pose.mouthLatch);

  drawBentStraw(ctx, canX, strawBaseY, canX, strawBaseY - 7.8, tipX, tipY);

  ctx.save();
  ctx.translate(canX, canY);
  drawColaCan(ctx, canSqueeze);
  ctx.restore();

  // 沿用鸡腿的下摆方式，臂根和爪心分别回落到键盘后。
  const canLeft = canX - canHW * (1 - 0.02 * canSqueeze);
  const reach = Math.max(lift, pose.armReach);
  drawChubbyBearArm(
    ctx, fur, mix(74, 78, lift), mix(180, 163 + 8 * drop, lift),
    mix(74, canLeft + 0.8, reach), palmY,
    8.5, -1.8 * reach, 2.8 * lift, ink,
  );
  ctx.restore();

  if (pose.mouthLatch >= 0.45) {
    ctx.save();
    ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);
    ctx.transform(headTransform.a, headTransform.b, headTransform.c, headTransform.d, headTransform.e, headTransform.f);
    drawSuckingMouth(ctx, character, pose);
    ctx.restore();
  }
}
