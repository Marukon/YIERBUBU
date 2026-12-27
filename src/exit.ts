import { bearToScene, colors, drawBearScene, drawWorkstation, ink, type Character, type Workstation } from './bearScene';
import { clamp, easeOutCubic, smoothStep } from './drawUtils';
import { exitFrames } from './exitPoses';
import {
  exitMotionAt, frameDurationMs, prepMs, startFrame, trembleFrame, type ExitMotion,
} from './exitMotion';
import { drawKeyboard } from './keyboard';
import { drawMouse } from './mouse';

// 还原 697.gif（一二）与 698.gif（布布）的「蹬桌下班」退场动作：
// 0–160ms 静默态实心微沉起势 + 皱眉，160–2700ms 播放 #3–#23 蹬远旋转退场，
// 并在 #9 蹬桌瞬间同步触发键盘被蹬走滑动，#10 起以纯矢量笔触绘制「下班」。
export { exitMs } from './exitMotion';

const gifScale = 2.06;
const originX = 96;
const originY = 2;
const poseScale = gifScale * 240 / 640;

const noRub = { x: 0, y: 0, amount: 0 };

// 矢量「下班」手写笔触（在原始 240×240 GIF 坐标系中定位，避免低清位图白边与闪烁）。
const xiabanStrokes = new Path2D([
  // 下
  'M 14 49 Q 29 48 45 48',
  'M 29.5 49 Q 29.8 65 30.2 80',
  'M 35 59 Q 39.5 61.5 43.5 65',
  // 班：左「王」
  'M 10 101 Q 16.5 100.5 23 100',
  'M 11 113 Q 17 113 23 113',
  'M 17 101 L 17.5 126.5',
  'M 11 128 Q 17.5 127 24.5 125.5',
  // 班：中「丶」与竖撇
  'M 28.5 107.5 L 28.5 115.5',
  'M 35 94 Q 34 114 32 130.5',
  // 班：右「王」
  'M 39.5 101.5 Q 46.5 101 52.5 100.5',
  'M 39 113.5 Q 46.5 113 53.5 113',
  'M 46.5 102 Q 46.2 114 45.5 127',
  'M 38.5 128 Q 47 127.5 55.5 127.5',
].join(' '));

// #3–#5 按姿态定时刷新，从 #6 起连续绘制桌面抖动、滑出和文字。
export function exitHoldUntil(time: number): number {
  const frame = Math.floor((time - prepMs) / frameDurationMs);
  if (frame < 0 || startFrame + frame >= trembleFrame) return 0;
  return prepMs + (frame + 1) * frameDurationMs;
}

function drawTransitionBrows(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.transform(bearToScene.a, bearToScene.b, bearToScene.c, bearToScene.d, bearToScene.e, bearToScene.f);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(82, 95);
  ctx.lineTo(90, 99);
  ctx.moveTo(140, 95);
  ctx.lineTo(132, 99);
  ctx.stroke();
  ctx.restore();
}

// 原画上边界在画面内部时，补齐转身时被裁掉的耳尖。
function drawEarTips(ctx: CanvasRenderingContext2D, frame: number, isBubu: boolean): void {
  ctx.fillStyle = ink;
  if (frame === 13) {
    ctx.fill(new Path2D('M503 0 Q516 -5 529 0 V3 H503Z'));
  } else if (frame === 14) {
    ctx.fill(new Path2D('M329 0 Q353 -22 378 0 V3 H329Z'));
    if (isBubu) {
      ctx.fill(new Path2D('M435 0 Q465 -33 496 0 V3 H435Z'));
      ctx.fillStyle = colors.布布.fur;
      ctx.fill(new Path2D('M446 0 Q466 -17 486 0 V2 H446Z M337 0 Q352 -9 366 0 V1 H337Z'));
    } else {
      ctx.fill(new Path2D('M443 0 Q465 -20 487 0 V3 H443Z'));
    }
  }
}

type ExitScene = 'desk' | 'exit' | 'framed';

function drawExitPose(
  ctx: CanvasRenderingContext2D,
  character: Character,
  rawFrame: number,
  scene: ExitScene,
): void {
  const atDesk = scene === 'desk';
  const isBubu = character === '布布';
  // #22、#23 角色已离开画面，桌面和文字继续播放。
  const index = Math.floor(rawFrame) - startFrame;
  if (index >= exitFrames.length) return;
  const frame = exitFrames.get(index);
  const pose = frame[character];

  // #14–#17 把原画的右边界移到画布外，避免出画时提前截断。
  const exitSlideX = 10 * smoothStep((rawFrame - 14) / 3);
  ctx.save();
  ctx.translate(originX + exitSlideX, originY);
  ctx.scale(poseScale, poseScale);
  if (atDesk) {
    ctx.beginPath();
    ctx.rect(0, -60, 640, frame.chairBottom + 68);
    ctx.clip();
  }
  if (scene !== 'exit') drawEarTips(ctx, Math.floor(rawFrame), isBubu);
  ctx.fillStyle = ink;
  ctx.fill(pose.outline, 'evenodd');
  ctx.fillStyle = colors[character].fur;
  ctx.fill(pose.fur, 'evenodd');
  if (frame.limbs) {
    ctx.lineWidth = frame.limbs.width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    ctx.stroke(frame.limbs.folds);
  }
  ctx.fillStyle = ink;
  if (pose.pads) ctx.fill(pose.pads);
  if (pose.bow) ctx.fill(pose.bow);
  if (pose.cheeks) {
    ctx.fillStyle = colors[character].blush;
    ctx.fill(pose.cheeks);
  }
  if (pose.mouth) {
    ctx.fillStyle = '#fd7673';
    ctx.fill(pose.mouth);
  }

  const shell = ctx.createLinearGradient(0, frame.chairTop, 0, frame.chairBottom);
  shell.addColorStop(0, isBubu ? '#8b7570' : '#ffc1c3');
  shell.addColorStop(1, isBubu ? '#796764' : '#f2b3b5');
  ctx.fillStyle = shell;
  ctx.fill(isBubu && frame.bubuChair ? frame.bubuChair : frame.chair);
  if (pose.base && !atDesk) {
    ctx.fillStyle = '#d4cecc';
    ctx.fill(pose.base);
  }
  ctx.restore();
}

function drawXiabanText(ctx: CanvasRenderingContext2D, rawFrame: number): void {
  if (rawFrame < 10) return;
  const enter = clamp((rawFrame - 10) / 0.85);
  const pop = 0.84 + 0.16 * easeOutCubic(enter) + 0.04 * Math.sin(enter * Math.PI);
  const bobY = Math.sin((rawFrame - 10) * 0.95) * 1.1;

  ctx.save();
  ctx.globalAlpha *= smoothStep(enter * 1.4);
  ctx.translate(originX + 29 * gifScale, originY + 90 * gifScale + bobY);
  ctx.scale(gifScale * pop, gifScale * pop);
  ctx.translate(-32, -90);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 保留原画风格的细白描边（纯矢量渲染，深色桌面上清晰且无闪烁）
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4.6 + 3.0;
  ctx.stroke(xiabanStrokes);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4.6;
  ctx.stroke(xiabanStrokes);
  ctx.restore();
}

function drawKickedWorkstation(
  ctx: CanvasRenderingContext2D,
  { brace, tremble, kick }: ExitMotion,
  character: Character,
  { pressDepths, mouse, devicesFacePet, keyboardLayout }: Workstation,
): void {
  const kbDx = -2 * brace + tremble * 0.5 - 34 * kick;
  const kbDy = 2 * brace + tremble * 0.4 + 22 * kick;
  const kbRot = (-6.5 * kick * Math.PI) / 180;

  ctx.save();
  ctx.translate(300 + kbDx, 395 + kbDy);
  ctx.rotate(kbRot);
  ctx.translate(-300, -395);
  drawKeyboard(ctx, pressDepths, character, devicesFacePet, keyboardLayout);
  ctx.restore();

  ctx.save();
  ctx.translate(-12 * kick, 7 * kick);
  drawMouse(ctx, mouse, character === '一二', devicesFacePet);
  ctx.restore();
}

// 人物和转椅可在不同工位复用。文字和被蹬动的设备由各自的场景绘制。
export function drawExitingBear(
  ctx: CanvasRenderingContext2D, { t, rawFrame }: ExitMotion, character: Character, workstation: Workstation,
  scene: ExitScene = 'exit',
): void {
  if (t >= prepMs) {
    drawExitPose(ctx, character, rawFrame, scene);
    return;
  }
  ctx.save();
  ctx.translate(0, 4 * easeOutCubic(t / prepMs));
  drawBearScene(ctx, null, null, workstation, character, 'left', noRub, null, undefined, 0);
  if (t >= 60) drawTransitionBrows(ctx);
  ctx.restore();
}

export function drawExit(
  ctx: CanvasRenderingContext2D,
  elapsedMs: number,
  character: Character,
  workstation: Workstation,
): void {
  const motion = exitMotionAt(elapsedMs);
  drawExitingBear(ctx, motion, character, workstation);
  drawExitForeground(ctx, motion, character, workstation);
}

export function drawExitForeground(
  ctx: CanvasRenderingContext2D, motion: ExitMotion, character: Character, workstation: Workstation,
): void {
  if (motion.t < prepMs) {
    drawWorkstation(ctx, workstation, character);
    return;
  }
  drawXiabanText(ctx, motion.rawFrame);
  drawKickedWorkstation(ctx, motion, character, workstation);
}
