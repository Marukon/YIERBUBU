import type { WornHeadphones } from './accessories';
import { colors, drawBearScene, drawWorkstation, ink, type Workstation } from './bearScene';
import { bell, clamp, clipAboveKeyboard, mix, oval, poseSequence, smoothStep } from './drawUtils';
import { nuzzleFrames, nuzzlePaths } from './nuzzleFrames';
import { nuzzleTurnMs, nuzzlePoseAt } from './nuzzleMotion';

const scale = 1.89;
const fills = [ink, colors.一二.fur, colors.一二.blush, '#ff8686'];
// 图集每 90 ms 换帧，布布的头部和进出场则每 30 ms 采样。
const visitorFrames = poseSequence(nuzzleFrames.map(ids => () =>
  ids.map(id => id ? new Path2D(nuzzlePaths[id]) : null)));

function drawVisitor(ctx: CanvasRenderingContext2D, frame: number, t: number): void {
  const layers = visitorFrames.get(frame);
  const travel = clamp((t - 300) / 300);
  ctx.save();
  ctx.translate(-128 * (1 - travel), -11 * Math.sin(travel * Math.PI) ** 2);
  ctx.translate(240 * scale, -69);
  ctx.scale(-scale, scale);
  for (let i = 0; i < 4; i++) {
    const path = layers[i];
    if (!path) continue;
    ctx.fillStyle = fills[i];
    ctx.fill(path, 'evenodd');
  }
  ctx.restore();
  const hearts = layers[4];
  if (!hearts) return;
  ctx.save();
  // 桌面窗口在键盘场景上方预留 50 单位，网页画布可能没有留白。
  const transform = ctx.getTransform();
  const top = Math.max(0, 22 - transform.f / transform.d);
  ctx.translate(240 * scale, -69 + top);
  ctx.scale(-scale, scale);
  ctx.translate(1, -10);
  ctx.fillStyle = '#ff8686';
  ctx.fill(hearts, 'evenodd');
  ctx.restore();
}

const torsoPath = new Path2D('M145 410 Q115 497 118 621 H482 Q482 520 451 409Z');
const armPath = new Path2D('M-22 -33 Q12 -40 54 -35 C100 -42 101 35 55 36 Q25 38 -19 34');
const bowPath = new Path2D('M-210 -48 Q-76 36 -44 31 C-63 92 -20 91 0 58 C22 99 62 87 44 31 Q130 22 210 -48Z');
const mouthPath = new Path2D('M-13 15 Q-5 14 0 9 Q6 14 13 15');

// 末帧先睁眼，视线先于肩膀转向左侧，再小跑离场。
function drawDeparture(c: CanvasRenderingContext2D, t: number): void {
  const p = smoothStep((t - 2870) / 315);
  const face = smoothStep((t - nuzzleTurnMs) / 300);
  const shoulder = smoothStep((t - 2930) / 320);
  const run = clamp((t - 3110) / 810);
  const travel = run < 0.16 ? (run * run) / 0.32 : run - 0.08;
  const step = run * 4 * Math.PI;
  const bounce = Math.sin(step) ** 2;
  const lift = bell(t, 2900, 3025, 3175);
  const dip = bell(t, 3060, 3175, 3280);
  const x = 150 - 13 * p - travel * 339;
  const y = 79 - 10 * lift + 5 * dip - 14 * bounce;
  const d = 1 - 2 * p;
  const dir = 1 - 2 * face;
  const open = smoothStep((t - nuzzleTurnMs) / 120);
  const white = colors.一二.fur;
  c.save();
  c.translate(x, y);
  c.scale(0.5, 0.5);
  c.translate(-300, 0);
  c.strokeStyle = ink;
  c.lineWidth = 12.7;
  c.save();
  c.translate(300, 464);
  c.rotate(-0.065 * (1 - 2 * shoulder));
  c.translate(-300, -464);
  c.fillStyle = white;
  c.fill(torsoPath);
  c.stroke(torsoPath);
  for (const s of [-1, 1]) {
    c.save();
    c.translate(300 + s * 151, 469 + 21 * s * (1 - 2 * shoulder) + (s > 0 ? 33 : 14) * (1 - p));
    c.scale(s * (s > 0 ? 0.5 + 0.5 * p : 1), 1);
    c.rotate(-0.14 + 0.26 * s * (1 - 2 * shoulder) + 0.33 * Math.sin(step) * s);
    c.fill(armPath);
    c.stroke(armPath);
    c.restore();
  }
  c.restore();
  c.save();
  c.translate(300 - 7 * lift, 269);
  c.rotate(0.043 * Math.sin(step) + 0.037 * lift);
  c.translate(-300, -269);
  // 转身时交换两颊的控制点，保持下巴宽度。
  const turnX = (a: number, b: number) => mix(a, b, p);
  const h = new Path2D();
  h.moveTo(300, 55);
  h.bezierCurveTo(470, 55, turnX(578, 562), turnX(178, 173), turnX(538, 543), turnX(362, 304));
  h.bezierCurveTo(turnX(549, 533), turnX(478, 390), turnX(443, 464), turnX(479, 451), 300, 466);
  h.bezierCurveTo(
    turnX(136, 157),
    turnX(451, 479),
    turnX(67, 51),
    turnX(390, 478),
    turnX(57, 62),
    turnX(304, 362),
  );
  h.bezierCurveTo(turnX(38, 22), turnX(173, 178), 130, 55, 300, 55);
  c.save();
  c.translate(300 + 24 * dir, 459);
  c.rotate(0.081 * d);
  c.fillStyle = ink;
  c.fill(bowPath);
  c.restore();
  c.fillStyle = ink;
  const ear = (s: number) => oval(c, 300 + s * 174 + 24 * d, 102 + s * 19 * d, 50, 50);
  ear(-1);
  ear(1);
  c.fillStyle = white;
  c.fill(h);
  c.save();
  c.clip(h);
  c.fillStyle = colors.一二.blush;
  for (const s of [-1, 1]) oval(c, 300 + s * 164 + 66 * dir, 396 + 15 * dir * s, 47, 47);
  c.restore();
  c.stroke(h);
  c.fillStyle = ink;
  if (Math.abs(d) > 0.06) {
    const side = d > 0 ? -1 : 1,
      r = 50 * smoothStep(Math.abs(d) * 1.33);
    oval(c, 300 + side * 174 + 24 * d, 102 + side * 19 * d, r, r);
  }
  c.save();
  c.translate(300 + 70 * dir, 336 + 12 * lift);
  c.rotate(0.095 * dir);
  c.lineWidth = 12;
  for (const side of [-1, 1]) {
    if (open < 0.27) {
      c.beginPath();
      c.moveTo(side * 83 - 16, -3);
      c.quadraticCurveTo(side * 83, -10, side * 83 + 16, -3);
      c.stroke();
    } else oval(c, side * 83, 0, 23, 23 * open);
  }
  c.lineWidth = 10.5;
  c.stroke(mouthPath);
  c.restore();
  c.restore();
  c.restore();
}

export function drawNuzzleFrame(
  ctx: CanvasRenderingContext2D,
  workstation: Workstation,
  elapsedMs: number,
  headphones: WornHeadphones,
): void {
  const pose = nuzzlePoseAt(elapsedMs);
  const { frame } = pose;
  ctx.save();
  clipAboveKeyboard(ctx, -0.5);
  // 先画椅子和布布，再叠加一二，最后由前景键鼠遮住桌沿。
  drawBearScene(
    ctx, null, null, workstation, '布布', 'left', { x: 0, y: 0, amount: 0 }, null,
    undefined, 0, { kind: 'nuzzle', pose }, false, undefined, undefined, false, headphones,
  );
  if (frame !== null) drawVisitor(ctx, frame, elapsedMs);
  else if (elapsedMs >= nuzzleTurnMs && elapsedMs < 3920) {
    ctx.lineCap = ctx.lineJoin = 'round';
    drawDeparture(ctx, elapsedMs);
  }
  ctx.restore();
  drawWorkstation(ctx, workstation, '布布');
}
