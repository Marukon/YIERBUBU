import type { WornHeadphones } from './accessories';
import { celebrateDurationMs, celebrateNextFrameIn, drawCelebrate } from './aiCelebrate';
import { crazyDurationMs, crazyNextFrameIn, drawCrazy } from './aiCrazy';
import type { AiAction, AiAnimation } from './aiMotion';
import { drawRaise, raiseDurationMs, raiseNextFrameIn } from './aiRaise';
import { drawThinking, thinkingDurationMs, thinkingNextFrameIn } from './aiThink';
import {
  drawBearScene, drawSceneChair, drawWorkstation,
  type Character, type HeadHitArea, type PawMotion, type Workstation,
} from './bearScene';
import type { MemberFrame } from './characters/types';
import { bell, clamp, mix, plateau, smoothStep } from './drawUtils';
import { keyForCode, keyPoint, typingShiftFor, type KeyPlacement } from './keyboard';

type Ctx = CanvasRenderingContext2D;

function drawResting(
  ctx: Ctx, character: Character, workstation: Workstation, worn: WornHeadphones, frame: MemberFrame,
): HeadHitArea | null {
  return drawBearScene(ctx, null, null, workstation, character, frame.facing, frame.headRub, null,
    undefined, 1, null, false, undefined, undefined, frame.cleanFrame ?? true, worn);
}

// aiType reuses the regular typing pose. Key depths stay local to the frame,
// so the animation never produces real input.
const typeDurationMs = 2460;
const NEAR_KEYS = ['KeyD', 'KeyF', 'KeyR', 'KeyS', 'KeyE', 'KeyD'] as const;
const FAR_KEYS = ['KeyJ', 'KeyI', 'KeyK', 'KeyU', 'KeyJ', 'KeyL'] as const;

function drawAiType(
  ctx: Ctx, elapsedMs: number, character: Character, workstation: Workstation, worn: WornHeadphones, frame: MemberFrame,
): HeadHitArea | null {
  const amount = plateau(elapsedMs, 0, 330, typeDurationMs - 390, typeDurationMs);
  if (amount <= 0) return drawResting(ctx, character, workstation, worn, frame);
  const { keyboardLayout: layout, devicesFacePet: reverse } = workstation;
  const bubu = character === '布布';
  const pressed = new Map<KeyPlacement, number>();

  function paw(left: boolean): PawMotion {
    const keys = left !== reverse ? NEAR_KEYS : FAR_KEYS;
    const start = 370 + (left !== bubu ? 0 : 142);
    const elapsed = elapsedMs - start;
    const step = clamp(Math.floor((elapsed + 142) / 284), 0, keys.length - 1);
    const phase = elapsed - step * 284;
    const key = keyForCode(keys[step], layout)!;
    const depth = bell(phase, -34, 0, 62);
    const strike = plateau(phase, -112, -34, 62, 132);
    const aim = keyPoint(key, depth, reverse, layout);
    if (step && phase < -35) {
      const from = keyPoint(keyForCode(keys[step - 1], layout)!, 0, reverse, layout);
      const travel = smoothStep((phase + 142) / 107);
      aim.x = mix(from.x, aim.x, travel);
      aim.y = mix(from.y, aim.y, travel);
    }
    if (depth > 0) pressed.set(key, depth);
    return { aim, swing: amount * (0.76 + 0.24 * strike), pressDepth: depth };
  }

  const left = paw(true);
  const right = paw(false);
  const gaze = { x: amount * (8 + 4 * Math.sin(elapsedMs / 145)), y: amount * 4 };
  return drawBearScene(
    ctx, left, right, { ...workstation, pressDepths: pressed }, character, frame.facing, frame.headRub, null,
    undefined, 1, null, false, gaze, { x: typingShiftFor(layout, reverse) * amount, y: 0 },
    frame.cleanFrame ?? true, worn,
  );
}

// The vector actions replace the bear between the chair and the desk.
// Both ends of the timeline fall back to the resting scene.
function vectorAction(
  durationMs: number,
  nextFrameIn: (elapsedMs: number) => number,
  description: string,
  drawBear: (ctx: Ctx, character: Character, elapsedMs: number, worn: WornHeadphones) => HeadHitArea,
): AiAnimation {
  return {
    durationMs,
    nextFrameIn,
    description,
    draw(ctx, { elapsedMs }, character, workstation, worn, frame) {
      if (elapsedMs <= 0 || elapsedMs >= durationMs) return drawResting(ctx, character, workstation, worn, frame);
      drawSceneChair(ctx, character);
      const hit = drawBear(ctx, character, elapsedMs, worn);
      drawWorkstation(ctx, workstation, character, 1);
      return hit;
    },
  };
}

// Built-in artwork for the five solo slots. Paired team scenes run via TeamSession.
export const builtinAiAnimations: Readonly<Partial<Record<AiAction, AiAnimation>>> = {
  aiThink: vectorAction(thinkingDurationMs, thinkingNextFrameIn, '正在托腮思考', drawThinking),
  aiType: {
    durationMs: typeDurationMs,
    nextFrameIn: ms => Math.min(1000 / 60, typeDurationMs - ms),
    description: '正在专注敲键',
    draw: (ctx, pose, character, workstation, worn, frame) =>
      drawAiType(ctx, pose.elapsedMs, character, workstation, worn, frame),
  },
  aiRaise: vectorAction(raiseDurationMs, raiseNextFrameIn, '正在举爪提醒', drawRaise),
  aiCelebrate: vectorAction(celebrateDurationMs, celebrateNextFrameIn, '正在开心庆祝', drawCelebrate),
  aiCrazy: vectorAction(crazyDurationMs, crazyNextFrameIn, '正在懊恼抓狂', drawCrazy),
};
