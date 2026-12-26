import { EARPODS_MODEL_ID, type WornHeadphones } from './accessories';
import { bearToScene, type Character, type HeadHitArea } from './bearScene';
import { clipAboveKeyboard } from './drawUtils';
import { drawWornEarPods } from './earPods';
import { drawHeadphoneBand, drawHeadphoneCups } from './overEarHeadphones';

type Ctx = CanvasRenderingContext2D;

export interface VectorFrame {
  hit: Path2D;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  draw(ctx: Ctx, earPods?: boolean): void;
  drawOverEarPods?(ctx: Ctx): void;
}

export function oval(x: number, y: number, rx: number, ry = rx, tilt = 0) {
  const path = new Path2D();
  path.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2);
  path.closePath();
  return path;
}

export function restingEars(character: Character) {
  return {
    leftEar: character === '一二' ? { x: 67, y: 41 } : { x: 66, y: 40 },
    rightEar: { x: 173, y: 40 },
  };
}

export function drawWithHeadphones(
  ctx: Ctx, character: Character, worn: WornHeadphones,
  headInBear: DOMMatrix | null, sceneMatrix: DOMMatrix,
  drawBody: (ctx: Ctx, earPods: boolean) => void,
  drawOverEarPods?: (ctx: Ctx) => void,
): void {
  const earPods = Boolean(worn === EARPODS_MODEL_ID && headInBear);
  const device = worn && headInBear ? bearToScene.multiply(headInBear) : null;
  ctx.save();
  clipAboveKeyboard(ctx);
  if (device && worn && worn !== EARPODS_MODEL_ID) {
    const transform = ctx.getTransform();
    ctx.save();
    ctx.transform(device.a, device.b, device.c, device.d, device.e, device.f);
    drawHeadphoneBand(ctx, worn, 0, 0, transform);
    ctx.restore();
  }
  ctx.save();
  ctx.transform(sceneMatrix.a, sceneMatrix.b, sceneMatrix.c, sceneMatrix.d, sceneMatrix.e, sceneMatrix.f);
  drawBody(ctx, earPods);
  ctx.restore();
  if (earPods && headInBear) {
    drawWornEarPods(ctx, bearToScene, headInBear, restingEars(character));
    if (drawOverEarPods) {
      ctx.save();
      ctx.transform(sceneMatrix.a, sceneMatrix.b, sceneMatrix.c, sceneMatrix.d, sceneMatrix.e, sceneMatrix.f);
      drawOverEarPods(ctx);
      ctx.restore();
    }
  } else if (device && worn && worn !== EARPODS_MODEL_ID) {
    ctx.transform(device.a, device.b, device.c, device.d, device.e, device.f);
    drawHeadphoneCups(ctx, worn);
  }
  ctx.restore();
}

// Earbuds track the exact ear centres. Rigid headbands only translate and turn.
export function drawVectorFrame(ctx: Ctx, character: Character, worn: WornHeadphones,
  frame: VectorFrame, toBear: DOMMatrix, toScene: DOMMatrix): HeadHitArea {
  const { leftEar, rightEar } = restingEars(character);
  const head = worn ? new DOMMatrix() : null;
  if (head) {
    const a = toBear.transformPoint({ x: frame.lx, y: frame.ly });
    const b = toBear.transformPoint({ x: frame.rx, y: frame.ry });
    const angle = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(rightEar.y - leftEar.y, rightEar.x - leftEar.x);
    const span = Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(rightEar.x - leftEar.x, rightEar.y - leftEar.y);
    head.translateSelf((a.x + b.x) / 2, (a.y + b.y) / 2).rotateSelf(angle * 180 / Math.PI)
      .scaleSelf(worn === EARPODS_MODEL_ID ? span : 1)
      .translateSelf(-(leftEar.x + rightEar.x) / 2, -(leftEar.y + rightEar.y) / 2);
  }
  drawWithHeadphones(ctx, character, worn, head, toScene, frame.draw, frame.drawOverEarPods);
  return { path: frame.hit, transform: toScene };
}
