import type { WornHeadphones } from './accessories';
import type { Character, HeadHitArea, Workstation } from './bearScene';
import type { MemberFrame } from './characters/types';

// Keep the saved IDs stable. Missing paired animations defer to the original
// event's single action instead of starting another idle or blocking a prompt.
const fallback = {
  aiThink: 'tea',
  aiType: 'boba',
  aiRaise: 'whistle',
  aiCelebrate: 'cola',
  aiCrazy: 'cheekRub',
  teamCode: null,
  teamReview: null,
  teamHighFive: null,
} as const;

export type AiAction = keyof typeof fallback;
export interface AiDeskPose { kind: AiAction; elapsedMs: number }

export interface AiAnimation {
  readonly durationMs: number;
  readonly nextFrameIn?: (elapsedMs: number) => number;
  readonly description: string;
  draw(ctx: CanvasRenderingContext2D, pose: AiDeskPose, character: Character,
    workstation: Workstation, worn: WornHeadphones, frame: MemberFrame): HeadHitArea | null;
}

// Keep aiMotion.ts free of Canvas/DOM globals so Node-side checks can import it directly.
// Built-in artwork registers into this table from src/characters/builtin/runtime.ts before main.ts reads it.
const registry: Partial<Record<AiAction, AiAnimation>> = {};
export const aiAnimations: Readonly<Partial<Record<AiAction, AiAnimation>>> = registry;

export function registerAiAnimations(entries: Partial<Record<AiAction, AiAnimation>>): void {
  Object.assign(registry, entries);
}

export function isAiAction(kind: string): kind is AiAction {
  return Object.prototype.hasOwnProperty.call(fallback, kind);
}

export function isTeamAction(kind: string): boolean {
  return isAiAction(kind) && fallback[kind] === null;
}

export function resolveAiAction(kind: AiAction, animations = aiAnimations) {
  return animations[kind] ? kind : fallback[kind];
}
