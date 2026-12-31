import { EARPODS_MODEL_ID, type WornHeadphones } from './accessories';
import { restingEars } from './aiVectorFrame';
import {
  bearToScene, bubuHeadSegments, colors, drawBubuEar, drawSceneChair, drawWorkstation, ink,
  sideHeadSegments, typingArmPoints, type Character, type PawMotion, type Workstation,
} from './bearScene';
import { bell, mix, oval, plateau, smoothStep } from './drawUtils';
import { drawWornEarPods } from './earPods';
import { highFivePoseAt, type HighFivePose } from './entranceMotion';
import type { Pt } from './entranceShowData';
import {
  drawRestingLaptop, drawWorkChair, drawWorkFocus, HOST_GROUP_END_SCALE, HOST_GROUP_END_TX, HOST_GROUP_END_TY,
  pairCenter, seatSpacing, segmentsToHeadPaths, WORK_EXACT_FRAMES, workToScene,
} from './entranceWork';
import { drawHeadphoneBand, drawHeadphoneCups } from './overEarHeadphones';

// yes.gif 的 240 × 240 坐标系。两侧都朝本地的 +x 方向，x=120 始终是同一个击掌点。
const scale = 1.5;
// 肩膀始终在同一张桌子的坐姿高度，椅子、身体和头一起水平滑动。
const shoulderY = 202;
const originY = pairCenter.y - shoulderY * scale;
const middle = 120;
// 两椅一起向键盘侧让出一只爪子的宽度，掌沿在两台设备之间相接。
const clapOffset = -24;
const hostCamera = new DOMMatrix().translate(HOST_GROUP_END_TX, HOST_GROUP_END_TY)
  .scale(HOST_GROUP_END_SCALE);
const hostToScene = hostCamera.multiply(bearToScene);
const seatX = 60;
const hostSeatX = hostToScene.transformPoint({ x: 120, y: 143 }).x;
const travel = pairCenter.x - seatX * scale - hostSeatX;

const bow = new Path2D('M-10 -6 H10 Q12 4 10 10 Q4 16 0 9 Q-3 16 -9 12 Q-13 9 -10 -6Z');
const smileLine = new Path2D('M-5 -0.8 Q-4 2.3 0 -0.3 Q4 2.3 5 -0.8');

const restingHead = [
  [25, 202], [9, 196, 4, 184, 4, 167], [4, 150, 8, 137, 18, 127],
  [28, 117, 43, 113, 60, 113], [77, 113, 93, 118, 103, 130],
  [113, 142, 115, 158, 115, 174], [119, 193, 111, 201, 97, 204],
  [85, 207, 73, 208, 59, 208], [45, 208, 35, 206, 25, 202],
];

// 取敲键末帧的曲线反向排列，保证转头时每段始终连接同一侧的耳根、脸颊和下巴。
function inwardHead(head: readonly (readonly number[])[]) {
  return [
    head[6].slice(-2),
    ...[6, 5, 4, 3, 2, 1, 8, 7].map(i => [
      head[i][2], head[i][3], head[i][0], head[i][1], ...head[i - 1].slice(-2),
    ]),
  ];
}

// 思考结束后右侧角色已垂臂，转头时从低腕帧的脸部轮廓开始。
const lowWrist = { work: WORK_EXACT_FRAMES[1], head: inwardHead(WORK_EXACT_FRAMES[1].headShape) };
const highWrist = { work: WORK_EXACT_FRAMES[2], head: inwardHead(WORK_EXACT_FRAMES[2].headShape) };

const seatedHeads = { 布布: bubuHeadSegments, 一二: sideHeadSegments };
const guestHeads = { 布布: inwardHead(bubuHeadSegments), 一二: inwardHead(sideHeadSegments) };

function drawFace(
  ctx: CanvasRenderingContext2D, who: Character, right: boolean, pose: HighFivePose,
  worn: WornHeadphones = null,
): void {
  const bubu = who === '布布';
  const { turn, glance, raise, contact, bounce, frame, smile } = pose;
  const { work, head } = bubu ? lowWrist : highWrist;
  const atLaptop = right && !pose.returning;
  const from = atLaptop ? head : right ? guestHeads[who] : seatedHeads[who];
  const start = atLaptop ? workToScene : hostToScene;
  const seatShift = right && pose.returning ? seatSpacing : 0;
  const startX = (x: number) => middle + (right ? -1 : 1) * (start.a * x + start.e + seatShift - pairCenter.x) / scale;
  const startY = (y: number) => (start.d * y + start.f - originY) / scale;
  const lean = 0.073 * raise + 0.067 * contact * (1 - pose.release);
  const dx = 2.1 * raise - 0.5 * contact - 0.3 * bounce;
  const dy = -3 * raise - 3 * contact - 1.6 * bounce;
  const target = new DOMMatrix().translate(60 + dx, 160 + dy)
    .rotate(-lean * 180 / Math.PI).scale(1, 1 - 0.04 * contact).translate(-60, -160);
  const point = (x: number, y: number, tx: number, ty: number): Pt => [
    mix(startX(x), target.a * tx + target.c * ty + target.e, turn),
    mix(startY(y), target.b * tx + target.d * ty + target.f, turn),
  ];
  const segs = from.map((seg, i) => {
    const result: number[] = [];
    for (let j = 0; j < seg.length; j += 2) {
      result.push(...point(seg[j], seg[j + 1], restingHead[i][j], restingHead[i][j + 1]));
    }
    return result;
  });
  const paths = segmentsToHeadPaths(segs);
  const outer = atLaptop ? work.yierRightEar : right ? [173, 40] : [66, 40];
  const inner = atLaptop ? (bubu ? work.bubuLeftEar.outer : work.yierLeftEar) : right ? [66, 40] : [173, 40];
  const [ex, ey] = point(outer[0], outer[1], 21, 125);
  const [ix, iy] = point(inner[0], inner[1], 98, 123);

  // 左侧主机佩戴耳机时，按当前双耳位置与转头进度同步绘制头梁、耳罩或耳塞。
  const hostWorn = !right ? worn : null;
  let hpMatrix: DOMMatrix | null = null;
  if (hostWorn) {
    const { leftEar, rightEar } = restingEars(who);
    const angle = Math.atan2(iy - ey, ix - ex) - Math.atan2(rightEar.y - leftEar.y, rightEar.x - leftEar.x);
    const span = Math.hypot(ix - ex, iy - ey) / Math.hypot(rightEar.x - leftEar.x, rightEar.y - leftEar.y);
    hpMatrix = new DOMMatrix()
      .translate((ex + ix) / 2, (ey + iy) / 2)
      .rotate(angle * 180 / Math.PI)
      .scale(span)
      .translate(-(leftEar.x + rightEar.x) / 2, -(leftEar.y + rightEar.y) / 2);
  }

  ctx.save();
  if (hostWorn && hostWorn !== EARPODS_MODEL_ID && hpMatrix) {
    ctx.save();
    ctx.transform(hpMatrix.a, hpMatrix.b, hpMatrix.c, hpMatrix.d, hpMatrix.e, hpMatrix.f);
    drawHeadphoneBand(ctx, hostWorn, 0, turn);
    ctx.restore();
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.75;
  if (bubu) {
    ctx.save();
    ctx.scale(0.75, 0.75);
    drawBubuEar(ctx, ex / 0.75, -0.45, ey / 0.75);
    drawBubuEar(ctx, ix / 0.75, 0.45, iy / 0.75);
    ctx.restore();
  } else {
    ctx.fillStyle = ink;
    oval(ctx, ix, iy, 12, 11.6, 0.4);
    oval(ctx, ex, ey, 11.7, 11.9, -0.4);
  }
  ctx.fillStyle = colors[who].fur;
  ctx.fill(paths.outline);
  ctx.save();
  ctx.clip(paths.outline);
  ctx.fillStyle = colors[who].blush;
  const cheek = atLaptop ? (bubu ? work.bubuRightBlush : work.yierRightBlush) : right ? [155.5, 130.5] : [57, 128];
  const inside = atLaptop ? (bubu ? work.bubuLeftBlush : work.yierLeftBlush) : right ? [56.5, 128] : [157, 131];
  oval(ctx, ...point(cheek[0], cheek[1], 40 + contact * 4, 190), 10.8, 10.8);
  oval(ctx, ...point(inside[0], inside[1], 112, 186), mix(10, 7, turn), 10.7, -lean);
  ctx.restore();
  if (bubu) {
    // 布布腮帮下的短弧延伸至外侧肩根，挥臂时顺着胳膊上沿走平。
    const [x, y] = segs[0];
    const wave = contact * (1 - pose.release);
    const length = mix(atLaptop ? 25 : 0, 10 + 6 * wave, turn);
    const slope = mix(atLaptop ? 5.5 : 0, 3 * (1 - wave), turn);
    paths.cheeks.moveTo(x, y);
    paths.cheeks.quadraticCurveTo(x + length * 0.4, y + mix(atLaptop ? 4.95 : 0, 2 * (1 - wave), turn), x + length, y + slope);
  }
  // 布布回正后，近耳内缘和待机姿势一样盖住头部描边。
  ctx.save();
  if (bubu && pose.returning && turn < 0.65) {
    const cover = smoothStep(1 - turn / 0.65);
    const earClip = new Path2D();
    earClip.rect(-100, 0, 300, 250);
    earClip.ellipse(right ? ex : ix, right ? ey : iy, 9.7 * cover, 10.1 * cover, right ? -0.35 : 0.35, 0, 2 * Math.PI);
    ctx.clip(earClip, 'evenodd');
  }
  ctx.stroke(bubu ? paths.cheeks : paths.outline);
  ctx.restore();
  ctx.fillStyle = ink;
  if (!bubu) {
    // 一二转向同伴时，外侧耳朵逐渐盖住头廓。
    const nearEar = right ? 1 : smoothStep((turn - 0.35) / 0.65);
    if (pose.returning && !right) {
      const cover = smoothStep((0.7 - turn) / 0.6);
      oval(ctx, ix, iy, 12.3 * cover, 12 * cover, 0.35);
    }
    if (nearEar > 0) oval(ctx, ex - 4 * (1 - nearEar), ey, 11.7 * nearEar, 11.9 * nearEar, -0.4);
  }

  const leftEye = pose.returning ? [84.5, 108.5] : [90, 108];
  const rightEye = pose.returning ? [137.5, 109.5] : [143, 107];
  const far = atLaptop ? work.rightEye : right ? rightEye : leftEye;
  const near = atLaptop ? work.leftEye : right ? leftEye : rightEye;
  const blink = Math.max(pose.blink, bubu ? plateau(frame, 5.5, 6, 9.2, 10.2)
    : bell(frame, 9.3, 10, 11.2));
  for (const [eye, x, y] of [[far, 57, 174], [near, 97, 172]] as const) {
    const [px, py] = point(eye[0], eye[1], x, y);
    ctx.save();
    ctx.translate(px + (glance - turn) * 15, py);
    ctx.rotate(-lean);
    oval(ctx, 0, 0, 5.1, mix(5.1, 1.4, blink));
    ctx.restore();
  }
  if (right && frame < 1.3) {
    ctx.save();
    ctx.translate(startX(0) + turn * 32, startY(0));
    ctx.scale(-start.a / scale, start.d / scale);
    drawWorkFocus(ctx, work, 1 - smoothStep(frame / 1.3), 1);
    ctx.restore();
  }
  ctx.save();
  const mouth = atLaptop ? work.mouth : pose.returning ? [111, 114.5] : [116, 111];
  const [mx, my] = point(mouth[0], mouth[1], 78, 175);
  ctx.translate(mx + (glance - turn) * 15, my);
  ctx.rotate(-lean);
  ctx.lineWidth = 2;
  if (smile > 0) {
    const length = (bubu ? 8 : 14) * smile;
    ctx.fillStyle = '#ff848b';
    ctx.beginPath();
    ctx.moveTo(-3.4, 0);
    ctx.bezierCurveTo(-4.7, length, -2.4, length, 0, length);
    ctx.bezierCurveTo(2.4, length, 4.7, length, 3.4, 0);
    ctx.fill();
    ctx.stroke();
  }
  ctx.stroke(smileLine);
  ctx.restore();

  if (hostWorn && hpMatrix) {
    if (hostWorn === EARPODS_MODEL_ID) {
      // 在 yes.gif 坐标系内以桌沿裁剪绘制耳塞和自然垂线。
      ctx.save();
      clipAtDesk(ctx, false);
      drawWornEarPods(ctx, hpMatrix, new DOMMatrix(), restingEars(who), turn);
      ctx.restore();
    } else {
      ctx.save();
      ctx.transform(hpMatrix.a, hpMatrix.b, hpMatrix.c, hpMatrix.d, hpMatrix.e, hpMatrix.f);
      drawHeadphoneCups(ctx, hostWorn, 0, true, turn);
      ctx.restore();
    }
  }
  ctx.restore();
}

function clipAtDesk(ctx: CanvasRenderingContext2D, right: boolean): void {
  ctx.beginPath();
  ctx.rect(-100, 0, 300, right ? 224 : 223);
  ctx.clip();
}

function bodyX(turn: number) {
  return seatX - (1 - turn) * travel / scale;
}

function drawBody(ctx: CanvasRenderingContext2D, who: Character, pose: HighFivePose): void {
  const { turn, contact } = pose;
  const x = bodyX(turn);
  const y = shoulderY;
  ctx.lineWidth = 2.7;
  ctx.strokeStyle = ink;
  ctx.fillStyle = colors[who].fur;
  const side = x - mix(pose.returning ? 28 : 39, 34 - 3 * pose.raise, turn);
  const outer = new Path2D();
  outer.moveTo(side, 241);
  outer.quadraticCurveTo(side + 3 * turn, y + 2, x - 26, y - 13);
  outer.lineTo(x + 30, y - 13);
  // 从手臂下缘的终点接出身体侧线，避免穿过抬起的胳膊。
  const ax = mix(x + (pose.returning ? 26 : 30), innerPoint(18, pose, who === '布布'), turn);
  const ay = mix(y - 13, innerPoint(19, pose, who === '布布'), turn);
  const bottom = mix(x + (pose.returning ? 37 : 39), ax + 2 - 7 * contact, turn);
  const cx = mix(x + (pose.returning ? 34 : 39), ax, turn);
  const cy = mix(y + 2, ay + 12, turn);
  const body = new Path2D(outer);
  body.lineTo(ax, y - 13);
  body.lineTo(ax, ay);
  body.quadraticCurveTo(cx, cy, bottom, 241);
  ctx.fill(body);
  ctx.stroke(outer);
  ctx.beginPath();
  ctx.moveTo(ax, mix(y - 13, ay, smoothStep((turn - 0.6) / 0.4)));
  ctx.lineTo(ax, ay);
  ctx.quadraticCurveTo(cx, cy, bottom, 241);
  ctx.stroke();
}

// yes.gif #4 垂臂、#5 屈肘、#6 碰掌、#10 松掌、#11 收手。每条轮廓由三段三次曲线组成。
// 内侧爪从下巴后方伸出，手臂的下缘在腋下接回身体。碰掌瞬间只露出两臂下缘和掌缝。
type Arm = readonly number[];
const innerLift = [74, 194, 78, 199, 81, 203, 81, 209, 81, 215, 77, 218, 72, 218, 66, 218, 64, 214, 64, 208];
const innerDown = [94, 200, 99, 205, 104, 211, 104, 215, 105, 220, 105, 223, 103, 226, 102, 228, 100, 229, 98, 229];
const innerUp = [96, 192, 100, 197, 103, 199, 104, 202, 111, 199, 115, 203, 115, 210, 115, 218, 110, 222, 102, 221];
const innerHit = [100, 174, 110, 174, 120, 176, 120, 183, 120, 192, 120, 198, 120, 201, 117, 204, 113, 207, 107, 210];
const yierRelease = [100, 184, 105, 188, 108, 190, 111, 192, 117, 190, 120, 195, 120, 201, 120, 208, 114, 210, 103, 208];
const bubuRelease = [97, 185, 101, 189, 105, 191, 108, 193, 115, 191, 120, 195, 120, 201, 120, 209, 114, 214, 105, 213];
const innerBack = [96, 193, 99, 197, 102, 201, 105, 203, 110, 205, 113, 207, 113, 213, 113, 220, 109, 222, 101, 221];

function innerPoint(i: number, pose: HighFivePose, bubu: boolean) {
  const { raise, contact, bounce, release } = pose;
  const up = mix(innerUp[i], innerBack[i], release);
  // 掌缝向一二侧微弯。松开时布布手肘先往下收。
  const curve = (i === 8 || i === 10) ? (bubu ? 2.6 : -2.6) : 0;
  const clap = mix(innerHit[i], bubu ? bubuRelease[i] : yierRelease[i], release) + curve;
  return mix(mix(innerDown[i], up, raise), clap, contact) - (i % 2 ? 2 * bounce : 0);
}

// 离开键帽时掌心向胸前收，越过键盘后沿再放到桌下。
const outerRest = [29, 197, 23, 203, 22, 212, 21, 226, 21, 232, 25, 236, 31, 236, 36, 236, 38, 231, 38, 226];
const outerFold = [34, 196, 24, 202, 21, 207, 24, 211, 26, 214, 29, 214, 33, 214, 39, 214, 42, 210, 43, 205];
const yierDown = [33, 199, 26, 205, 19, 214, 19, 223, 19, 229, 21, 232, 27, 232, 32, 232, 36, 228, 37, 223];
const yierUp = [34, 198, 27, 204, 23, 210, 23, 218, 23, 225, 26, 228, 32, 228, 41, 229, 43, 219, 38, 213];
const yierCurl = [36, 197, 28, 201, 23, 208, 23, 214, 23, 221, 27, 224, 33, 224, 44, 224, 46, 211, 37, 207];
const bubuDown = [34, 196, 22, 205, 17, 214, 17, 222, 17, 228, 20, 231, 26, 231, 33, 231, 36, 224, 36, 217];
const bubuUp = [35, 195, 24, 202, 17, 208, 17, 217, 17, 223, 20, 226, 26, 226, 31, 226, 35, 222, 37, 217];
const bubuWave = [44, 196, 28, 199, 17, 202, 15, 210, 14, 216, 18, 219, 24, 219, 29, 219, 32, 218, 35, 217];

function typingArm(motion: PawMotion | null, mirrored: boolean): Arm {
  return typingArmPoints(motion, mirrored).flatMap(({ x, y }) => [
    middle + (hostToScene.a * x + hostToScene.e - pairCenter.x) / scale,
    (hostToScene.d * y + hostToScene.f - originY) / scale,
  ]);
}

const rightInnerTyping = [56, 194, 65, 195, 75, 196, 79, 204, 81, 212, 76, 217, 68, 216, 63, 215, 60, 211, 57, 209];

// 将 work 末帧的第二段曲线在掌缘拆开，让掌尖和腕部与垂臂的三段曲线一一对应。
const lowTyping = [
  10.4, 205, 20.3, 202, 27.6, 208, 27.6, 214,
  27.6, 219.42, 20.87, 221.43, 14.53, 218.84, 13.5, 218.42, 12.48, 217.87, 11.5, 217.2,
];
const highTyping = [
  -0.4, 208, 0.5, 199.4, 4.2, 191, 12.3, 191,
  18.78, 191, 20.65, 196.7, 19.54, 202.88, 19.11, 205.28, 18.23, 207.76, 17, 210,
];

// 预先把两种姿势都放到以肩膀为原点、手臂朝下的坐标系。垂臂的描边方向与敲键相反。
function shoulderSwing(typing: Arm, down: Arm, offsetX: number, pivotY: number, degrees: number) {
  const angle = degrees * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const from: number[] = [], to: number[] = [];
  for (let i = 0; i < typing.length; i += 2) {
    const x = typing[i] - bodyX(0) - offsetX;
    const y = typing[i + 1] - pivotY;
    from.push(x * c - y * s, x * s + y * c);
    const j = down.length - 2 - i;
    to.push(down[j] - bodyX(1) - offsetX, down[j + 1] - pivotY);
  }
  return { offsetX, pivotY, angle, from, to };
}

const swings = {
  布布: shoulderSwing(lowTyping, bubuDown, -28, bubuDown[1], 100),
  一二: shoulderSwing(highTyping, yierDown, -33, shoulderY, 120),
};

function drawSwingArm(ctx: CanvasRenderingContext2D, who: Character, pose: HighFivePose): void {
  const { turn } = pose;
  const { offsetX, pivotY, angle, from, to } = swings[who];
  const arm = from.map((v, i) => mix(v, to[i], turn));
  ctx.save();
  ctx.translate(bodyX(turn) + offsetX, pivotY);
  ctx.rotate((turn - 1) * angle);
  drawArm(ctx, who, pose, arm, 'laptop');
  ctx.restore();
}

function liftOff(v: number, down: Arm, i: number, pose: HighFivePose) {
  const lift = i % 2 && i >= 5 && i <= 15 ? 8 * bell(pose.frame, 0, 1.5, 3.4) : 0;
  return mix(v, down[i], pose.turn) - lift;
}

function drawArm(
  ctx: CanvasRenderingContext2D, who: Character, pose: HighFivePose, p: Arm, kind: 'inner' | 'outer' | 'laptop',
): void {
  const { turn, raise, contact } = pose;
  const path = new Path2D();
  path.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 6) {
    path.bezierCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]);
  }
  ctx.fillStyle = colors[who].fur;
  ctx.lineWidth = 2.65;
  const fill = new Path2D(path);
  if (kind === 'inner') {
    const crease = smoothStep((turn - 0.5) / 0.5) * (1 - contact * (1 - pose.release * 0.4)) * mix(18, 10, raise);
    fill.lineTo(p[18] - 0.11 * crease, p[19] - crease);
    fill.lineTo(p[0] - 6 * turn, p[1]);
    if (crease > 0) {
      path.moveTo(p[18], p[19]);
      path.lineTo(p[18] - 0.11 * crease, p[19] - crease);
    }
  } else if (kind === 'laptop') {
    // 一二起手时遮住脸颊，手臂转下时沿肩侧收拢填充边。
    if (who === '一二') fill.lineTo(p[0] - 8 * (1 - turn), p[1] + (12 * turn - 2) * (1 - turn));
  } else if (pose.behindDesk) {
    fill.lineTo(p[0] + 12, p[1]);
  } else if (who === '布布') {
    fill.lineTo(p[18] + 6 * turn, p[19] - 9 * turn);
    fill.lineTo(p[0] + 6 * turn, p[1] + turn);
  }
  ctx.fill(fill);
  ctx.stroke(path);
}

function drawUpperBody(
  ctx: CanvasRenderingContext2D, who: Character, right: boolean, pose: HighFivePose, lastPaw: PawMotion | null,
  worn: WornHeadphones = null,
): void {
  const { turn, raise, contact, bounce } = pose;
  const bubu = who === '布布';
  if (!bubu) {
    ctx.save();
    const bowX = pose.returning ? bodyX(0) + (right ? 5 : -5) : right ? 39 : 22;
    const bowY = pose.returning ? 209 : 200;
    ctx.translate(mix(bowX, 72, turn), mix(bowY, 207, turn) - 4 * raise - 4 * contact - 2 * bounce);
    ctx.fillStyle = ink;
    if (pose.returning) ctx.scale(mix(0.9, 1, turn), mix(0.83, 1, turn));
    ctx.fill(bow);
    ctx.restore();
  }
  const down = bubu ? bubuDown : yierDown;
  const up = bubu ? bubuUp : yierUp;
  const hit = bubu ? bubuWave : yierCurl;
  if (pose.returning) {
    // 回位时两边都收手到桌后，下一拍直接接普通坐姿。
    const arm = down.map((v, i) => {
      const point = mix(mix(outerRest[i], v, turn), outerFold[i], pose.fold);
      return i % 2 ? point : point + bodyX(turn) - seatX;
    });
    drawArm(ctx, who, pose, arm, 'outer');
    drawFace(ctx, who, right, pose, worn);
    return;
  }
  if (right && turn < 1) {
    // 一二的手落到下巴以下后再切换遮挡顺序。
    const inFront = pose.turn < 0.55;
    if (inFront) drawFace(ctx, who, right, pose, worn);
    drawSwingArm(ctx, who, pose);
    if (!inFront) drawFace(ctx, who, right, pose, worn);
    return;
  }
  const outer = turn < 1
    ? typingArm(lastPaw, false).map((v, i) => liftOff(v, down, i, pose))
    : down.map((v, i) =>
      mix(mix(v, up[i], raise), hit[i], contact * (1 - pose.release)) - (i % 2 ? 2 * bounce : 0));
  drawArm(ctx, who, pose, outer, 'outer');
  drawFace(ctx, who, right, pose, worn);
}

const yes = new Path2D(
  'M-49 -14 Q-44 -1 -36 -1 Q-30 -1 -27 -15 M-36 -1 L-35 14 ' +
  'M-20 4 Q4 4 -3 -4 C-9 -11 -22 -5 -21 5 Q-20 20 -2 12 ' +
  'M23 -6 C10 -13 0 2 14 3 C31 3 23 18 7 12 M41 -16 L40 2 M40 12 L40 13',
);

const spark = new Path2D('M-12 3 L-7 4 L-6 8 L-1 7 L2 10 L5 6 L10 6 L12 2');

function drawCelebration(ctx: CanvasRenderingContext2D, pose: HighFivePose): void {
  if (!pose.lettering) return;
  ctx.save();
  ctx.translate(pairCenter.x + clapOffset * pose.slide, originY);
  ctx.scale(scale, scale);
  if (pose.flash > 0) {
    ctx.save();
    ctx.globalAlpha *= pose.flash;
    ctx.translate(0, 211 - pose.bounce * 2);
    ctx.scale(0.82, 0.82);
    ctx.fillStyle = '#ffdf68';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.fill(spark);
    ctx.stroke(spark);
    ctx.translate(0, -66);
    ctx.rotate(Math.PI);
    ctx.fill(spark);
    ctx.stroke(spark);
    ctx.restore();
  }
  ctx.translate(-3, 54 - 4 * pose.bounce - 7 * smoothStep((pose.frame - 9) / 2));
  ctx.scale(pose.lettering, pose.lettering);
  ctx.rotate(-0.08);
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#fffefd';
  ctx.stroke(yes);
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = '#ff797d';
  ctx.stroke(yes);
  ctx.restore();
}

export function drawHighFive(
  ctx: CanvasRenderingContext2D, host: Character, guest: Character, desk: Workstation, elapsedMs: number,
  lastBeat: { leftPaw: PawMotion | null; rightPaw: PawMotion | null },
  worn: WornHeadphones = null,
): void {
  const pose = highFivePoseAt(elapsedMs);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.save();
  const slide = travel * pose.slide;
  const offset = clapOffset * pose.slide;
  // 左边的椅背随转身绕座位向外转。转到正后方时椅背被躯干挡住。
  ctx.translate(hostSeatX + slide + offset, 0);
  ctx.scale(mix(1, -1.15, smoothStep(pose.turn / 0.8)), 1);
  ctx.translate(-hostSeatX, 0);
  ctx.transform(hostCamera.a, 0, 0, hostCamera.d, hostCamera.e, hostCamera.f);
  drawSceneChair(ctx, host);
  ctx.restore();
  ctx.save();
  ctx.translate(-slide + offset, 0);
  ctx.transform(workToScene.a, 0, 0, workToScene.d, workToScene.e, workToScene.f);
  drawWorkChair(ctx, guest, { rest: pose.returning ? 1 - pose.turn : 0 });
  ctx.restore();
  // 转身插值已包含座位间距的变化，将这段平移替换成椅子的实际滑行距离。
  const layer = (draw: (c: CanvasRenderingContext2D, who: Character, right: boolean) => void) => {
    for (const right of [false, true]) {
      ctx.save();
      ctx.translate(pairCenter.x + offset, originY);
      ctx.scale(right ? -scale : scale, scale);
      ctx.translate(-middle + (slide - travel * pose.turn) / scale, 0);
      draw(ctx, right ? guest : host, right);
      ctx.restore();
    }
  };
  // 左侧内爪先从键帽上抬起，再退到桌后。此后两只内爪和身体共用桌沿裁剪，键盘在前景。
  const onKeys = !pose.returning && pose.turn < 0.5;
  const innerArm = (c: CanvasRenderingContext2D, who: Character, right: boolean) => {
    const from = right ? rightInnerTyping : typingArm(lastBeat.rightPaw, true);
    const inner = from.map((v, i) => {
      if (pose.turn === 1) return innerPoint(i, pose, who === '布布');
      if (pose.returning) return innerDown[i] - (i % 2 ? 0 : travel / scale + 6) * (1 - pose.turn);
      if (right) return liftOff(v, innerDown, i, pose);
      return onKeys ? mix(v, innerLift[i], pose.turn * 2) : mix(innerLift[i], innerDown[i], pose.turn * 2 - 1);
    });
    drawArm(c, who, pose, inner, 'inner');
  };
  layer((c, who, right) => {
    clipAtDesk(c, right);
    drawBody(c, who, pose);
    if (right || !onKeys) innerArm(c, who, right);
    if (pose.behindDesk) drawUpperBody(c, who, right, pose, null, worn);
  });
  ctx.save();
  ctx.transform(hostCamera.a, 0, 0, hostCamera.d, hostCamera.e, hostCamera.f);
  drawWorkstation(ctx, desk, host);
  ctx.restore();
  drawRestingLaptop(ctx, guest, 'deck');
  layer((c, who, right) => {
    if (!right && onKeys) innerArm(c, who, right);
    if (!pose.behindDesk) drawUpperBody(c, who, right, pose, lastBeat.leftPaw, worn);
  });
  drawRestingLaptop(ctx, guest, 'screen');
  drawCelebration(ctx, pose);
  ctx.restore();
}
