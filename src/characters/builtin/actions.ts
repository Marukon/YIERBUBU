import { cheekKissDurationMs } from '../../cheekKissMotion';
import { headStackDurationMs } from '../../headStackMotion';
import { exitMs } from '../../sceneTiming';
import type { ActionRegistration, Handoff, Trigger } from '../types';
import { BUILTIN_MEMBER_BUBU, BUILTIN_MEMBER_YIER } from './catalog';

// Pure timing constants matching the builtin Canvas animations (DOM-free so
// settings, menus, and Node tests can inspect builtin capabilities cleanly).
export const BUILTIN_TIMINGS = Object.freeze({
  entranceMs: 3_000,
  exitMs,
  handoffMs: 4_720,
  idleDelayMs: 2 * 60_000,
  deepSleepIdleMs: 8 * 60_000,
  shortIdleMinMs: 25_000,
  shortIdleMaxMs: 45_000,
  shortIdleTriggerChance: 0.5,
  shortIdleCooldownMs: 3 * 60_000,
  teaDurationMs: 1_250 + 5_350,
  bobaDurationMs: 1_150 + 1_080 * 5,
  colaDurationMs: 1_100 + 1_440 * 4,
  noodleDurationMs: 7_800,
  drumstickDurationMs: 7_200,
  cookieDurationMs: 1_450 + 320 * 14,
  cheekRubDurationMs: 740 + 840 * 3,
  headStackDurationMs,
  nuzzleDurationMs: 4_500,
  cheekKissDurationMs,
  stretchDurationMs: 5_160,
  whistleDurationMs: 5_200,
  makeupDurationMs: 3_560,
  nosePickDurationMs: 3_760,
  aiThinkDurationMs: 480 + 90 * 38 + 460,
  aiTypeDurationMs: 2_460,
  aiRaiseDurationMs: 1_820,
  aiCelebrateDurationMs: 220 + 80 * 12 * 2 + 260,
  aiCrazyDurationMs: 1_775,
});

const randomTrigger = (weight: number) =>
  Object.freeze({
    type: 'random' as const,
    intervalMs: BUILTIN_TIMINGS.shortIdleMinMs,
    chance: BUILTIN_TIMINGS.shortIdleTriggerChance,
    weight,
    cooldownMs: BUILTIN_TIMINGS.shortIdleCooldownMs,
  });

type DurationId<Key> = Key extends `${infer Id}DurationMs` ? Id : never;

function menuAction(
  id: DurationId<keyof typeof BUILTIN_TIMINGS>,
  label: string,
  { weight = 2, locked = false, reminder }: {
    weight?: number;
    locked?: boolean;
    reminder?: 'start' | 'acknowledge';
  } = {},
): ActionRegistration {
  const triggers: Trigger[] = [Object.freeze({ type: 'menu', label })];
  if (weight > 0) triggers.push(randomTrigger(weight));
  if (reminder) triggers.push(Object.freeze({ type: 'restReminder', phase: reminder }));
  return Object.freeze({
    id,
    label,
    ...(locked && { interruptible: false }),
    triggers: Object.freeze(triggers),
    behavior: Object.freeze({ kind: 'builtin', handler: id, durationMs: BUILTIN_TIMINGS[`${id}DurationMs`] }),
  });
}

const BUILTIN_SHARED_ACTIONS: readonly ActionRegistration[] = Object.freeze([
  Object.freeze({
    id: 'cheekPinch',
    label: '捏脸',
    triggers: Object.freeze([Object.freeze({ type: 'pointer' as const, area: 'cheek', gesture: 'drag' as const })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'cheekPinch' }),
  }),
  Object.freeze({
    id: 'headRub',
    label: '揉头',
    triggers: Object.freeze([Object.freeze({ type: 'pointer' as const, area: 'head', gesture: 'drag' as const })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'headRub' }),
  }),
  menuAction('tea', '喝热茶'),
  menuAction('boba', '喝珍珠奶茶'),
  menuAction('cola', '喝可乐'),
  menuAction('noodle', '吃泡面', { weight: 0 }),
  menuAction('drumstick', '吃鸡腿', { weight: 0 }),
  menuAction('cookie', '吃饼干'),
  menuAction('headStack', '叠叠乐', { locked: true }),
  menuAction('cheekRub', '揉脸', { reminder: 'start' }),
  menuAction('stretch', '伸懒腰', { reminder: 'acknowledge' }),
  menuAction('whistle', '吹口哨', { weight: 1 }),
  menuAction('aiThink', '托腮思考', { weight: 0 }),
  menuAction('aiType', '专注敲键', { weight: 0 }),
  menuAction('aiRaise', '举爪提醒', { weight: 0 }),
  menuAction('aiCelebrate', '开心庆祝', { weight: 0 }),
  menuAction('aiCrazy', '懊恼抓狂', { weight: 0 }),
  Object.freeze({
    id: 'fishing',
    label: '摸鱼',
    triggers: Object.freeze([Object.freeze({ type: 'idle' as const, afterMs: BUILTIN_TIMINGS.idleDelayMs, priority: 1, loop: true })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'fishing' }),
  }),
  Object.freeze({
    id: 'phone',
    label: '偷偷玩手机',
    triggers: Object.freeze([Object.freeze({ type: 'idle' as const, afterMs: BUILTIN_TIMINGS.idleDelayMs, priority: 1, loop: true })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'phone' }),
  }),
  Object.freeze({
    id: 'sleep',
    label: '打瞌睡',
    triggers: Object.freeze([Object.freeze({ type: 'idle' as const, afterMs: BUILTIN_TIMINGS.deepSleepIdleMs, priority: 2, loop: true })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'sleep' }),
  }),
  Object.freeze({
    id: 'entrance',
    label: '粗现',
    triggers: Object.freeze([Object.freeze({ type: 'entrance' as const })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'entrance', durationMs: BUILTIN_TIMINGS.entranceMs }),
  }),
  Object.freeze({
    id: 'exit',
    label: '蹬桌下班',
    triggers: Object.freeze([Object.freeze({ type: 'exit' as const })]),
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'exit', durationMs: BUILTIN_TIMINGS.exitMs }),
  }),
]);

export const BUILTIN_YIER_ACTIONS: readonly ActionRegistration[] = Object.freeze([
  ...BUILTIN_SHARED_ACTIONS,
  menuAction('cheekKiss', '亲亲', { locked: true }),
  menuAction('makeup', '补妆'),
]);

export const BUILTIN_BUBU_ACTIONS: readonly ActionRegistration[] = Object.freeze([
  ...BUILTIN_SHARED_ACTIONS,
  menuAction('nuzzle', '贴贴', { locked: true }),
  menuAction('nosePick', '抠鼻屎'),
]);

export const BUILTIN_HANDOFFS: readonly Handoff[] = Object.freeze([
  Object.freeze({
    from: BUILTIN_MEMBER_YIER,
    to: BUILTIN_MEMBER_BUBU,
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'characterSwitch', durationMs: BUILTIN_TIMINGS.handoffMs }),
  }),
  Object.freeze({
    from: BUILTIN_MEMBER_BUBU,
    to: BUILTIN_MEMBER_YIER,
    behavior: Object.freeze({ kind: 'builtin' as const, handler: 'characterSwitch', durationMs: BUILTIN_TIMINGS.handoffMs }),
  }),
]);
