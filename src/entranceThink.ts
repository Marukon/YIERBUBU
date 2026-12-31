import { colors, ink, type Character } from './bearScene';
import { mix, smoothStep } from './drawUtils';
import { reviewPoseAt } from './entranceMotion';
import {
  drawExactKeyboardDeck, drawLaptopFront, drawTongueMouth, drawWorkChair, drawWorkHead, drawWorkSmile,
  WORK_EXACT_FRAMES, workStroke, workToScene, type WorkFrameExactSpec,
} from './entranceWork';

type Ctx = CanvasRenderingContext2D;
type Pose = ReturnType<typeof reviewPoseAt>;

// think.gif 按两颊宽度和下巴位置对齐原工位，保持笔记本、椅背和肩线不动。
const thinkingHead = [
  [76, 158], [61, 152, 57, 144, 59, 127], [58, 104, 57, 81, 76, 62],
  [90, 47, 110, 40, 134, 40], [157, 40, 179, 48, 193, 63],
  [206, 77, 212, 95, 211, 117], [210, 139, 200, 151, 185, 157],
  [171, 163, 155, 165, 134, 165], [110, 165, 90, 164, 76, 158],
];

function headAt(from: WorkFrameExactSpec, p: number): WorkFrameExactSpec {
  const blend = <T extends readonly number[]>(a: T, b: T) =>
    a.map((v, i) => mix(v, b[i], p)) as { [I in keyof T]: number };
  const ear = from.bubuRightEar;
  return {
    ...from,
    headShape: from.headShape.map((s, i) => blend(s, thinkingHead[i])),
    yierLeftEar: blend(from.yierLeftEar, [76, 55, 16, 15, -0.4]),
    yierRightEar: blend(from.yierRightEar, [193, 55, 16, 15, 0.4]),
    bubuLeftEar: {
      outer: blend(from.bubuLeftEar.outer, [75, 55, 16, 15.5, -0.4]),
      inner: blend(from.bubuLeftEar.inner, [75, 55, 9, 9, -0.4]),
    },
    bubuRightEar: {
      rim: blend(ear.rim, [178, 56, 182, 43, 194, 40, 202, 47, 214, 57, 206, 68, 200, 69]),
      cup: blend(ear.cup, [183, 57, 186, 49, 194, 48, 198, 52, 204, 57, 202, 63, 197, 65]),
      root: blend(ear.root, [190, 62]),
    },
    bubuChinMaskBox: blend(from.bubuChinMaskBox, [98, 150, 76, 24]),
    yierChinMaskBox: undefined,
    yierCollarPath: from.yierCollarPath,
    bubuLeftBlush: blend(from.bubuLeftBlush, [74, 147, 14, 14, 0]),
    yierLeftBlush: blend(from.yierLeftBlush, [74, 147, 14, 14, 0]),
    bubuRightBlush: blend(from.bubuRightBlush, [171, 147, 14, 14, 0]),
    yierRightBlush: blend(from.yierRightBlush, [171, 147, 14, 14, 0]),
    leftEye: blend(from.leftEye, [95, 130, 6.7, 6.7]),
    rightEye: blend(from.rightEye, [149, 130, 6.7, 6.7]),
    leftBrow: [blend(from.leftBrow[0], [95, 115]), blend(from.leftBrow[1], [100, 117])],
    rightBrow: [blend(from.rightBrow[0], [144, 117]), blend(from.rightBrow[1], [149, 115])],
    mouth: blend(from.mouth, [122, 134]),
  };
}

// 远爪（左侧托腮手）绕桌后肩轴柔和抬起或落下。
function armSwing(x: number, y: number, degrees: number, from: number[], to: number[]) {
  const angle = degrees * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const local: number[] = [];
  for (let i = 0; i < to.length; i += 2) {
    const j = Math.min(i, from.length - 2);
    const dx = from[j] - x, dy = from[j + 1] - y;
    local.push(x + c * dx - s * dy, y + s * dx + c * dy);
  }
  return (ctx: Ctx, amount: number) => {
    const rotation = (amount - 1) * angle;
    const cos = Math.cos(rotation), sin = Math.sin(rotation);
    const p: number[] = [];
    for (let i = 0; i < to.length; i += 2) {
      const u = mix(local[i], to[i], amount) - x;
      const v = mix(local[i + 1], to[i + 1], amount) - y;
      p.push(x + u * cos - v * sin, y + u * sin + v * cos);
    }
    const path = new Path2D();
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 6) {
      path.bezierCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]);
    }
    ctx.fill(path);
    ctx.stroke(path);
  };
}

// 远爪从屏幕后探出，食指托住下巴，拇指搭在脸颊下方。
const chinPaw = [
  87, 185, 88, 174, 97, 168, 103, 157,
  105, 152, 106, 151, 109, 151, 112, 151, 113, 154, 114, 156,
  120, 156, 127, 156, 127, 161, 127, 163, 126, 165, 123, 165,
  123, 171, 121, 175, 116, 175, 114, 175, 114, 183, 114, 188,
];

// 与 WORK_EXACT_FRAMES[0].farPawStroke (M 66.5 164 C 67.8 148.5 85.2 149.8 95.5 172.5) 对齐的起点。
const chinFromWork0 = armSwing(95, 192, 34, [
  66.5, 175, 66.5, 171, 66.5, 167, 66.5, 164,
  67.0, 158.5, 69.5, 153.5, 74.2, 152.5, 78.8, 151.6, 83.2, 153.8, 86.4, 157.8,
  89.4, 161.5, 92.6, 166.5, 95.5, 172.5, 96.8, 174.8, 98.0, 176.6, 99.0, 178.0,
  98.2, 180.0, 96.5, 182.0, 94.0, 183.0, 90.0, 183.5, 84.0, 184.0, 76.0, 184.0,
], chinPaw);

// 近爪（右侧手臂）在 work#0 水平敲键姿势与思考收臂姿势之间做自然平移收拢：
// work#0 的上臂曲线 (176.5,163 → 132.2,187) 在 t=0.5 处拆分为两段，与思考时的水平前臂一对一对应，
// 避免旋转导致的折皱、悬空弯钩或收手时的腹部斜线。
const work0NearArm = [
  176.5, 163.0,
  167.0, 166.4, 157.0, 169.4, 147.34, 172.86,
  137.7, 176.3, 132.35, 180.75, 132.2, 187.0,
  132.0, 197.2, 145.5, 198.2, 158.0, 194.2,
  163.5, 193.0, 174.5, 196.0, 188.5, 197.2,
];

const tuckedNearArm = [
  134.0, 172.0,
  131.0, 172.0, 128.0, 172.0, 125.0, 172.0,
  120.0, 172.0, 110.0, 180.6, 112.0, 186.6,
  114.4, 193.8, 122.0, 195.4, 131.0, 195.4,
  146.0, 195.8, 166.0, 196.4, 188.5, 197.2,
];

function drawGlidingNearArm(ctx: Ctx, amount: number, backEdge: Path2D): void {
  const lift = -5.5 * Math.sin(Math.PI * amount);
  const p = work0NearArm.map((v, i) => {
    const base = mix(v, tuckedNearArm[i], amount);
    // 让手掌在离开/落回键面时有轻微上抬弧度，清过键盘后沿再收拢到胸前，肩部与后肘保持贴合。
    if (i % 2 === 1 && i >= 3 && i <= 19) {
      const weight = i <= 5 ? 0.35 : i <= 17 ? 1 : 0.78;
      return base + lift * weight;
    }
    return base;
  });

  const strokePath = new Path2D();
  strokePath.moveTo(p[0], p[1]);
  strokePath.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7]);
  strokePath.bezierCurveTo(p[8], p[9], p[10], p[11], p[12], p[13]);
  strokePath.bezierCurveTo(p[14], p[15], p[16], p[17], p[18], p[19]);
  // 贴近键面时保留腕底到后肘的连线，收臂藏入桌沿后自然融入键盘边线。
  if (amount < 0.4) {
    strokePath.bezierCurveTo(p[20], p[21], p[22], p[23], p[24], p[25]);
  }

  const fillPath = new Path2D(strokePath);
  if (amount >= 0.4) {
    fillPath.bezierCurveTo(p[20], p[21], p[22], p[23], p[24], p[25]);
  }
  fillPath.lineTo(193.0, 197.2);
  fillPath.lineTo(185.0, 163.5);
  fillPath.closePath();

  ctx.fill(fillPath);
  ctx.stroke(strokePath);
  if (amount < 0.4) {
    ctx.stroke(backEdge);
  }
}

function drawThought(ctx: Ctx, guest: Character, pose: Pose): void {
  const from = WORK_EXACT_FRAMES[0];
  const spec = headAt(from, pose.amount);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = workStroke;
  ctx.strokeStyle = ink;

  drawWorkChair(ctx, guest);

  ctx.fillStyle = colors[guest].fur;
  const backEdge = new Path2D();
  backEdge.moveTo(182.0, mix(160.8, 151.0, pose.amount));
  backEdge.bezierCurveTo(
    mix(189.2, 190.0, pose.amount), mix(170.5, 166.0, pose.amount),
    mix(194.2, 196.0, pose.amount), mix(182.5, 181.0, pose.amount),
    mix(196.2, 197.0, pose.amount), mix(195.8, 196.0, pose.amount),
  );

  const leftShoulderX = mix(90, 92, pose.amount);
  const leftShoulderY = mix(152, 151, pose.amount);
  const torso = new Path2D();
  torso.moveTo(mix(72, 82, pose.amount), 175);
  torso.quadraticCurveTo(mix(76, 84, pose.amount), 161, leftShoulderX, leftShoulderY);
  torso.lineTo(182.0, mix(160.8, 151.0, pose.amount));
  torso.bezierCurveTo(
    mix(189.2, 190.0, pose.amount), mix(170.5, 166.0, pose.amount),
    mix(194.2, 196.0, pose.amount), mix(182.5, 181.0, pose.amount),
    mix(196.4, 197.0, pose.amount), mix(196.5, 196.0, pose.amount),
  );
  torso.lineTo(82, 196);
  torso.closePath();
  ctx.fill(torso);
  ctx.stroke(backEdge);

  const [x, y] = spec.mouth;
  const open = smoothStep((pose.amount - 0.16) / 0.7);
  const collarScaleX = mix(1, 0.72, pose.amount);
  const collarScaleY = mix(1, 0.22, pose.amount);
  const collar = guest === '一二'
    ? new DOMMatrix().translate(120, 166).scale(collarScaleX, collarScaleY).translate(-120, -166)
    : undefined;

  drawWorkHead(ctx, guest, spec, workStroke, pose.blink, 1, collar, c => {
    if (!open) drawWorkSmile(c, spec.mouth);
    else drawTongueMouth(c, [x, y, 12.5], [x, y + 3.1 * open, 4.8, 3.6 * open], 0);
  }, 1 - pose.amount);

  const nearBehindDeck = pose.brace >= 0.4;
  if (nearBehindDeck) {
    drawGlidingNearArm(ctx, pose.brace, backEdge);
  }
  chinFromWork0(ctx, pose.chin);

  drawExactKeyboardDeck(ctx, guest, from.laptop);
  ctx.beginPath();
  ctx.moveTo(101.5, 186.8);
  ctx.lineTo(176, 196.2);
  ctx.lineTo(188.5, 197.2);
  ctx.stroke();

  if (!nearBehindDeck) {
    drawGlidingNearArm(ctx, pose.brace, backEdge);
  }

  drawLaptopFront(ctx, guest, from.laptop, from.mouseOffset);
}

export function drawEntranceThink(
  ctx: Ctx,
  guest: Character,
  ms: number,
): void {
  ctx.save();
  ctx.transform(workToScene.a, 0, 0, workToScene.d, workToScene.e, workToScene.f);
  drawThought(ctx, guest, reviewPoseAt(ms));
  ctx.restore();
}
