import {
  bearToScene,
  colors,
  drawRestingYierBody,
  drawSceneChair,
  drawWorkstation,
  ink,
  sideHeadSegments,
  smile,
  type Workstation,
} from './bearScene';
import { EARPODS_MODEL_ID, type WornHeadphones } from './accessories';
import { drawWornEarPods } from './earPods';
import { drawHeadphoneBand, drawHeadphoneCups } from './overEarHeadphones';
import { clipAboveKeyboard, mix, oval, poseSequence, smoothStep } from './drawUtils';
import { kissFrames, kissPaths } from './cheekKissFrames';
import { cheekKissPoseAt, type CheekKissPose } from './cheekKissMotion';

const fills = [
  ink,
  colors.布布.fur,
  colors.布布.blush,
  colors.一二.fur,
  colors.一二.blush,
  '#ff8686',
  '#ff8686',
];
// 双人原画的脸比桌前坐姿小。以一二的下巴为锚，统一两只熊的比例。
const pairScale = 2.32;
const pairLeft = -9;
const pairTop = 328 - 200 * pairScale;
const deskScale = bearToScene.a / pairScale;
const deskX = (bearToScene.e - pairLeft) / pairScale;
const deskY = (bearToScene.f - pairTop) / pairScale;

// 仅保留布布和两只熊的耳朵。右下方原画中的身体由固定坐姿替代。
const guestMask = new Path2D('M0 0H240V160H119V177H107V240H0Z');
const contactFrames = poseSequence(kissFrames.map(ids => () => {
  // 第一条闭合曲线是沿着被亲拉长的脸颊，子路径是五官。
  const face = kissPaths[ids[3]];
  return {
    layers: ids.map(id => id ? new Path2D(kissPaths[id]) : null),
    faceOutline: new Path2D(face.slice(0, face.indexOf('M', 1))),
  };
}));
type ContactFrame = ReturnType<typeof contactFrames.get>;

function drawContactGuest(ctx: CanvasRenderingContext2D, { layers }: ContactFrame): void {
  ctx.save();
  ctx.clip(guestMask);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = fills[i];
    ctx.fill(layers[i]!, 'evenodd');
  }
  ctx.restore();
  // 布布的肩膀延伸到一二身后，盖住原画里随动作起伏的手臂边缘。
  ctx.fillStyle = colors.布布.fur;
  ctx.fillRect(105, 175, 26, 41);
}

function drawContactHead(ctx: CanvasRenderingContext2D, { layers, faceOutline }: ContactFrame): void {
  ctx.lineWidth = 6.4;
  ctx.fillStyle = ink;
  ctx.fill(faceOutline);
  ctx.stroke(faceOutline);
  for (let i = 3; i < layers.length; i++) {
    const path = layers[i];
    if (!path) continue;
    ctx.fillStyle = fills[i];
    ctx.fill(path, 'evenodd');
  }
}

// 以原画左耳为基准，右耳镜像。耳心靠脸的一边沿耳根斜切。
const earCenter = new Path2D('M-2.5 -7 C-8 -5 -10 1 -6 5 Q-2 10 1 8 Q6 5 9 0 C8 -5 3 -10 -2.5 -7Z');

// 从下巴到耳根，横坐标是距头部中线的距离。进场右颊和退场左颊共用同一条曲线。
const roundCheek = [27, 190, 52, 189, 66, 173, 66, 146, 66, 131, 62, 119, 55, 107];
const frontCheek = [30, 190, 54, 189, 68, 178, 66, 153, 67, 136, 64, 119, 55, 107];
const kissLeft = [27, 190, 52, 189, 65, 173, 65, 146, 65, 131, 62, 119, 54, 107];
const kissRight = [43, 187, 56, 183, 65, 170, 65, 146, 65, 131, 62, 119, 54, 107];

function runnerHead(close: number, width: number, turn: number): Path2D {
  // 转头时两颊逐步互换弧度，正面朝向时左右对称。
  // 收窄退场脸宽时，整段平移，保留入场的下颊弧度。
  const inset = 66 * (1 - width);
  const cheek = (side: number, front: number, contact: number[]) =>
    roundCheek.map((v, i) => {
      const value = mix(mix(v, frontCheek[i], front), contact[i], close);
      return i % 2 ? value : 74 + side * (value - inset);
    });
  const left = cheek(-1, turn, kissLeft);
  const right = cheek(1, 1 - turn, kissRight);
  const crown = mix(85, 84, close);
  const path = new Path2D();
  path.moveTo(left[0], left[1]);
  path.bezierCurveTo(left[2], left[3], left[4], left[5], left[6], left[7]);
  path.bezierCurveTo(left[8], left[9], left[10], left[11], left[12], left[13]);
  path.bezierCurveTo(74 - 44 + inset, 92, 74 - 25 * width, crown, 74, crown);
  path.bezierCurveTo(74 + 25 * width, crown, 74 + 44 - inset, 92, right[12], right[13]);
  path.bezierCurveTo(right[10], right[11], right[8], right[9], right[6], right[7]);
  path.bezierCurveTo(right[4], right[5], right[2], right[3], right[0], right[1]);
  return path;
}

function drawRunner(ctx: CanvasRenderingContext2D, pose: CheekKissPose): void {
  const { step, stride, distance, turn } = pose;
  const facing = 1 - 2 * turn;
  // 转身离开时收窄脸颊，耳根和腮红跟随轮廓，五官和耳朵本身保持原形。
  const width = 1 - 0.12 * turn;
  const close = (1 - smoothStep(distance / 0.14)) * (1 - smoothStep(turn / 0.5));
  const bob = Math.sin(step) ** 2 * stride;
  const swing = Math.sin(step) * stride;
  ctx.save();
  ctx.translate(-155 * distance - 2 * turn, -6 * bob + 2 * Math.sin(turn * Math.PI));
  ctx.lineWidth = 3.4;
  ctx.fillStyle = colors.布布.fur;
  // 肩膀、爪尖和躯干共用外轮廓。爪尖沿身体两侧摆动，接触时收回原画落点。
  const left = swing * 6 + stride * 4;
  const right = -left;
  ctx.beginPath();
  ctx.moveTo(46, 181);
  ctx.bezierCurveTo(34, 189, 21 + left, 198, 20 + left, 208 + swing * 3);
  ctx.bezierCurveTo(19 + left, 220 + swing * 3, 29 + left, 220 + swing * 3, 37 + left * 0.35, 212);
  ctx.quadraticCurveTo(33, 223, 33, 245);
  ctx.lineTo(119, 245);
  ctx.quadraticCurveTo(118, 226, 117 + right * 0.35, 210);
  ctx.bezierCurveTo(126 + right, 216 - swing * 3, 135 + right, 215 - swing * 3, 134 + right, 205 - swing * 3);
  ctx.quadraticCurveTo(132 + right, 194, 110, 180);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(37 + left * 0.35, 212);
  ctx.lineTo(39 + left * 0.35, 210);
  ctx.stroke();
  ctx.save();
  ctx.translate(74, 145);
  ctx.rotate(0.034 * swing);
  ctx.translate(-74, -145);
  // 耳根随转头沿头顶移动，脸颊的填色和描边都要给近侧耳心留出圆弧。
  const faceMask = new Path2D();
  faceMask.rect(-20, 0, 200, 240);
  for (const side of [-1, 1]) {
    const depth = (1 - side * facing) / 2;
    const x = 74 + side * (39 + 10 * depth) * width;
    const y = 92.5 + 8 * depth - 4 * Math.sin(Math.PI * depth) + (1 - close);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(-side, 1);
    ctx.fillStyle = ink;
    oval(ctx, 0, 0, 14, 14);
    ctx.fillStyle = colors.布布.fur;
    oval(ctx, 0, 0, 10.5, 10.5);
    ctx.fillStyle = ink;
    ctx.fill(earCenter);
    ctx.restore();
    // 让近耳的斜边完整露出。转到远侧时，遮罩向耳尖收拢。
    const radius = 10.4 * smoothStep(depth);
    if (radius > 0) {
      const inset = (10.4 - radius) * 0.7;
      const cx = x + side * inset;
      faceMask.moveTo(cx + radius, y - inset);
      faceMask.arc(cx, y - inset, radius, 0, 2 * Math.PI);
    }
  }
  ctx.clip(faceMask, 'evenodd');
  const bubuHead = runnerHead(close, width, turn);
  ctx.fillStyle = colors.布布.fur;
  ctx.fill(bubuHead);
  ctx.save();
  ctx.clip(bubuHead);
  ctx.fillStyle = colors.布布.blush;
  for (const side of [-1, 1]) oval(ctx, 74 + (15 * facing + side * 43) * width, 172 - 2 * side * facing, 12.7, 12.7);
  ctx.restore();
  ctx.stroke(bubuHead);
  ctx.translate(74 + 15 * facing * width - 0.5 * close, 154.5 - close);
  ctx.rotate(-0.08 * facing);
  ctx.fillStyle = ink;
  for (const side of [-1, 1])
    oval(ctx, side * (23.5 - 2 * close) - 2 * close, 0, 6.2, 6.4 - 4.7 * Math.sin(turn * Math.PI) ** 6);
  // 保留上扬的嘴角，贴脸前逐渐收小。
  const half = mix(7, 3.5, close);
  const dip = mix(4, 1.6, close);
  ctx.translate(0, mix(2.5, 0.5, close));
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.bezierCurveTo(-half * 0.87, dip, -half * 0.25, dip, 0, 0);
  ctx.bezierCurveTo(half * 0.25, dip, half * 0.87, dip, half, 0);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

// 过渡两端与默认坐姿、亲脸首尾帧使用对应的耳心和脸颊控制点。
const headAtDesk = sideHeadSegments.flat().map((v, i) => v * deskScale + (i % 2 ? deskY : deskX));
const headAtKiss = [
  118, 191, 108, 187, 107, 178, 111, 166, 110, 149, 112, 135, 121, 121, 131, 106, 148, 100, 168, 100, 193,
  100, 209, 106, 220, 122, 229, 135, 232, 152, 228, 173, 225, 188, 218, 195, 206, 197, 193, 200, 175, 200,
  160, 199, 141, 198, 127, 195, 118, 191,
];

function drawYierHead(ctx: CanvasRenderingContext2D, amount: number): void {
  const at = (a: number, b: number) => mix(a, b, amount);
  ctx.lineWidth = at(3.6 * deskScale, 3.3);
  ctx.fillStyle = ink;
  oval(
    ctx,
    at(deskX + 67 * deskScale, 132),
    at(deskY + 41 * deskScale, 105),
    at(15.2 * deskScale, 12),
    at(15.8 * deskScale, 12),
    at(-0.32, 0),
  );
  const coords = headAtDesk.map((v, i) => at(v, headAtKiss[i]));
  const head = new Path2D();
  head.moveTo(coords[0], coords[1]);
  for (let i = 2; i < coords.length; i += 6) {
    head.bezierCurveTo(coords[i], coords[i + 1], coords[i + 2], coords[i + 3], coords[i + 4], coords[i + 5]);
  }
  ctx.fillStyle = colors.一二.fur;
  ctx.fill(head);
  ctx.save();
  ctx.clip(head);
  ctx.fillStyle = colors.一二.blush;
  oval(
    ctx,
    at(deskX + 56.5 * deskScale, 114),
    at(deskY + 128 * deskScale, 174.5),
    at(14.2 * deskScale, 11.5),
    at(14.8 * deskScale, 11.6),
    at(-0.19, 0),
  );
  oval(
    ctx,
    at(deskX + 155.5 * deskScale, 198),
    at(deskY + 130.5 * deskScale, 183),
    at(14.7 * deskScale, 11.8),
    at(14.6 * deskScale, 11.7),
  );
  ctx.restore();
  ctx.stroke(head);
  ctx.fillStyle = ink;
  oval(
    ctx,
    at(deskX + 173 * deskScale, 222),
    at(deskY + 40 * deskScale, 115),
    at(16.6 * deskScale, 12.4),
    at(16.1 * deskScale, 12.3),
    at(0.35, 0),
  );
  ctx.save();
  ctx.translate(at(deskX + 111 * deskScale, 156), at(deskY + 109 * deskScale, 164));
  ctx.rotate(0.08 * amount);
  ctx.scale(at(deskScale, 0.9), at(deskScale, 0.87));
  ctx.translate(-111, -109);
  oval(ctx, 84.5, 108.5, 6.9, 7.2);
  oval(ctx, 137.5, 109.5, 7.1, 7.2);
  ctx.lineWidth = 2.9;
  ctx.stroke(smile);
  ctx.restore();
}

// 双人原画里一二的耳心随脸颊拉伸而倾斜，重复帧共用定位点。
function kissEarCenters(frame: number | null) {
  switch (frame) {
    case 3: return [132, 105, 222, 116];
    case 4: return [131, 104, 221, 118];
    case 5: case 6: case 7: case 8: case 9: case 10: return [130, 102, 220, 119];
    case 11: return [131, 108, 222, 114];
    case 12: return [134, 104, 221, 116];
    case 13: return [131, 107, 222, 114];
    default: return [132, 105, 222, 115];
  }
}

const restingEars = { leftEar: { x: 67, y: 41 }, rightEar: { x: 173, y: 40 } };

function kissHeadTransform(pose: CheekKissPose): DOMMatrix {
  const [lx, ly, rx, ry] = kissEarCenters(pose.frame);
  const { leftEar, rightEar } = restingEars;
  const { settle } = pose;
  const x = mix(bearToScene.e + leftEar.x * bearToScene.a, pairLeft + lx * pairScale, settle);
  const y = mix(bearToScene.f + leftEar.y * bearToScene.d, pairTop + ly * pairScale, settle);
  // 两耳连线决定旋转和统一缩放，左耳定位，保留耳罩的长宽比。
  const u = rightEar.x - leftEar.x;
  const v = rightEar.y - leftEar.y;
  const dx = mix(u * bearToScene.a, (rx - lx) * pairScale, settle);
  const dy = mix(v * bearToScene.d, (ry - ly) * pairScale, settle);
  const a = (u * dx + v * dy) / (u * u + v * v);
  const b = (u * dy - v * dx) / (u * u + v * v);
  return new DOMMatrix([a, b, -b, a, x, y]).translate(-leftEar.x, -leftEar.y);
}

export function drawCheekKissFrame(
  ctx: CanvasRenderingContext2D,
  workstation: Workstation,
  elapsedMs: number,
  headphones: WornHeadphones,
): void {
  const pose = cheekKissPoseAt(elapsedMs);
  const contact = pose.frame === null ? null : contactFrames.get(pose.frame);
  ctx.save();
  clipAboveKeyboard(ctx, -0.5);
  ctx.save();
  ctx.translate(pose.seatX, 0);
  drawSceneChair(ctx, '一二');
  ctx.restore();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  const head = headphones && kissHeadTransform(pose);
  const overEar = headphones === EARPODS_MODEL_ID ? null : headphones;
  // 布布接近前先把远侧耳罩移到脸后，避免半透明的耳罩叠在布布脸上。
  const farCupBehind = smoothStep((0.68 - pose.distance) / 0.18);
  if (head && overEar) {
    const scene = ctx.getTransform();
    ctx.save();
    ctx.transform(head.a, head.b, head.c, head.d, head.e, head.f);
    drawHeadphoneBand(ctx, overEar, 0, 0, scene, farCupBehind);
    ctx.restore();
  }
  ctx.save();
  ctx.transform(pairScale, 0, 0, pairScale, pairLeft, pairTop);
  if (contact) drawContactGuest(ctx, contact);
  else if (pose.distance < 1) drawRunner(ctx, pose);
  ctx.restore();

  ctx.save();
  ctx.translate(pose.seatX, 0);
  drawRestingYierBody(ctx);
  ctx.restore();
  ctx.save();
  ctx.transform(pairScale, 0, 0, pairScale, pairLeft, pairTop);
  if (contact) drawContactHead(ctx, contact);
  else drawYierHead(ctx, pose.settle);
  ctx.restore();
  if (head && overEar) {
    ctx.transform(head.a, head.b, head.c, head.d, head.e, head.f);
    drawHeadphoneCups(ctx, overEar, 0, true, 0, farCupBehind);
  } else if (head) {
    const body = new DOMMatrix().translate(pose.seatX, 0).multiply(bearToScene);
    drawWornEarPods(ctx, body, body.inverse().multiply(head), restingEars);
  }
  ctx.restore();
  drawWorkstation(ctx, workstation, '一二');
}
