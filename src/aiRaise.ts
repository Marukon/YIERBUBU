import type { WornHeadphones } from './accessories';
import {
  bearToScene, bubuHeadSegments, colors, ink, outlineWidth, sideHeadSegments,
  type Character, type HeadHitArea,
} from './bearScene';
import { mix, smoothStep } from './drawUtils';
import { drawVectorFrame, oval, type VectorFrame } from './aiVectorFrame';

type Ctx = CanvasRenderingContext2D;

// In the original 240 × 240 artwork the lifted paw alternates between two
// angles. The head stays tilted throughout, including the blink on beat 4.
const frontMs = 140;
const liftMs = 220;
const beatMs = 200;
const waveMs = 84;
const firstWaveMs = frontMs + liftMs;
const releaseMs = firstWaveMs + 5 * beatMs + 140;
export const raiseDurationMs = releaseMs + 320;

export function raiseNextFrameIn(ms: number): number {
  if (ms < firstWaveMs) return Math.min(1000 / 60, firstWaveMs - ms);
  if (ms >= releaseMs) return Math.min(1000 / 60, raiseDurationMs - ms);
  const beat = Math.floor((ms - firstWaveMs + waveMs) / beatMs);
  if (beat >= 5) {
    const end = firstWaveMs + 5 * beatMs;
    return ms < end ? Math.min(1000 / 60, end - ms) : releaseMs - ms;
  }
  const waveEnd = firstWaveMs + beat * beatMs;
  if (ms < waveEnd) return Math.min(1000 / 60, waveEnd - ms);
  return waveEnd + beatMs - waveMs - ms;
}
const behindJaw = 0.48;
const scale = 0.95;
const toBear = new DOMMatrix().translate(121.5, 91.25).scale(scale).translate(-121.8, -124.4);
const toScene = bearToScene.multiply(toBear);
const idleX = (x: number) => (x - toBear.e) / scale;
const idleY = (y: number) => (y - toBear.f) / scale;

function poseAt(ms: number) {
  if (ms < firstWaveMs) {
    const hand = smoothStep((ms - frontMs) / liftMs);
    return { front: smoothStep(ms / frontMs), lift: hand, hand, wave: 0, swing: 0,
      open: smoothStep((ms - frontMs - 104) / 116), blink: 0 };
  }
  if (ms >= releaseMs) {
    const t = (ms - releaseMs) / (raiseDurationMs - releaseMs);
    const swing = smoothStep(t / 0.86);
    return { front: 1 - smoothStep((t - 0.38) / 0.62), lift: 1 - smoothStep(t / 0.78),
      hand: 1 - swing, wave: 1, swing, open: 0, blink: 0 };
  }
  const beat = Math.min(5, Math.floor((ms - firstWaveMs + waveMs) / beatMs));
  const t = smoothStep((ms - firstWaveMs - beat * beatMs + waveMs) / waveMs);
  const wave = beat === 0 ? 0 : beat % 2 ? t : 1 - t;
  const blink = beat === 2 ? t : beat === 3 ? 1 - t : 0;
  return { front: 1, lift: 1, hand: 1, wave, swing: 0, open: 1 - wave, blink };
}

type Pose = ReturnType<typeof poseAt>;

// Match each cheek, temple and jaw to the corresponding resting cubic.
// Shared tangents keep the inside and the outside of the stroke smooth.
const straight = [
  [79, 186],
  [54, 183.5, 43, 175.5, 43, 155],
  [43, 129, 40.4, 106, 56, 86],
  [70.04, 68, 93, 57.9, 122.5, 57.9],
  [152, 57.9, 175.5, 67, 189, 87],
  [202.5, 107, 201.6, 130, 201.6, 155],
  [201.6, 175.5, 190, 183.5, 165, 186],
  [150, 187.5, 137, 188.1, 122, 188.1],
  [107, 188.1, 94, 187.5, 79, 186],
];
const tilted = [
  [76, 168.6],
  [54.4, 162.6, 47, 155, 50.4, 133.4],
  [53.8, 111.8, 51.8, 91, 73, 69],
  [85.72, 55.8, 103.4, 49.3, 125, 49.3],
  [161, 49.3, 188, 62.5, 201, 86.5],
  [212.7, 108.1, 208, 128, 206, 149],
  [204, 170, 196, 182.1, 164, 183.1],
  [148, 183.6, 130, 181.6, 118, 179],
  [106, 176.4, 94, 173.6, 76, 168.6],
];

function headShape(white: boolean, { front, lift }: Pose) {
  const idle = white ? sideHeadSegments : bubuHeadSegments;
  const rim = new Path2D();
  const head = new Path2D();
  for (const [i, segment] of straight.entries()) {
    const [a, b, c, d, x, y] = segment.map((v, j) =>
      mix((j % 2 ? idleY : idleX)(idle[i][j]), mix(v, tilted[i][j], lift), front));
    if (i === 0) {
      head.moveTo(a, b);
      rim.moveTo(a, b);
    } else {
      head.bezierCurveTo(a, b, c, d, x, y);
      if (i <= 6) rim.bezierCurveTo(a, b, c, d, x, y);
    }
  }
  head.closePath();
  return { head, rim };
}

function drawCollar(ctx: Ctx, { front, lift }: Pose) {
  const x = (rest: number, down: number, up: number) => mix(idleX(rest), mix(down, up, lift), front);
  const y = (rest: number, down: number, up: number) => mix(idleY(rest), mix(down, up, lift), front);
  const band = new Path2D();
  band.moveTo(x(74, 70, 73), y(145, 182, 165));
  band.quadraticCurveTo(x(118, 118, 118), y(157, 191, 180), x(167, 175, 177), y(145, 182, 180));
  band.bezierCurveTo(x(158, 163, 161), y(151, 190.2, 186.6), x(144, 144, 147), y(155, 192.6, 187.5), x(126, 132, 131), y(156, 193, 185.3));
  band.bezierCurveTo(x(130, 136, 135), y(161, 202, 195), x(127, 133, 130), y(168, 208, 202), x(121, 127, 124), y(168, 208, 200));
  band.bezierCurveTo(x(117, 123, 121), y(168, 208, 199), x(114, 120, 119), y(165, 206, 197), x(113, 119, 117), y(162, 202, 194));
  band.bezierCurveTo(x(111, 115, 110), y(168, 212, 201), x(105, 105, 100), y(170, 209, 195), x(102, 106, 106), y(165, 200, 185));
  band.quadraticCurveTo(x(99, 106, 107), y(161, 196, 183.3), x(102, 108, 109), y(156, 193, 182.5));
  band.quadraticCurveTo(x(83, 84, 85), y(153, 192, 175.8), x(74, 70, 73), y(145, 182, 165));
  ctx.fillStyle = ink;
  ctx.fill(band);
}

function drawFace(ctx: Ctx, white: boolean, { front, lift, open, blink }: Pose) {
  const radius = white ? 7.2 : 7.45;
  ctx.fillStyle = ink;
  for (const side of [-1, 1]) {
    const cx = mix(idleX(111 + side * 26.5), mix(122.5 + side * 32.6, 129.45 + side * 31.45, lift), front);
    const cy = mix(idleY(109 + side * 0.5), mix(141.8, 133.2 + side * 4.2, lift), front);
    const rx = mix((7 + side * 0.1) / scale, radius, front);
    const ry = mix(7.2 / scale, radius, front);
    // A round-ended line grows from the centre of the eye as it closes.
    const r = mix(ry, 3, blink);
    const half = 4.55 * blink;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((white ? 0.265 : 0.15) * blink);
    ctx.scale(mix(rx / ry, 1, blink), 1);
    ctx.beginPath();
    ctx.roundRect(-r - half, -r, 2 * (r + half), 2 * r, r);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(mix(idleX(111), mix(122.6, 129 - 0.35 * open, lift), front),
    mix(idleY(113), mix(142.8, 134, lift), front));
  ctx.rotate(0.133 * lift);
  const w = mix(8 / scale, 7, front);
  const depth = mix(4 / scale, 3.8, front);
  const lip = new Path2D();
  lip.moveTo(-w, 0);
  lip.bezierCurveTo(-w + 1, depth, -2, depth, 0, 0.48 * front);
  lip.bezierCurveTo(2, depth, w - 1, depth, w, 0);
  ctx.lineWidth = mix(2.9 / scale, 2.55 - 0.45 * open, front);
  if (open > 0) {
    const tongue = new Path2D();
    const h = (white ? 18.8 : 18.4) * open;
    const w = 7 * Math.sqrt(open);
    const corner = 4.7 * smoothStep(open / 0.55);
    const top = 0.48 + 2.15 * smoothStep(open / 0.55);
    tongue.moveTo(-corner, top);
    tongue.bezierCurveTo(-w, top + h * 0.21, -w, h * 0.45 + 0.48, -w, h * 0.57 + 0.48);
    tongue.bezierCurveTo(-w, h * 0.83 + 0.48, -w * 0.6, h + 0.48, 0, h + 0.48);
    tongue.bezierCurveTo(w * 0.6, h + 0.48, w, h * 0.83 + 0.48, w, h * 0.57 + 0.48);
    tongue.bezierCurveTo(w, h * 0.45 + 0.48, w, top + h * 0.21, corner, top);
    ctx.fillStyle = white ? '#ff8986' : '#ff7270';
    const color = new Path2D(tongue);
    color.lineTo(0, 0.48);
    ctx.fill(color);
    ctx.stroke(tongue);
  }
  ctx.stroke(lip);
  ctx.restore();
}

// The elbow stays against the torso. As the forearm comes forward it
// foreshortens, then extends towards the cheek in a shallow outward arc.
function arms(white: boolean, { front, lift, hand, wave, swing }: Pose) {
  const x = (a: number, b: number) => mix(idleX(a), b, front);
  const y = (a: number, b: number) => mix(idleY(a), b, front);
  const torso = new Path2D();
  torso.moveTo(x(157, 173 - 2 * lift), y(145, 180 - 2 * lift));
  torso.bezierCurveTo(x(167, 174.6), y(150, 191), x(172, 175.5), y(165, 201), x(171, 175.5), y(177, 208));
  torso.bezierCurveTo(x(170, 175.5), y(187, 216.4), x(154, 171), y(187, 220.3), x(147, 162), y(180, 220.3));
  torso.bezierCurveTo(x(150, 150), y(188, 220.3), x(152, 149), y(196, 214.5), x(148, 149), y(201, 202 - 2 * lift));
  // The two resting paws form one continuous silhouette below the chin.
  const side = new Path2D();
  side.moveTo(x(73, 70 + 6 * lift), y(141, 180 - 14 * lift));
  side.bezierCurveTo(x(61, 69), y(148, 191), x(66.34, 69.5), y(189, 202), x(73.28, 69.5), y(192.98, 208));
  if (hand === 0) {
    side.bezierCurveTo(x(74, 69.5), y(195, 216.4), x(77, 73), y(197, 220.3), x(80, 82.5), y(201, 220.3));
    side.bezierCurveTo(x(86, 95), y(201, 220.3), x(94, 96), y(195, 216), x(95, 96), y(185, 203));
  }
  const swinging = swing > 0 && swing < 1;
  const chest = swinging ? new Path2D() : new Path2D(side);
  const body = new Path2D(torso);
  body.lineTo(x(148, 149), y(201, 212));
  body.lineTo(x(115, 126), y(201, 212));
  body.lineTo(x(116, 130), y(140, 162));
  body.closePath();
  const paw = new Path2D();
  const fill = new Path2D();
  if (swinging) {
    // Rotate the paw out from the cheek, then settle the shoulder as the
    // forearm passes the horizontal and swings down behind the keyboard.
    const settle = smoothStep((swing - 0.45) / 0.55);
    const turn = new DOMMatrix().translate(78 + 3 * settle, 184 + 17 * settle)
      .rotate(-155 * swing).translate(-78, -184);
    const point = (x: number, y: number): [number, number] => {
      const pos = turn.transformPoint({ x, y });
      return [pos.x, pos.y];
    };
    const [ex, ey] = point(65, 185);
    const [ax, ay] = point(65, 189);
    const bend = 7 * smoothStep((swing - 0.26) / 0.28);
    paw.moveTo(ex - 5.5, ey + 27);
    paw.bezierCurveTo(ex - 3, ey + 13, ax, ay + bend, ex, ey + bend);
    paw.bezierCurveTo(...point(65, 181), ...point(54.5, 173), ...point(54.5, 163.5));

    // The inner wrist meets the jaw before going behind it. Once the paw
    // is out of view the last cubic becomes the resting side in reverse.
    const drop = smoothStep((swing - behindJaw) / 0.22);
    const join = smoothStep((swing - 0.71) / 0.29);
    const [px, py] = point(67, 150);
    const [a, b] = point(78, 150);
    const [c, d] = point(81, 157);
    const [wx] = point(84, 172);
    const jaw = mix(186, 168.6, lift) + (wx - mix(79, 76, lift)) * (white ? 0.35 : 0.425);
    const endX = mix(wx, x(73, 70 + 6 * lift), drop);
    const clearance = smoothStep((swing - 0.2) / 0.28);
    const endY = mix(jaw + 2.1 * clearance, y(141, 180 - 14 * lift), drop);
    paw.bezierCurveTo(...point(54.5, 154), ...point(59, 150),
      mix(px, x(73.28, 69.5), join), mix(py, y(192.98, 208), join));
    paw.bezierCurveTo(mix(a, x(66.34, 69.5), join), mix(b, y(189, 202), join),
      mix(c, x(61, 69), settle), mix(d + 3 * clearance, y(148, 191), settle), endX, endY);
    fill.addPath(paw);
    fill.lineTo(endX - 2.6, endY + 9);
    fill.lineTo(104, 212);
    fill.closePath();
    // The moving arm supplies the left silhouette. Keep the torso fill
    // tucked under the wrist so it never sticks out below the elbow.
    chest.moveTo(endX - 3, endY - 10);
    chest.lineTo(endX - 4, endY + 10);
  } else if (hand > 0) {
    const arc = Math.sin(Math.PI * hand);
    const u = (v: number) => v - 9 * arc + 7 * (1 - hand);
    const v = (a: number) => a + 65 * (1 - hand);
    const left = u(60.5 - wave * 6);
    const elbow = u(65);
    paw.moveTo(u(59.5), v(212));
    paw.bezierCurveTo(u(62), v(198), elbow, v(189), elbow, v(185));
    paw.bezierCurveTo(elbow, v(181), left, v(173), left, v(162 + 1.5 * wave));
    paw.bezierCurveTo(left, v(152.5 + wave * 1.5), u(65 - wave * 6), v(148 + wave * 2), u(73 - wave * 6), v(148 + wave * 2));
    paw.bezierCurveTo(u(84 - wave * 6), v(148 + wave * 2), u(88 - wave * 7), v(156 + wave), u(88.6 - wave * 4.6), v(white ? 173.25 - 1.85 * wave : 172));
    fill.addPath(paw);
    fill.lineTo(u(86 - wave * 4.6), v(181));
    fill.lineTo(u(93), v(212));
    fill.closePath();
  }
  chest.lineTo(x(95, 96), y(201, 212));
  chest.lineTo(x(148, 149), y(201, 212));
  chest.lineTo(x(157, 173 - 2 * lift), y(145, 180 - 2 * lift));
  chest.lineTo(x(157, 155), y(135, 153));
  chest.lineTo(x(73, 76), y(135, 153));
  chest.closePath();
  return { torso, body, side: swinging ? null : side, chest, fill, paw };
}

function makeFrame(character: Character, pose: Pose) {
  const white = character === '一二';
  const { front, lift } = pose;
  const { fur, blush } = colors[character];
  const x = (a: number, b: number, c: number) => mix(idleX(a), mix(b, c, lift), front);
  const y = (a: number, b: number, c: number) => mix(idleY(a), mix(b, c, lift), front);
  const size = (a: number, b: number) => mix(a / scale, b, front);
  const stroke = size(outlineWidth, 3.35);
  const { head, rim } = headShape(white, pose);
  const { torso, body, side, chest, fill, paw } = arms(white, pose);
  const lx = x(white ? 67 : 66, 65.2, 84.6), ly = y(white ? 41 : 40, 73.1, 56.6);
  const rx = x(173, 180, 194), ry = y(40, 73, 72);
  const leftEar = oval(lx, ly, size(white ? 15.2 : 16, 17.55), size(white ? 15.8 : 16.5, 16.85), -0.32 * (1 - front));
  const rightEar = oval(rx, ry, size(white ? 16.6 : 16, 17.55), size(white ? 16.1 : 16.5, 16.85), 0.35 * (1 - front));
  const cheeks = oval(x(56.5, 66.7, 72.4), y(128, 160.8, 144.7),
    size(14.2, 15.3), size(14.8, 15.3), -0.19 * (1 - front));
  cheeks.addPath(oval(x(155.5, 177.8, 181), y(130.5, 161, 159), size(14.7, 15.2), size(14.6, 15.2)));
  const hit = new Path2D(head);
  hit.addPath(leftEar);
  hit.addPath(rightEar);
  hit.addPath(fill);

  const behind = pose.swing > behindJaw;
  const frontPaw = !behind && (pose.hand > 0 || pose.swing > 0);

  return {
    hit, lx, ly, rx, ry,
    draw(ctx: Ctx, earPods = false) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = ink;
      ctx.lineWidth = stroke;
      ctx.fillStyle = ink;
      ctx.fill(leftEar);
      ctx.fill(rightEar);
      const cut = new Path2D();
      if (!white) {
        const gapX = size(13, 17.55 - stroke), gapY = size(13.5, 16.85 - stroke);
        ctx.fillStyle = fur;
        ctx.fill(oval(lx, ly, gapX, gapY, -0.32 * (1 - front)));
        const mask = oval(rx, ry, gapX, gapY, 0.35 * (1 - front));
        ctx.fill(mask);
        cut.addPath(mask);
        ctx.fillStyle = ink;
        const innerX = size(9.5, 10.9), innerY = size(10, 10.5);
        ctx.fill(oval(lx, ly + 1, innerX, innerY, -0.32 * (1 - front)));
        ctx.fill(oval(rx, ry + 1, innerX, innerY, 0.35 * (1 - front)));
      }
      ctx.fillStyle = fur;
      ctx.fill(chest);
      ctx.fill(body);
      ctx.stroke(torso);
      if (side) ctx.stroke(side);
      if (behind) {
        ctx.fill(fill);
        ctx.stroke(paw);
      }
      if (white) drawCollar(ctx, pose);
      ctx.fillStyle = fur;
      ctx.fill(head);
      ctx.save();
      ctx.clip(head);
      ctx.fillStyle = blush;
      ctx.fill(cheeks);
      ctx.restore();
      if (white) {
        ctx.stroke(head);
        // The near ear rolls behind the crown as the head turns forward.
        ctx.save();
        ctx.clip(rightEar);
        ctx.fillStyle = ink;
        ctx.fill(oval(rx + 14 * front, ry - 16 * front, size(16.6, 17.55), size(16.1, 16.85), 0.35 * (1 - front)));
        ctx.restore();
      } else {
        // Reveal the line between the near ear and the face as the ear
        // moves behind the head. Keep its endpoints inside the ear rim.
        if (front > 0) {
          ctx.save();
          ctx.lineWidth = stroke * front;
          ctx.stroke(rim);
          ctx.restore();
        }
        if (front < 1) {
          cut.rect(-40, -40, 320, 320);
          ctx.save();
          ctx.clip(cut, 'evenodd');
          ctx.stroke(rim);
          ctx.restore();
        }
      }
      ctx.fillStyle = fur;
      if (frontPaw && !earPods) {
        ctx.fill(fill);
        ctx.stroke(paw);
      }
      drawFace(ctx, white, pose);
      ctx.restore();
    },
    drawOverEarPods: frontPaw ? (ctx: Ctx) => {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = ink;
      ctx.lineWidth = stroke;
      ctx.fillStyle = fur;
      ctx.fill(fill);
      ctx.stroke(paw);
      ctx.restore();
    } : undefined,
  };
}

const heldFrames = new Map<string, VectorFrame>();

export function drawRaise(ctx: Ctx, character: Character, ms: number, worn: WornHeadphones): HeadHitArea {
  const pose = poseAt(ms);
  const held = pose.front === 1 && pose.lift === 1 && pose.hand === 1 && pose.swing === 0
    && (pose.wave === 0 || pose.wave === 1) && (pose.blink === 0 || pose.blink === 1);
  let frame: VectorFrame | undefined;
  if (held) {
    const key = `${character}:${pose.wave}:${pose.blink}`;
    frame = heldFrames.get(key);
    if (!frame) heldFrames.set(key, frame = makeFrame(character, pose));
  }
  frame ??= makeFrame(character, pose);
  return drawVectorFrame(ctx, character, worn, frame, toBear, toScene);
}
