import type { CrazyFrame, CrazyPose } from './aiCrazy';
import { bubuHeadSegments, colors, ink, outlineWidth, sideHeadSegments, type Character } from './bearScene';
import { clamp, mix, smoothStep } from './drawUtils';
import { oval } from './aiVectorFrame';

type Ctx = CanvasRenderingContext2D;
type Controls = number[];

// Only the first and last poses are transition targets. Reuse their control
// points so editing the main action also edits the ends of the transition.
const controlPoints = new Map<string, number[]>();
function points(path: string): number[] {
  const cached = controlPoints.get(path);
  if (cached) return cached;
  const result = path.match(/-?[\d.]+/g)!.map(Number);
  controlPoints.set(path, result);
  return result;
}

function split(start: Controls, curve: Controls, t = 0.5) {
  const a = blend(start.slice(-2), curve, t);
  const b = blend(curve.slice(0, 2), curve.slice(2), t);
  const c = blend(curve.slice(2, 4), curve.slice(4), t);
  const d = blend(a, b, t), e = blend(b, c, t);
  const midpoint = blend(d, e, t);
  return [[...a, ...d, ...midpoint], [...e, ...c, ...curve.slice(4)]];
}

function subdivide(curves: Controls[], index: number) {
  curves.splice(index, 1, ...split(curves[index - 1], curves[index]));
}

function cubic(path: Path2D, [a, b, c, d, x, y]: Controls) {
  path.bezierCurveTo(a, b, c, d, x, y);
}

function blend(from: Controls, to: Controls, k: number) {
  return from.map((v, i) => mix(v, to[i], k));
}

// Cubic arc of a resting ear, in local GIF coordinates.
function arc(x: number, y: number, rx: number, ry: number, start: number, end: number) {
  const h = 4 / 3 * Math.tan((end - start) / 4);
  const u = Math.cos(start), v = Math.sin(start), a = Math.cos(end), b = Math.sin(end);
  return [x + rx * (u - v * h), y + ry * (v + u * h),
    x + rx * (a + b * h), y + ry * (b - a * h), x + rx * a, y + ry * b];
}

export function transitionFrame(character: Character, pose: CrazyPose, entering: boolean,
  p: number, k: number, inverse: DOMMatrix): CrazyFrame {
  const white = character === '一二';
  const { fur, blush } = colors[character];
  const s = inverse.a;
  const x = (u: number) => s * u + inverse.e;
  const y = (v: number) => s * v + inverse.f;
  const local = (data: Controls) => data.map((v, i) => i % 2 ? y(v) : x(v));
  const stroke = mix(outlineWidth * s, 3.7, k);

  // Pair the crown, temples and jaw before interpolating. Splitting the
  // curves changes the number of controls without moving the silhouette.
  const idle = (white ? sideHeadSegments : bubuHeadSegments).map(local);
  const coords = points(pose.head);
  const target = [coords.slice(0, 2)];
  for (let i = 2; i < coords.length; i += 6) target.push(coords.slice(i, i + 6));
  subdivide(target, target.length - 2);
  subdivide(target, target.length - 4);
  subdivide(idle, 2);
  if (!entering) subdivide(idle, 1);
  const lines = target.map((segment, i) => blend(idle[i], segment, k));
  const rim = new Path2D();
  rim.moveTo(lines[0][0], lines[0][1]);
  for (const segment of lines.slice(1)) cubic(rim, segment);
  const head = new Path2D(rim);
  const [u, v, a, b, c, d, e, f] = points(pose.neck);
  const jaw = entering ? [a, b, c, d, e, f]
    : [mix(u, a, 2 / 3), mix(v, b, 2 / 3), mix(c, a, 2 / 3), mix(d, b, 2 / 3), c, d];
  const halves = split([u, v], jaw);
  halves.forEach((curve, i) => cubic(head, blend(idle[lines.length + i], curve, k)));
  head.closePath();

  const cheeks = new Path2D();
  pose.cheeks.forEach(([cx, cy, rx, ry, tilt = 0], i) => {
    cheeks.addPath(oval(mix(x(i ? 155.5 : 56.5), cx, k), mix(y(i ? 130.5 : 128), cy, k),
      mix((i ? 14.7 : 14.2) * s, rx, k), mix((i ? 14.6 : 14.8) * s, ry, k), mix(i ? 0 : -0.19, tilt, k)));
  });

  const earStroke = mix((white ? outlineWidth : 3) * s, 3.7, k);
  const lx = x(white ? 67 : 66), ly = y(white ? 41 : 40);
  const rx = (white ? 13.4 : 14.5) * s, ry = (white ? 14 : 15) * s;
  const back = new Path2D();
  const rear = points(pose.backEars);
  const earTop = entering ? [rear.slice(2, 8), rear.slice(8, 14)] : split(rear.slice(0, 2), rear.slice(2));
  back.moveTo(mix(lx - 0.5 * rx, rear[0], k), mix(ly + 0.866 * ry, rear[1], k));
  const tau = Math.PI * 2;
  cubic(back, blend(arc(lx, ly, rx, ry, tau / 3, tau * 2 / 3), earTop[0], k));
  cubic(back, blend(arc(lx, ly, rx, ry, tau * 2 / 3, tau), earTop[1], k));
  back.lineTo(mix(lx, entering ? 60 : 18.1, k), mix(ly + ry, entering ? 76 : 125, k));
  back.closePath();
  const inner = new Path2D();
  const groove = points(pose.innerEars);
  const grooveTop = split(groove.slice(0, 2), groove.slice(2));
  const ix = lx - 0.1 * s, iy = ly + 0.5 * s, w = 11.25 * s, h = 11.75 * s;
  inner.moveTo(mix(ix + w * Math.cos(2.14), groove[0], k), mix(iy + h * Math.sin(2.14), groove[1], k));
  cubic(inner, blend(arc(ix, iy, w, h, 2.14, 4.06), grooveTop[0], k));
  cubic(inner, blend(arc(ix, iy, w, h, 4.06, 5.98), grooveTop[1], k));

  const ex = x(173), ey = y(40);
  const er = (white ? 14.8 : 14.5) * s, eh = (white ? 14.3 : 15) * s;
  const near = points(pose.frontEar!);
  const front = new Path2D();
  const curves = [[mix(ex - er, near[0], k), mix(ey, near[1], k)]];
  front.moveTo(curves[0][0], curves[0][1]);
  for (let i = 0; i < 3; i++) {
    const start = Math.PI + i * tau / 3;
    const segment = blend(arc(ex, ey, er, eh, start, start + tau / 3), near.slice(2 + i * 6), k);
    curves.push(segment);
    cubic(front, segment);
  }
  front.closePath();
  // Bubu's near ear starts partly behind the cheek. Grow both ends of
  // its stroke along the actual curve to keep the caps round as it rolls.
  const earRim = new Path2D();
  const roll = smoothStep(k / 0.63);
  const [skip, first] = split(curves[0], curves[1], 0.2 * (1 - roll));
  earRim.moveTo(skip[4], skip[5]);
  cubic(earRim, first);
  cubic(earRim, curves[2]);
  if (roll > 0) cubic(earRim, split(curves[2], curves[3], roll)[0]);

  // The right shoulder leads the outer arm. The left paw swings forward
  // independently from below the keyboard and drops first on release.
  const shoulder = entering ? p : clamp((p - 0.03) / 0.97) ** 1.5;
  const tx = (from: number, to: number) => mix(x(from), to, shoulder);
  const ty = (from: number, to: number) => mix(y(from), to, shoulder);
  const torso = new Path2D();
  const t = points(pose.torso);
  const reach = Math.sin(Math.PI * shoulder);
  torso.moveTo(tx(157, t[0]), ty(145, t[1]));
  torso.bezierCurveTo(tx(167, t[2]) + 3 * reach, ty(150, t[3]) - 6 * reach,
    tx(172, t[4]) + 4 * reach, ty(165, t[5]) - 6 * reach, tx(171, t[6]) + 3 * reach, ty(177, t[7]));
  cubic(torso, blend(local([170, 187, 154, 187, 147, 180]), t.slice(8, 14), shoulder));
  torso.quadraticCurveTo(tx(150, t[14]), ty(188, t[15]), tx(148, t[16]), ty(201, t[17]));
  torso.lineTo(tx(80, t[18]), ty(201, t[17]));
  // Convert the straightening left side from its resting cubic to a quadratic.
  const ax = tx(73.28, t[18]), ay = ty(192.98, t[17]);
  const bx = tx(73, t[21]), by = ty(141, t[22]);
  torso.lineTo(ax, ay);
  torso.bezierCurveTo(tx(66.34, mix(t[18], t[19], 2 / 3)), ty(189, mix(t[17], t[20], 2 / 3)),
    tx(61, mix(t[21], t[19], 2 / 3)), ty(148, mix(t[22], t[20], 2 / 3)), bx, by);
  const chest = new Path2D(torso);
  chest.lineTo(110, 155);
  chest.closePath();
  const [forearm, crease] = pose.arm.split(' M');
  const paw = new Path2D(forearm);
  const drop = entering ? smoothStep((1 - p) / 0.82) : 1 - clamp((p - 0.2) / 0.8) ** 1.5;
  const swing = Math.sin(Math.PI * drop);
  const lift = entering ? 11 * Math.sin(Math.PI * Math.sqrt(drop)) ** 2 : 5 * swing;
  const pivot = entering ? 53 : 59;
  const arm = new Path2D();
  arm.addPath(paw, new DOMMatrix().translate(pivot - 3 * swing, 198 + 17 * drop - lift).rotate(56 * drop).translate(-pivot, -198));
  const seam = new Path2D();
  if (pose.bubuNeck && !white) {
    const r = points(pose.bubuNeck);
    seam.moveTo(tx(166, r[0]), ty(149, r[1]));
    cubic(seam, blend(local([166, 149, 166, 149, 166, 149]), r.slice(2), k));
  }
  const bottom = points(crease);
  arm.moveTo(tx(147, bottom[0]), ty(180, bottom[1]));
  arm.lineTo(tx(147, bottom[2]), ty(180, bottom[3]));

  const body = new Path2D(head);
  body.addPath(chest);
  body.addPath(front);
  body.addPath(back);
  const band = new Path2D();
  const bow = new Path2D();
  if (white) {
    const shape = points(pose.band);
    const loop = points(pose.bow);
    band.moveTo(mix(x(74), shape[0], k), mix(y(148), shape[1], k));
    if (entering) {
      cubic(band, blend(local([103, 153, 134, 153, 167, 145]), shape.slice(2), k));
      cubic(band, blend(local([158.3, 151, 144.7, 154.7, 126, 156]), shape.slice(8), k));
      cubic(band, blend(local([102, 158, 80, 150.3, 74, 148]), shape.slice(14), k));
    } else {
      const q = (rest: Controls, offset: number) => {
        const [a, b, c, d] = blend(local(rest), shape.slice(offset), k);
        band.quadraticCurveTo(a, b, c, d);
      };
      q([118, 157, 167, 145], 2);
      q([123, 167.5, 74, 148], 6);
    }
    // Both loops share the same hanging rest shape. In the last pose the
    // left loop folds under the paw, leaving one visible curve and its return.
    const lobes = [[102, 156], [100, 159.3, 100, 162.3, 102, 165],
      [105, 170, 111, 168, 113, 162], [114, 165, 117, 168, 121, 168], [127, 168, 130, 161, 126, 156]];
    const loops = [loop.slice(0, 2), loop.slice(2, 8)];
    if (entering) {
      loops.push(loop.slice(8, 14), loop.slice(14, 20), loop.slice(20));
    } else {
      subdivide(loops, 1);
      subdivide(loops, 1);
      loops.push([mix(loop[6], loop[8], 2 / 3), mix(loop[7], loop[9], 2 / 3),
        mix(loop[10], loop[8], 2 / 3), mix(loop[11], loop[9], 2 / 3), loop[10], loop[11]]);
    }
    bow.moveTo(mix(x(102), loop[0], k), mix(y(156), loop[1], k));
    for (let i = 1; i < loops.length; i++) cubic(bow, blend(local(lobes[i]), loops[i], k));
  }

  const earCx = mix(ex, entering ? 166 : 119, k);
  const earCy = mix(ey + s, entering ? 68 : 60, k);
  const foldCover = smoothStep((k - 0.35) / 0.45);

  function drawFoldedEarCover(ctx: Ctx) {
    ctx.fillStyle = white ? ink : fur;
    ctx.lineWidth = earStroke;
    ctx.fill(front);
    ctx.stroke(white ? front : earRim);
  }

  return {
    body,
    draw(ctx, earPods = false) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = ink;
      ctx.lineWidth = earStroke;
      ctx.fillStyle = ink;
      ctx.fill(back);
      ctx.stroke(back);
      if (!white) {
        ctx.strokeStyle = fur;
        ctx.lineWidth = mix(3.5 * s, 3.7, k);
        ctx.stroke(inner);
        ctx.strokeStyle = ink;
      }
      ctx.lineWidth = stroke;
      ctx.fillStyle = fur;
      ctx.fill(chest);
      ctx.stroke(torso);
      ctx.fill(head);
      ctx.save();
      ctx.clip(head);
      ctx.fillStyle = blush;
      ctx.fill(cheeks);
      ctx.restore();
      ctx.stroke(white ? head : rim);
      ctx.stroke(seam);
      if (white) {
        ctx.fillStyle = ink;
        ctx.fill(band);
        ctx.fill(bow);
        if (pose.yierEar && k > 0) {
          ctx.save();
          ctx.translate(mix(lx, 61, k), mix(ly, 61, k));
          ctx.scale(k, k);
          ctx.translate(-61, -61);
          const tip = new Path2D(pose.yierEar);
          ctx.fill(tip);
          ctx.stroke(tip);
          ctx.restore();
        }
      }
      if (!earPods || foldCover < 1) {
        drawFoldedEarCover(ctx);
        if (!white) {
          const outside = new Path2D();
          outside.rect(-50, -50, 340, 340);
          outside.addPath(head, new DOMMatrix().translate(17 * k, -17 * k));
          ctx.save();
          ctx.clip(outside, 'evenodd');
          ctx.clip(front);
          ctx.fillStyle = ink;
          ctx.fill(oval(earCx, earCy, 9.5 * s, 10 * s, 0.35));
          ctx.restore();
        }
      }
      if (!earPods) {
        ctx.fillStyle = fur;
        ctx.lineWidth = stroke;
        ctx.fill(arm);
        ctx.stroke(arm);
      }
      drawExpression(ctx, character, pose, p, k, entering, inverse);
      ctx.restore();
    },
    drawOverEarPods(ctx) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = ink;
      if (foldCover > 0) {
        if (foldCover >= 1) {
          drawFoldedEarCover(ctx);
        } else {
          const topY = earCy - 20;
          const flap = new Path2D();
          flap.addPath(
            front,
            new DOMMatrix()
              .translate(earCx + (entering ? 8 : 5) * (1 - foldCover), topY - 26 * (1 - foldCover))
              .scale(1.25, 1.15)
              .translate(-earCx, -topY),
          );
          ctx.save();
          ctx.clip(flap);
          drawFoldedEarCover(ctx);
          ctx.restore();
        }
      }
      ctx.fillStyle = fur;
      ctx.lineWidth = stroke;
      ctx.fill(arm);
      ctx.stroke(arm);
      ctx.restore();
    },
  };
}

function drawExpression(ctx: Ctx, character: Character, pose: CrazyPose, p: number, k: number,
  entering: boolean, inverse: DOMMatrix) {
  const s = inverse.a;
  const squeeze = entering ? p : clamp((p - 0.16) / 0.84);
  const fold = entering ? smoothStep((squeeze - 0.46) / 0.54) : clamp((squeeze - 0.46) / 0.54) ** 1.2;
  const close = smoothStep(squeeze / 0.46);
  const lids = pose.eyes.split(' M');
  ctx.fillStyle = ink;
  for (let i = 0; i < 2; i++) {
    const pts = points(lids[i]);
    // Keep expression changes local to the moving eye socket.
    const corner = pts.length === 6 ? 2 : 4;
    const endX = (pts[0] + pts[corner]) / 2, endY = pts[corner + 1];
    const cx = mix((84.5 + 53 * i) * s + inverse.e, endX, k);
    const cy = mix((108.5 + i) * s + inverse.f, endY, k);
    const half = mix((6.9 + 0.2 * i) * s, 7.4, close);
    const r = mix(7.2 * s, 2.25, close);
    const side = i ? -1 : 1;
    const len = Math.max(0.005, half - r);
    const flat = [-side * len, 0, 0, 0, side * len, 0, 0, 0, -side * len, 0];
    const angle = pts.length === 6
      ? [pts[0], pts[1], (pts[0] + pts[2]) / 2, (pts[1] + pts[3]) / 2, pts[2], pts[3],
        (pts[2] + pts[4]) / 2, (pts[3] + pts[5]) / 2, pts[4], pts[5]]
      : pts.length === 8
        ? [...pts.slice(0, 6), (pts[4] + pts[6]) / 2, (pts[5] + pts[7]) / 2, pts[6], pts[7]]
        : pts;
    const local = angle.map((value, j) => value - (j % 2 ? endY : endX));
    const [x, y, a, b, c, d, u, v, e, f] = blend(flat, local, fold);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(Math.min(1, half / r), 1);
    ctx.lineWidth = 2 * r;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(a, b, c, d);
    ctx.quadraticCurveTo(u, v, e, f);
    ctx.stroke();
    ctx.restore();
  }

  // Flatten the smile to a closed lip, then open that same contour.
  const lip = points(pose.mouth);
  const center = (lip[0] + lip[16]) / 2;
  const cx = mix(111 * s + inverse.e, center, k);
  const cy = mix(113 * s + inverse.f, lip[1], k);
  const smile = 1 - smoothStep(p / (entering ? 0.22 : 0.26));
  const open = entering ? smoothStep((p - 0.22) / 0.78) : clamp((p - 0.26) / 0.74) ** 1.2;
  const mouth = new Path2D();
  ctx.lineWidth = mix(2.9 * s, 2.9, k);
  if (smile > 0) {
    mouth.moveTo(cx - 8 * s, cy);
    mouth.bezierCurveTo(cx - 7 * s, cy + 4 * s * smile, cx - 2 * s, cy + 4 * s * smile, cx, cy);
    mouth.bezierCurveTo(cx + 2 * s, cy + 4 * s * smile, cx + 7 * s, cy + 4 * s * smile, cx + 8 * s, cy);
  } else {
    const flat = [-8, -8, -6, -3, 0, 3, 6, 8, 8, 8, 6, 2, -2, -8, -8].flatMap(dx => [cx + dx * s, cy]);
    const movingLip = lip.map((v, i) => v + (i % 2 ? cy - lip[1] : cx - center));
    const coords = blend(flat, movingLip, open);
    mouth.moveTo(coords[0], coords[1]);
    cubic(mouth, coords.slice(2));
    mouth.quadraticCurveTo(coords[8], coords[9], coords[10], coords[11]);
    for (const start of [12, 18, 24]) cubic(mouth, coords.slice(start));
    mouth.closePath();
    ctx.fillStyle = character === '一二' ? '#ff9d9d' : '#ff6f6f';
    ctx.fill(mouth);
  }
  ctx.stroke(mouth);
}
