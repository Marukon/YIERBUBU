import { clamp, clipAboveKeyboard, mix, oval, plateau, smoothStep } from './drawUtils';
import { EARPODS_PUT_ON_MS } from './headphoneState';
import { earPodsFallMs } from './headStackMotion';

interface Point { x: number; y: number }
type Side = -1 | 1;
type Key = [number, Point];
export interface EarCenters { leftEar: Point; rightEar: Point }

// 只缩放耳塞和线径，耳心、手臂与胸前分线点仍使用角色坐标。
const earPodsScale = 0.5;
export const earPodsArmWidth = 24.4;
const gripDistance = earPodsArmWidth / 2 + 3.1 * earPodsScale;
const stemTip = { x: 2.4 * earPodsScale, y: 14 * earPodsScale };

interface Bud {
  position: Point;
  angle: number;
  insertion: number;
  side: Side;
  sway: number;
}

const point = (x: number, y: number): Point => ({ x, y });
const offset = (p: Point, x: number, y: number): Point => point(p.x + x, p.y + y);
const blend = (a: Point, b: Point, t: number): Point => point(mix(a.x, b.x, t), mix(a.y, b.y, t));
const ramp = (start: number, end: number, t: number) => smoothStep((t - start) / (end - start));

// 每次换边都以耳心为目标。摘下和中途反向沿同一条轨迹返回。
const leftStart = 0.93;
const rightStart = 2.22;

export function earPodsPose(progress: number) {
  const time = 0.32 + clamp(progress) * EARPODS_PUT_ON_MS / 1000;
  const tilt = (start: number) => plateau(time - start, 0.02, 0.58, 0.75, 1.19);
  const left = tilt(leftStart);
  const right = tilt(rightStart);
  const lean = right - left;
  const pickup = plateau(time, 0.32, 0.82, leftStart, 1.44);
  const press = (start: number) => Math.sin(Math.PI * ramp(start + 0.56, start + 0.86, time));
  return {
    time, lean, angle: lean * 0.067, gaze: pickup * 2.2,
    drop: 1.8 * pickup + 2.2 * (left + right) + 0.68 * (press(leftStart) + press(rightStart)),
  };
}

type Pose = ReturnType<typeof earPodsPose>;

// 非均匀时间的三次 Hermite 插值，在相邻关键姿势间保持速度连续。
function follow(keys: Key[], time: number): Point {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] < time) i++;
  const [l, a] = keys[i], [r, b] = keys[i + 1];
  const [p, u] = keys[Math.max(0, i - 1)], [q, v] = keys[Math.min(i + 2, keys.length - 1)];
  const t = clamp((time - l) / (r - l));
  const s = 1 - t;
  const sample = (k: keyof Point) => mix(a[k], b[k], smoothStep(t))
    + (r - l) * t * s * (s * (b[k] - u[k]) / (r - p) - t * (v[k] - a[k]) / (q - l));
  return point(sample('x'), sample('y'));
}

function handAndBud(side: Side, target: Point, pose: Pose): { hand: Point; bud: Bud } {
  const left = side === -1;
  const t = pose.time - (left ? leftStart : rightStart);
  const rest = point(left ? 82 : 156, 189);
  const grip = point(left ? 91 : 145, 141);
  const position = t < 0 ? blend(rest, grip, ramp(0.32, 0.78, pose.time)) : t >= 0.62 ? target : follow([
    [0, grip], [0.095, point(left ? 83 : 153, 134)], [0.28, point(left ? 53 : 183, 99)],
    [0.44, offset(target, side * 15, 10)], [0.545, offset(target, side * 4, 1.7)],
    [0.62, target], [0.7, target],
  ], t);
  const insertion = ramp(0.4, 0.62, t);
  const press = 1.25 * Math.sin(Math.PI * ramp(0.54, 0.78, t));
  const contact = offset(position,
    side * mix(1.8 * earPodsScale, 7.25, insertion),
    mix(gripDistance, 10.25, insertion) - press);
  const hand = t < 0.76 ? contact : t >= 1.42 ? rest : follow([
    [0.68, contact], [0.76, contact], [0.92, offset(target, side * 13, 26)],
    [1.08, point(left ? 57 : 183, 119)], [1.29, point(left ? 80 : 158, 182)], [1.42, rest],
  ], t);
  const angle = side * (0.19 + 0.14 * insertion + 0.15 * Math.sin(6 * t) * ramp(0, 0.2, t) * (1 - insertion))
    + pose.angle * insertion;
  const elapsed = Math.max(0, t - 0.65);
  const sway = 2.15 * Math.sin(11 * elapsed) * Math.exp(-elapsed * 3.2)
    + 0.38 * Math.sin(pose.time * 3.7 + side);
  return { hand, bud: { position, angle, insertion, side, sway } };
}

const shell = new Path2D(
  'M -5.7 -1.7 C -5.7 -4.5 -3.2 -6.1 .1 -5.9 C 4 -5.7 6 -3.2 5.6 1 '
  + 'L 4.4 14 Q 4.3 15.4 2.4 15.4 Q .45 15.4 .45 14 L .3 5.4 Q -6 4.5 -5.7 -1.7 Z',
);

function drawBud(ctx: CanvasRenderingContext2D, { position, angle, side, insertion }: Bud) {
  ctx.save();
  ctx.translate(position.x, position.y);
  ctx.rotate(-angle);
  ctx.scale(side * earPodsScale, earPodsScale);
  // 只把内侧塞头藏进原有耳廓，不改变熊耳大小。
  ctx.beginPath();
  ctx.moveTo(-10, -10);
  ctx.lineTo(11, -10);
  ctx.lineTo(11, 20);
  ctx.lineTo(-9, 20);
  ctx.lineTo(-9, 8);
  ctx.quadraticCurveTo(-4 + insertion * 6, 6, -9, -9);
  ctx.clip();
  ctx.strokeStyle = '#a0a6b3';
  ctx.lineWidth = 1.05;
  ctx.fillStyle = '#fff';
  ctx.fill(shell);
  ctx.stroke(shell);
  ctx.fillStyle = '#60616b';
  oval(ctx, 0.6, -1.8, 2, 0.74, -0.13);
  ctx.fillStyle = '#e6e9ee';
  oval(ctx, 1.5, 1.9, 2.45, 0.8, -0.38);
  ctx.restore();
}

// 线的两端分别跟随耳柄与胸口，脸颊处留两段不对称的柔弯。
function addWire(path: Path2D, bud: Bud, join: Point, cheekX: number, settled: number) {
  const { position, side, angle, sway } = bud;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const tip = offset(position, sin * stemTip.y + side * cos * stemTip.x, cos * stemTip.y - side * sin * stemTip.x);
  const extent = clamp((join.y - tip.y) / 90);
  const mid = point(mix(mix(tip.x, join.x, 0.19), cheekX + sway, settled),
    mix(tip.y, join.y, side < 0 ? 0.635 : 0.66));
  const bend = side * (side < 0 ? 3.1 : 2.8) * extent;
  const k = blend(tip, mid, 0.47);
  k.x += bend * (side < 0 ? -0.28 : 0.84) + sway * 0.45;
  const f = extent * 9;
  path.moveTo(tip.x, tip.y);
  path.bezierCurveTo(tip.x + side * 4.5 * extent, tip.y + f * 1.58, k.x - bend * 1.34, k.y - f * 1.24, k.x, k.y);
  path.bezierCurveTo(k.x + bend * 1.34, k.y + f * 1.24, mid.x + bend * 0.98, mid.y - f * 1.14, mid.x, mid.y);
  const tail = blend(mid, join, 0.5);
  tail.y += Math.min(7, extent * 7.3) + Math.min(6, Math.abs(join.x - tip.x) * 0.19) * (1 - extent);
  tail.x -= side * 1.2 * extent;
  path.bezierCurveTo(mid.x - bend * 1.05, mid.y + f * 1.12, tail.x + side * f * 1.05, tail.y - f * 0.3, tail.x, tail.y);
  path.bezierCurveTo(tail.x - side * f * 1.05, tail.y + f * 0.3, join.x + side * (4 + extent),
    join.y - 3 - 2.3 * extent, join.x, join.y);
}

function drawPair(
  ctx: CanvasRenderingContext2D, left: Bud, right: Bud, pose?: Pose,
  leftX = 60.3, rightX = 162.5,
) {
  const time = pose?.time ?? 4;
  const lean = pose?.lean ?? 0;
  const join = point(117 + lean * 1.2, 159.7 + 8 * (1 - ramp(1.04, 1.48, time))
    + 1.5 * Math.sin(3.7 * time) * Math.abs(lean));
  const wires = new Path2D();
  addWire(wires, left, join, leftX + lean * 2.6, ramp(0.3, 0.65, time - leftStart));
  addWire(wires, right, join, rightX + lean * 2.6, ramp(0.3, 0.65, time - rightStart));
  wires.moveTo(join.x, join.y);
  wires.quadraticCurveTo(join.x - 0.5, join.y + 3, 117.4, 180);
  paintPair(ctx, wires, left, right, ramp(0.54, 0.71, time));
}

function paintPair(ctx: CanvasRenderingContext2D, wires: Path2D, left: Bud, right: Bud, opacity: number) {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.lineWidth = 3.25 * earPodsScale;
  ctx.strokeStyle = '#a3aaba';
  ctx.stroke(wires);
  ctx.lineWidth = 2 * earPodsScale;
  ctx.strokeStyle = '#fff';
  ctx.stroke(wires);
  ctx.restore();
  drawBud(ctx, left);
  drawBud(ctx, right);
}

// 叠叠乐使用 240 × 240 的近景。双爪落下时右侧先松开，左侧稍后跟上。
export function drawStackEarPods(ctx: CanvasRenderingContext2D, impactMs: number) {
  if (impactMs >= earPodsFallMs) return;
  const elapsed = Math.max(0, impactMs) / 1000;
  const wires = new Path2D();
  // 分线点在两股线的牵引下滑出画面，耳柄与线中段的摆动略有相位差。
  const join = point(125 + 2 * Math.sin(14 * elapsed), 232 + 45 * elapsed + 630 * elapsed ** 2);
  function fallingBud(side: Side): Bud {
    const left = side < 0;
    const t = Math.max(0, elapsed - (left ? 0.024 : 0));
    const release = ramp(0, 0.065, t);
    const outward = (left ? 32 : 36) * (1 - Math.exp(-10 * t)) - 44 * t ** 2;
    const x = (left ? 80 : 178) + side * outward;
    const y = (left ? 130 : 132) + (left ? 104 : 126) * t + (left ? 470 : 490) * t ** 2;
    // 掌尖将塞头向外拨开，耳柄惯性内摆，随后受线牵拉回正。
    const swing = Math.sin((left ? 17 : 19) * t) * Math.exp(-3.4 * t);
    const bud = {
      side, position: point(x, y), insertion: 1 - release,
      angle: side * (0.33 * (1 - release) - 0.86 * swing),
      sway: -side * 5 * Math.sin(21 * t) * Math.exp(-3 * t),
    };
    addWire(wires, bud, join, (left ? 76 : 168) + side * outward * 0.7, 1);
    return bud;
  }
  const left = fallingBud(-1);
  const right = fallingBud(1);
  wires.moveTo(join.x, join.y);
  wires.lineTo(125, join.y + 22);
  paintPair(ctx, wires, left, right, 1);
}

// 佩戴态只把耳塞绑定到头部。镜像、揉头和捏脸都不能把胸前的分线点拉到键盘上。
export function drawWornEarPods(
  ctx: CanvasRenderingContext2D, body: DOMMatrix, head: DOMMatrix, ears: EarCenters,
  turn = 0, leftEyeX?: number,
) {
  const a = head.transformPoint(ears.leftEar);
  const b = head.transformPoint(ears.rightEar);
  const [left, right] = a.x < b.x ? [a, b] : [b, a];
  const angle = Math.atan2(right.y - left.y, right.x - left.x);
  // 线从腮红边缘经过。捏脸时给被拉向外侧的左眼留出空隙。
  const l = head.transformPoint(point(mix(60.3, 81.5, turn), 118));
  const r = head.transformPoint(point(mix(162.5, 183.7, turn), 118));
  const leftX = Math.min(l.x, r.x, leftEyeX === undefined ? Infinity : leftEyeX - 16);
  ctx.save();
  clipAboveKeyboard(ctx, -0.8);
  ctx.transform(body.a, body.b, body.c, body.d, body.e, body.f);
  ctx.lineCap = ctx.lineJoin = 'round';
  drawPair(ctx,
    { side: -1, position: offset(left, -2, -0.5), angle: angle - 0.33, insertion: 1, sway: 0 },
    { side: 1, position: offset(right, 1, -0.8), angle: angle + 0.33, insertion: 1, sway: 0 },
    undefined, leftX, Math.max(l.x, r.x));
  ctx.restore();
}

export function drawEarPodsInMotion(
  ctx: CanvasRenderingContext2D, pose: Pose, head: DOMMatrix, isBubu: boolean,
) {
  const left = handAndBud(-1, head.transformPoint(point(isBubu ? 64 : 65, 40)), pose);
  const right = handAndBud(1, head.transformPoint(point(174, 39.2)), pose);
  drawPair(ctx, left.bud, right.bud, pose);
  return { left: left.hand, right: right.hand };
}
