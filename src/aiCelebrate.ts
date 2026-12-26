import type { WornHeadphones } from './accessories';
import {
  bearToScene, bubuHeadSegments, colors, ink, outlineWidth, sideHeadSegments,
  type Character, type HeadHitArea,
} from './bearScene';
import { celebrateHeads, clapArms } from './aiVectorData';
import { drawVectorFrame, oval, type VectorFrame } from './aiVectorFrame';
import { mix, smoothStep } from './drawUtils';

type Ctx = CanvasRenderingContext2D;
const enterMs = 220;
const stepMs = 80;
const frameCount = 12;
const releaseMs = enterMs + stepMs * frameCount * 2;
export const celebrateDurationMs = releaseMs + 260;

const scale = 0.89;
const toBear = new DOMMatrix().translate(121, 90).scale(scale).translate(-124, -130);
const toScene = bearToScene.multiply(toBear);
const idleX = (x: number) => (x - toBear.e) / scale;
const idleY = (y: number) => (y - toBear.f) / scale;

export function celebrateNextFrameIn(ms: number) {
  if (ms < enterMs) return Math.min(1000 / 60, enterMs - ms);
  if (ms < releaseMs) return stepMs - (ms - enterMs) % stepMs;
  return Math.min(1000 / 60, celebrateDurationMs - ms);
}

// The two short corners belong to the upper lip. Start the lower outline
// just inside them, without drawing a second stroke across the opening.
function drawMouth(ctx: Ctx, cx: number, y: number, length: number, open: number) {
  ctx.save();
  ctx.translate(cx, y);
  ctx.lineWidth = mix(2.9 / scale, 3.15, open);
  const turn = smoothStep(open / 0.34);
  const w = mix(8 / scale, 5.45, turn);
  const lip = new Path2D();
  const corner = 3.05 * turn;
  const bend = mix(4 / scale, 2.75, turn);
  const inner = mix(4 / scale, 1.7, turn);
  lip.moveTo(-w, corner);
  lip.bezierCurveTo(-w + 1.15, bend, -2.25, inner, 0, 0);
  lip.bezierCurveTo(2.25, inner, w - 1.15, bend, w, corner);
  const gap = smoothStep((open - 0.17) / 0.83);
  if (gap > 0) {
    const lower = new Path2D();
    const h = length * gap;
    // Unfold both halves from the sloping upper lip. The horizontal
    // span is established before the vertical stretch, even on slow frames.
    const spread = smoothStep(gap / 0.23);
    const h1 = mix(2.05, h * 0.34, spread);
    const h2 = mix(1.45, h * 0.48, spread);
    const h3 = mix(1.05, h * 0.56, spread);
    const h4 = mix(0.72, h * 0.87, spread);
    const r = mix(1.45, 4.25, spread);
    lower.moveTo(-3.95, 2.55);
    lower.bezierCurveTo(mix(-3, -4.25, spread), h1, mix(-2, -4.25, spread), h2, -r, h3);
    lower.bezierCurveTo(mix(-1, -4.25, spread), h4, mix(-0.5, -2.75, spread), h, 0, h);
    lower.bezierCurveTo(mix(0.5, 2.75, spread), h, mix(1, 4.25, spread), h4, r, h3);
    lower.bezierCurveTo(mix(2, 4.25, spread), h2, mix(3, 4.25, spread), h1, 3.95, 2.55);
    const pink = new Path2D(lower);
    pink.lineTo(0, 0);
    ctx.fillStyle = '#ffabab';
    ctx.fill(pink);
    ctx.stroke(lower);
  }
  ctx.stroke(lip);
  ctx.restore();
}

const pawEdges = clapArms.map(pair => pair.map(path => new Path2D(path)));
const clapMarks = new Path2D(
  'M94 200 Q94 195 88 193 Q94 188 90 181 Q97 182 100 178'
  + ' M124 174 Q129 177 135 175 Q136 181 143 183 Q136 189 139 195',
);

function drawPaws(ctx: Ctx, phase: number, p: number, white: boolean) {
  const drop = 1 - smoothStep(p);
  for (const [i, edge] of pawEdges[phase].entries()) {
    const sign = i ? 1 : -1;
    const pivot = i ? 155 : 76;
    ctx.save();
    ctx.translate(pivot + sign * 7 * Math.sin(drop * Math.PI), 202 + 33 * drop);
    ctx.rotate(-sign * 1.1 * drop);
    ctx.translate(-pivot, -202);
    const fill = new Path2D(edge);
    // Cover the chin behind the forearms, leaving the chest open for Bubu.
    if (phase === 2) fill.lineTo(i ? 170 : 80, 212);
    if (phase === 1) fill.lineTo(i ? 162 : 80, 212);
    if (white && (phase === 0 || phase === 3)) {
      fill.lineTo(pivot, 211);
    }
    ctx.fill(fill);
    ctx.stroke(edge);
    ctx.restore();
  }
  if (phase === 3) {
    const flash = smoothStep((p - 0.74) / 0.26);
    if (flash > 0.05) {
      ctx.save();
      ctx.globalAlpha *= flash;
      ctx.translate(115, 190);
      ctx.scale(0.65 + 0.35 * flash, 0.65 + 0.35 * flash);
      ctx.translate(-115, -190);
      ctx.lineWidth = 3.25;
      ctx.fillStyle = '#ffdf72';
      ctx.fill(clapMarks);
      ctx.stroke(clapMarks);
      ctx.restore();
    }
  }
}

function makeFrame(character: Character, index: number, p = 1): VectorFrame {
  const white = character === '一二';
  const { fur, blush } = colors[character];
  const phase = index % 4;
  const height = phase === 3 ? 1 : phase;
  const { ears, shape, eyes, mouth, blush: cheeks } = celebrateHeads[height];
  const k = smoothStep(p);
  const x = (a: number, b: number) => mix(idleX(a), b, k);
  const y = (a: number, b: number) => mix(idleY(a), b, k);
  const size = (a: number, b: number) => mix(a / scale, b, k);
  const weight = size(outlineWidth, 3.92);
  const lx = x(white ? 67 : 66, ears[0]), ly = y(white ? 41 : 40, ears[1]);
  const rx = x(173, ears[2]), ry = y(40, ears[3]);
  const left = oval(lx, ly, size(white ? 15.2 : 16, 18.2), size(white ? 15.8 : 16.5, 18.25), -0.32);
  const right = oval(rx, ry, size(white ? 16.6 : 16, 18.2), size(white ? 16.1 : 16.5, 18.25), 0.35);
  const rest = white ? sideHeadSegments : bubuHeadSegments;
  const rim = new Path2D();
  const head = new Path2D();
  for (const [i, values] of shape.entries()) {
    const [a, b, c, d, u, v] = values.map((n, j) => (j % 2 ? y : x)(rest[i][j], n));
    if (!i) {
      rim.moveTo(a, b);
      head.moveTo(a, b);
    } else {
      if (i <= 6) rim.bezierCurveTo(a, b, c, d, u, v);
      head.bezierCurveTo(a, b, c, d, u, v);
    }
  }
  head.closePath();
  const hit = new Path2D(head);
  hit.addPath(left);
  hit.addPath(right);
  const torso = new Path2D();
  torso.moveTo(x(157, phase === 2 ? 181 : 177), y(145, phase === 2 ? 205 : 188 - height * 3));
  torso.bezierCurveTo(x(167, 183), y(150, phase === 2 ? 215 : 204), x(172, 186), y(165, 224), x(171, 187), y(177, 245));
  torso.lineTo(x(148, 166), y(201, 245));
  torso.lineTo(x(73.28, 63), y(192.98, 245));
  torso.bezierCurveTo(x(66.34, 64), y(189, 225), x(61, 67), y(148, 206), x(73, phase === 2 ? 67.5 : 71), y(141, phase === 2 ? 210 : 188 - height * 3));
  const chest = new Path2D(torso);
  if (phase === 2) chest.lineTo(67.5, 177);
  chest.lineTo(122, 157);
  if (phase === 2) chest.lineTo(181, 177);
  chest.closePath();
  const band = new Path2D();
  if (white) {
    const drop = [206, 205, 202][height];
    const together = phase === 0 || phase === 3;
    band.moveTo(x(74, together ? 92 : 71), y(145, 192 - 3 * height));
    band.quadraticCurveTo(x(118, 121), y(157, 197 - 3 * height), x(167, together ? 144 : 179), y(145, 190 - 3 * height));
    band.quadraticCurveTo(x(154, together ? 140 : 164), y(154, drop), x(126, 130), y(156, drop));
    band.bezierCurveTo(x(130, 137), y(161, drop + 10), x(127, 132), y(168, drop + 17), x(121, 125), y(168, drop + 17));
    band.bezierCurveTo(x(117, 121), y(168, drop + 17), x(114, 118), y(165, drop + 15), x(113, 116), y(162, drop + 11));
    band.bezierCurveTo(x(111, 111), y(168, drop + 22), x(105, 96), y(170, drop + 18), x(102, 100), y(165, drop + 7));
    band.quadraticCurveTo(x(99, 101), y(161, drop + 3), x(102, 104), y(156, drop));
    band.quadraticCurveTo(x(83, together ? 96 : 81), y(153, drop - 1), x(74, together ? 92 : 71), y(145, 192 - 3 * height));
  }
  const flush = oval(x(56.5, cheeks[0]), y(128, cheeks[1]), size(14.2, 16.45), size(14.8, 16.45), -0.19 * (1 - k));
  flush.addPath(oval(x(155.5, cheeks[2]), y(130.5, cheeks[3]), size(14.7, 16.4), size(14.6, 16.4)));

  return {
    hit, lx, ly, rx, ry,
    draw(ctx) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.lineWidth = weight;
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.fill(left);
      ctx.fill(right);
      const cut = new Path2D();
      if (!white) {
        cut.addPath(oval(rx, ry, size(13, 13.9), size(13.5, 14), 0.35));
        // Bubu's fur forms an open arc inside each dark ear. Roll both
        // ends behind the head as it returns to the resting view.
        ctx.strokeStyle = fur;
        ctx.lineWidth = size(3.5, 2.65);
        const arc = mix(Math.PI, 1.42, k);
        for (const [ex, ey, angle] of [[lx, ly, 3.96], [rx, ry, 5.46]]) {
          ctx.beginPath();
          ctx.ellipse(ex, ey + size(0.5, 0), size(11.25, 12.65), size(11.75, 12.65), 0,
            angle - arc, angle + arc);
          ctx.stroke();
        }
        ctx.strokeStyle = ink;
        ctx.lineWidth = weight;
      }
      ctx.fillStyle = fur;
      ctx.fill(chest);
      ctx.stroke(torso);
      if (white) {
        ctx.fillStyle = ink;
        ctx.fill(band);
        ctx.fillStyle = fur;
      }
      ctx.fill(head);
      ctx.save();
      ctx.clip(head);
      ctx.fillStyle = blush;
      ctx.fill(flush);
      ctx.restore();
      if (white) {
        ctx.stroke(head);
        if (k < 1) {
          ctx.save();
          ctx.clip(right);
          ctx.fillStyle = ink;
          ctx.fill(oval(rx + 16 * k, ry - 17 * k, size(16.6, 18.2), size(16.1, 18.25), 0.35));
          ctx.restore();
        }
      } else {
        if (k > 0) {
          ctx.lineWidth = weight * k;
          ctx.stroke(rim);
          ctx.lineWidth = weight;
        }
        if (k < 1) {
          ctx.save();
          cut.rect(-40, -40, 320, 320);
          ctx.clip(cut, 'evenodd');
          ctx.stroke(rim);
          ctx.restore();
        }
      }
      ctx.fillStyle = fur;
      drawPaws(ctx, phase, p, white);
      ctx.fillStyle = ink;
      for (let i = 0; i < 2; i++) {
        const cx = x(84.5 + 53 * i, eyes[i * 2]), cy = y(108.5 + i, eyes[i * 2 + 1]);
        if (index === 5) {
          ctx.lineWidth = 4.65;
          ctx.beginPath();
          ctx.moveTo(cx - 6.55, cy);
          ctx.lineTo(cx + 6.55, cy);
          ctx.stroke();
        } else {
          ctx.fill(oval(cx, cy, size(6.9 + 0.2 * i, 8.1), size(7.2, 8.1)));
        }
      }
      drawMouth(ctx, x(111, mouth[0]), y(113, mouth[1]), mouth[2] - mouth[1], smoothStep((p - 0.08) / 0.86));
      ctx.restore();
    },
  };
}

const tracks = new Map<Character, VectorFrame[]>();
function getFrame(character: Character, index: number) {
  let track = tracks.get(character);
  if (!track) {
    track = Array.from({ length: 4 }, (_, phase) => makeFrame(character, phase));
    track.push(makeFrame(character, 5));
    tracks.set(character, track);
  }
  return track[index === 5 ? 4 : index % 4];
}

export function drawCelebrate(ctx: Ctx, character: Character, ms: number, worn: WornHeadphones): HeadHitArea {
  const frame = ms < enterMs ? makeFrame(character, 0, ms / enterMs)
    : ms >= releaseMs ? makeFrame(character, frameCount - 1, (celebrateDurationMs - ms) / (celebrateDurationMs - releaseMs))
    : getFrame(character, Math.floor((ms - enterMs) / stepMs) % frameCount);
  return drawVectorFrame(ctx, character, worn, frame, toBear, toScene);
}
