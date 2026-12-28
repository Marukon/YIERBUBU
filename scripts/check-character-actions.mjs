// Run with: node scripts/check-character-actions.mjs
// Verifies B3 (and V3a/V3b/V3d): action registry, zero/partial/mixed registration,
// simulated clock & fixed RNG for independent idle/random scheduling, animation
// independence (all 8 combinations + one-way handoff), stale event rejection,
// builtin member exclusivity/weights/hold deadlines, and runtime instance cache keys.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

async function loadTsModule(entryPoint) {
  const { outputFiles } = await build({
    entryPoints: [entryPoint],
    bundle: true,
    format: 'esm',
    write: false,
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}

const actionsMod = await loadTsModule('src/characters/actions.ts');
const runtimeMod = await loadTsModule('src/characters/runtime.ts');
const builtinActionsMod = await loadTsModule('src/characters/builtin/actions.ts');
const builtinCatalogMod = await loadTsModule('src/characters/builtin/catalog.ts');
const deviceThemeMod = await loadTsModule('src/characters/deviceTheme.ts');

const { ActionRegistry, summarizeMemberCapabilities } = actionsMod;
const { CharacterRuntimeHost, allocateRuntimeInstanceId } = runtimeMod;
const { BUILTIN_YIER_ACTIONS, BUILTIN_BUBU_ACTIONS, BUILTIN_HANDOFFS, BUILTIN_TIMINGS } = builtinActionsMod;
const { BUILTIN_PACK_ID, BUILTIN_MEMBER_YIER, BUILTIN_MEMBER_BUBU } = builtinCatalogMod;
const { WARM_DEVICE_THEME, COOL_DEVICE_THEME } = deviceThemeMod;

{
  const { nuzzlePoseAt } = await loadTsModule('src/nuzzleMotion.ts');
  const { nuzzleFrames, nuzzlePaths } = await loadTsModule('src/nuzzleFrames.ts');
  assert.equal(nuzzleFrames.length, 25);
  nuzzleFrames.forEach((layers, i) => {
    assert.equal(nuzzlePoseAt(600 + i * 90).frame, i);
    assert.equal(nuzzlePoseAt(689 + i * 90).frame, i);
    assert(layers.every(id => typeof nuzzlePaths[id] === 'string'));
    assert(layers[0] && layers[1]);
    assert.equal(layers.length, 5);
    assert.equal(Boolean(layers[4]), i >= 10 && i < 22);
  });
  assert.equal(nuzzlePoseAt(2850).frame, null);
  assert.equal(nuzzlePoseAt(1320).eyesClosed, true);
  assert.equal(nuzzlePoseAt(3040).eyesClosed, false);
  assert.equal(BUILTIN_TIMINGS.nuzzleDurationMs, 4500);
  assert.deepEqual(nuzzlePoseAt(BUILTIN_TIMINGS.nuzzleDurationMs), nuzzlePoseAt(0));
}

{
  const { cheekKissPoseAt } = await loadTsModule('src/cheekKissMotion.ts');
  const { cheekKissDurationMs } = BUILTIN_TIMINGS;
  const { kissFrames, kissPaths } = await loadTsModule('src/cheekKissFrames.ts');
  assert.equal(kissFrames.length, 19);
  const seatAtKiss = cheekKissPoseAt(1200).seatX;
  assert.equal(cheekKissPoseAt(0).seatX, 0);
  assert(seatAtKiss > 0);
  assert.equal(cheekKissPoseAt(810).seatX, seatAtKiss / 2);
  assert.equal(cheekKissPoseAt(3240).seatX, seatAtKiss);
  assert.equal(cheekKissPoseAt(3765).seatX, seatAtKiss / 2);
  assert.equal(cheekKissPoseAt(cheekKissDurationMs).seatX, 0);
  kissFrames.forEach((layers, i) => {
    assert.equal(cheekKissPoseAt(1200 + i * 90).frame, i);
    assert.equal(cheekKissPoseAt(1200 + i * 90).seatX, seatAtKiss);
    assert.equal(cheekKissPoseAt(1289 + i * 90).frame, i);
    assert.equal(layers.length, 7);
    assert(layers.every(id => typeof kissPaths[id] === 'string'));
    // 一二只保留脸和五官，肩膀以下由静止坐姿绘制。
    const face = kissPaths[layers[3]].split('M').slice(1);
    assert(face.length >= 4 && face.every(path => parseFloat(path.split(' ')[1]) < 188));
    assert.equal(Boolean(layers[6]), i >= 3 && i <= 13);
  });
  assert.equal(cheekKissDurationMs, 4410);
  assert.equal(cheekKissPoseAt(2910).frame, null);
  assert.equal(cheekKissPoseAt(3240).turn, 1);
  assert.equal(cheekKissPoseAt(3360).distance, 0);
  assert.equal(cheekKissPoseAt(4200).distance, 1);
  assert(cheekKissPoseAt(3600).distance > 0);
  assert.equal(cheekKissPoseAt(cheekKissDurationMs).distance, 1);
  assert.equal(cheekKissPoseAt(cheekKissDurationMs).settle, 0);
}

// Paired team motion keeps the typing interval, meets on the seventh pose of yes.gif and releases before idle.
{
  const { highFiveFrameMs, highFiveMs, highFivePoseAt, guestExitPoseAt, guestZoomStartMs, teamZoomTime } =
    await loadTsModule('src/entranceMotion.ts');
  assert.equal(BUILTIN_TIMINGS.entranceMs, 3000);
  assert.equal(highFiveMs, 1710);
  const at = frame => highFivePoseAt(frame * highFiveFrameMs);
  assert.equal(at(0).turn, 0);
  assert.equal(at(0).slide, 0);
  // The outer arm swings about the shoulder with the turn, before either arm lifts.
  for (let i = 1; i <= 34; i++) {
    assert(at(i / 10).turn > at((i - 1) / 10).turn);
    assert.equal(at(i / 10).raise, 0);
  }
  assert.equal(at(3.4).turn, 1);
  assert(at(2).slide > 0 && at(2).slide < 1);
  for (const frame of [5, 6, 9, 11, 14]) assert.equal(at(frame).slide, 1);
  assert.equal(at(5).raise, 1);
  assert.equal(at(5).contact, 0);
  for (const frame of [6, 7, 8, 9]) assert.equal(at(frame).contact, 1);
  assert.equal(at(9).release, 0);
  assert.equal(at(10).release, 1);
  assert.equal(at(11).contact, 0);
  assert.equal(at(6).flash, 1);
  assert.equal(at(8).flash, 0);
  // Return to both seats before the guest kicks off. Zoom only once the guest is out of frame.
  assert.equal(at(14).returning, false);
  assert.equal(at(16).behindDesk, true);
  for (let f = 15; f <= 19; f++) {
    assert(at(f).slide < at(f - 1).slide);
    assert(at(f).turn < at(f - 1).turn);
    assert.equal(at(f).raise + at(f).contact + at(f).lettering, 0);
  }
  const end = highFivePoseAt(highFiveMs);
  assert.equal(end.slide + end.turn + end.fold, 0);
  assert.equal(guestExitPoseAt(0).visible, true);
  assert.equal(guestExitPoseAt(0).motion.kick, 0);
  assert(guestExitPoseAt(1100).motion.kick > 0);
  let prev = 0;
  for (let t = 0; t <= BUILTIN_TIMINGS.exitMs; t += 10) {
    const { visible, zoom } = guestExitPoseAt(t);
    if (visible) assert.equal(zoom, 0);
    assert(zoom >= prev && zoom <= 1);
    prev = zoom;
  }
  assert.equal(prev, 1);

  // Scheduling jitter must not create a new keyboard text scale on every replay.
  assert.equal(guestExitPoseAt(guestZoomStartMs - 0.01).visible, true);
  assert.equal(guestExitPoseAt(guestZoomStartMs).visible, false);
  const scales = new Set();
  for (const duration of [550, BUILTIN_TIMINGS.exitMs - guestZoomStartMs]) {
    let previous = 0;
    for (let t = 0; t < duration; t += 0.25) {
      const sample = teamZoomTime(t, duration);
      assert(sample >= previous && sample <= duration);
      assert(Math.abs(sample - t) <= 4.25);
      scales.add((sample / duration).toFixed(6));
      previous = sample;
    }
    assert.equal(teamZoomTime(duration, duration), duration);
    assert.equal(teamZoomTime(duration + 1, duration), duration + 1);
  }
  assert(scales.size <= 101);
}

// Review duration stays an exact multiple of the seven-key typing beat and settles cleanly at both ends.
{
  const { reviewMs, reviewPoseAt, typingBeatMs } = await loadTsModule('src/entranceMotion.ts');
  assert.equal(reviewMs, 7 * typingBeatMs);
  for (const t of [0, reviewMs]) {
    const pose = reviewPoseAt(t);
    assert.equal(pose.amount + pose.chin + pose.brace + pose.blink, 0);
  }
  for (const t of [420, 620, 820, 1020, 1220, 1420]) {
    const pose = reviewPoseAt(t);
    assert.equal(pose.chin + pose.brace, 2);
    assert.equal(pose.blink, Number(t === 820));
  }
}

const { isAiAction, resolveAiAction, isTeamAction } = await loadTsModule('src/aiMotion.ts');
const hasOwn = Object.hasOwn;
try {
  Object.hasOwn = undefined;
  for (const id of ['sleep', 'stretch', 'toString', '__proto__']) assert.equal(isAiAction(id), false);
  for (const [id, fallback] of Object.entries({
    aiThink: 'tea', aiType: 'boba', aiRaise: 'whistle', aiCelebrate: 'cola', aiCrazy: 'cheekRub',
    teamCode: null, teamReview: null, teamHighFive: null,
  })) {
    assert.equal(isAiAction(id), true);
    assert.equal(isTeamAction(id), fallback === null);
    assert.equal(resolveAiAction(id, {}), fallback);
    const animation = { durationMs: 100, description: id, draw: () => null };
    assert.equal(resolveAiAction(id, { [id]: animation }), id);
    if (fallback) for (const actions of [BUILTIN_YIER_ACTIONS, BUILTIN_BUBU_ACTIONS]) {
      const action = actions.find(a => a.id === fallback);
      assert(action && action.interruptible !== false && action.triggers.some(t => t.type === 'menu'));
    }
  }
} finally {
  Object.hasOwn = hasOwn;
}

// Keep all 15 frames of 640 (including blink variations) and all six of 641.
const stack = await loadTsModule('src/headStackMotion.ts');
for (const [character, step, count, repeats] of [['一二', 80, 6, 6], ['布布', 90, 15, 2]]) {
  const at = t => stack.headStackPoseAt(character, t);
  const start = stack.stackStartMs(character);
  assert.equal(at(100).peek, 0);
  assert(at(100).grip > 0);
  assert.equal(at(500).grip, 1);
  assert.equal(at(500).peek, 1);
  const contact = start - 540 - stack.headphoneFlightMs;
  assert(at(contact).peek === 1 && at(contact).jump === 0);
  assert.equal(at(contact).swatMs, 0);
  assert.equal(at(start - 540).swatMs, stack.headphoneFlightMs);
  assert.equal(stack.headStackExitPoseAt(at(contact - 10), 50).swatMs, -60);
  assert.equal(stack.headStackExitPoseAt(at(contact + 10), 50).swatMs, 60);
  assert.equal(at(start - 1).frame, null);
  assert.equal(at(start).impactMs, -step);
  assert.equal(at(start + step).impactMs, 0);
  assert.equal(at(start + step * (1 + count)).impactMs, step * count);
  assert.equal(stack.headStackExitPoseAt(at(start), 100).impactMs, -step - 100);
  assert.equal(stack.headStackExitPoseAt(at(start + step), 100).impactMs, 100);
  assert.equal(at(start - 200).hearts.amount, 0);
  const arriving = at(start - 80);
  assert(arriving.hearts.amount > 0 && arriving.hearts.amount < 1);
  assert.equal(at(start).hearts.amount, 1);
  for (const from of [arriving, at(start + 2 * step), at(BUILTIN_TIMINGS.headStackDurationMs)]) {
    const half = stack.headStackExitPoseAt(from, 80).hearts;
    assert.equal(half.frame, from.hearts.frame);
    assert(half.amount > 0 && half.amount < from.hearts.amount);
    assert.equal(stack.headStackExitPoseAt(from, 200).hearts.amount, 0);
  }
  assert.equal(start + repeats * count * step, BUILTIN_TIMINGS.headStackDurationMs);
  for (let i = 0; i < count * repeats; i++) {
    const t = start + i * step;
    assert.equal(at(t).frame, i % count);
    assert.deepEqual(at(t).hearts, { frame: i % count, amount: 1 });
    assert.equal(at(t + step - 0.01).frame, i % count);
    assert.equal(stack.headStackNextBeatIn(character, t + 3), step - 3);
  }
  const end = at(BUILTIN_TIMINGS.headStackDurationMs);
  assert.equal(end.frame, count - 1);
  const grip = stack.headStackExitPoseAt(end, 600);
  assert.equal(grip.jump, 0);
  assert.equal(grip.grip, 1);
  assert.equal(grip.peek, 1);
  // Let go as soon as the return jump (none, half, or full) and grip release finish.
  for (const [t, duration] of [[250, 625], [500, 625], [start - 270, 890], [start + 2 * step, 1155],
    [BUILTIN_TIMINGS.headStackDurationMs, 1155]]) {
    const from = at(t);
    assert.deepEqual(stack.headStackExitPoseAt(from, 0), from);
    assert(stack.headStackExitPoseAt(from, duration - 1).grip > 0);
    assert.equal(stack.headStackExitPoseAt(from, duration), null);
  }
}

function makeMockRuntime(id, members, handoffs = undefined) {
  let disposed = 0;
  return {
    id,
    instanceId: allocateRuntimeInstanceId(),
    members,
    handoffs,
    deviceThemeFor(memberId) {
      return memberId === members[1].id ? COOL_DEVICE_THEME : WARM_DEVICE_THEME;
    },
    drawMember() {
      return [];
    },
    dispose() {
      disposed++;
    },
    get disposedCount() {
      return disposed;
    },
  };
}

function makeSeededRng(values) {
  let idx = 0;
  return () => {
    const v = values[idx % values.length];
    idx++;
    return v;
  };
}

// =============================================================================
// 1. Zero-registration pack (omitted actions & empty actions[])
// =============================================================================
{
  const zeroPack = makeMockRuntime('example.zero', [
    { id: 'leaf', name: '小叶' }, // actions omitted
    { id: 'bud', name: '小芽', actions: [] }, // explicit empty array
  ]);
  for (const memberId of ['leaf', 'bud']) {
    const reg = new ActionRegistry(zeroPack, memberId);
    assert.equal(reg.hasAnyPointerGesture(), false);
    assert.equal(reg.hasPointerArea('head'), false);
    assert.equal(reg.matchPointerGesture('head', 'drag'), undefined);
    assert.deepEqual(reg.menuActions(), []);
    assert.equal(reg.hasIdleActions(), false);
    assert.equal(reg.nextIdleDueAt(1000), Infinity);
    assert.equal(reg.pickIdleAction(999_999), undefined);
    assert.equal(reg.hasRandomActions(), false);
    assert.equal(reg.nextRandomCheckAt(1000, 1000), Infinity);
    assert.equal(reg.tryPickRandomAction(999_999, 0, () => 0), undefined);
    assert.equal(reg.restReminderStartAction(), undefined);
    assert.equal(reg.restReminderAcknowledgeAction(), undefined);
    assert.deepEqual(reg.planEntrance(), { animate: false, durationMs: 0, lockInput: false });
    assert.deepEqual(reg.planHandoff('leaf', 'bud'), { animate: false, durationMs: 0, lockInput: false });
    assert.deepEqual(reg.planExit(), { animate: false, durationMs: 0, lockInput: false });
  }
}

// =============================================================================
// 2. Partial registration & per-member isolation + stale event rejection (V3a)
// =============================================================================
{
  const partialPack = makeMockRuntime('example.partial', [
    {
      id: 'leaf',
      name: '小叶',
      actions: [
        {
          id: 'pet_head',
          label: '摸头',
          triggers: [{ type: 'pointer', area: 'head', gesture: 'drag' }],
          behavior: { bindings: [{ input: 'drag.dx', range: [-30, 30], target: 'head.rotationDeg', values: [-10, 10] }] },
        },
      ],
    },
    {
      id: 'bud',
      name: '小芽',
      actions: [
        {
          id: 'pinch',
          label: '捏脸',
          triggers: [{ type: 'pointer', area: 'cheek', gesture: 'drag' }],
          behavior: { bindings: [{ input: 'drag.dy', range: [-20, 20], target: 'cheek.scaleY', values: [0.9, 1.2] }] },
        },
        {
          id: 'rub_menu_only',
          label: '揉脸',
          triggers: [{ type: 'menu', label: '揉脸' }],
          behavior: { target: 'head.rotationDeg', keyframes: [[0, 0], [300, 8], [600, 0]] },
        },
      ],
    },
  ]);

  const reg = new ActionRegistry(partialPack, 'leaf');
  const leafVersion = reg.version;
  const leafRef = reg.ref;
  assert.equal(reg.hasAnyPointerGesture(), true);
  assert.equal(reg.matchPointerGesture('head', 'drag')?.id, 'pet_head');
  assert.equal(reg.matchPointerGesture('cheek', 'drag'), undefined);
  assert.deepEqual(reg.menuActions(), []);

  // Switch to bud: leaf gestures must vanish, old events must be rejected
  reg.bind(partialPack, 'bud');
  assert.equal(reg.isEventCurrent(leafVersion, leafRef), false);
  assert.equal(reg.isEventCurrent(reg.version, reg.ref), true);
  assert.equal(reg.matchPointerGesture('head', 'drag'), undefined);
  assert.equal(reg.matchPointerGesture('cheek', 'drag')?.id, 'pinch');
  assert.equal(reg.menuActions().length, 1);
  assert.equal(reg.menuActions()[0].id, 'rub_menu_only');
  // Menu-only rub must NOT automatically bind to pointer, idle, random, or rest reminder
  assert.equal(reg.hasIdleActions(), false);
  assert.equal(reg.hasRandomActions(), false);
  assert.equal(reg.restReminderStartAction(), undefined);
}

// =============================================================================
// 3. Animation independence: all 8 combinations + one-way handoff (V3b)
// =============================================================================
for (let mask = 0; mask < 8; mask++) {
  const hasEntrance = Boolean(mask & 1);
  const hasHandoff = Boolean(mask & 2);
  const hasExit = Boolean(mask & 4);
  const actions = [];
  if (hasEntrance) {
    actions.push({
      id: 'enter_anim',
      triggers: [{ type: 'entrance' }],
      behavior: { target: 'body.y', keyframes: [[0, 40], [450, 0]] },
    });
  }
  if (hasExit) {
    actions.push({
      id: 'exit_anim',
      triggers: [{ type: 'exit' }],
      behavior: { target: 'body.y', keyframes: [[0, 0], [500, 80]] },
    });
  }
  const handoffs = hasHandoff
    ? [{ from: 'a', to: 'b', behavior: { target: 'body.x', keyframes: [[0, 0], [600, 120]] } }]
    : [];
  const pack = makeMockRuntime(
    `example.combo${mask}`,
    [
      { id: 'a', name: 'A', actions },
      { id: 'b', name: 'B', actions },
    ],
    handoffs,
  );
  const reg = new ActionRegistry(pack, 'a');
  const ep = reg.planEntrance();
  const hp = reg.planHandoff('a', 'b');
  const hpRev = reg.planHandoff('b', 'a');
  const xp = reg.planExit();

  assert.equal(ep.animate, hasEntrance, `mask=${mask} entrance`);
  assert.equal(ep.durationMs, hasEntrance ? 450 : 0);
  assert.equal(ep.lockInput, false);

  assert.equal(hp.animate, hasHandoff, `mask=${mask} handoff a->b`);
  assert.equal(hp.durationMs, hasHandoff ? 600 : 0);

  // Reverse direction b->a was never registered; even when entrance & exit exist, must switch immediately!
  assert.equal(hpRev.animate, false, `mask=${mask} unregistered reverse handoff must be instant`);
  assert.equal(hpRev.durationMs, 0);
  assert.equal(hpRev.lockInput, false);

  assert.equal(xp.animate, hasExit, `mask=${mask} exit`);
  assert.equal(xp.durationMs, hasExit ? 500 : 0);
  assert.equal(xp.lockInput, hasExit);
}

// =============================================================================
// 4. Independent idle & random scheduling with simulated clock & fixed RNG (V3d)
// =============================================================================
{
  // 4a. Idle-only pack (no random actions)
  const idleOnlyPack = makeMockRuntime('example.idleonly', [
    {
      id: 'a',
      name: 'A',
      actions: [
        {
          id: 'sway',
          label: '晃尾巴',
          triggers: [{ type: 'idle', afterMs: 60_000, priority: 1, loop: true }],
          behavior: { target: 'tail.rotationDeg', keyframes: [[0, 0], [600, 15], [1200, 0]], loop: true },
        },
        {
          id: 'deep_nap',
          label: '深睡',
          triggers: [{ type: 'idle', afterMs: 180_000, priority: 3, loop: true }],
          behavior: { target: 'head.y', keyframes: [[0, 0], [800, 12]], loop: true },
        },
      ],
    },
    { id: 'b', name: 'B' },
  ]);
  const reg = new ActionRegistry(idleOnlyPack, 'a');
  assert.equal(reg.hasIdleActions(), true);
  assert.equal(reg.hasRandomActions(), false);
  assert.equal(reg.nextRandomCheckAt(0, 0), Infinity);
  assert.equal(reg.nextIdleDueAt(10_000), 70_000);
  assert.equal(reg.pickIdleAction(59_999), undefined);
  assert.equal(reg.pickIdleAction(60_000)?.action.id, 'sway');
  assert.equal(reg.pickIdleAction(180_000)?.action.id, 'deep_nap');
}

{
  // 4b. Random-only pack (no idle actions): interval, chance, weights, cooldown, member switch reset
  const randomOnlyPack = makeMockRuntime('example.randonly', [
    {
      id: 'a',
      name: 'A',
      actions: [
        {
          id: 'flick',
          label: '抖耳朵',
          triggers: [{ type: 'random', intervalMs: 15_000, chance: 0.5, weight: 1, cooldownMs: 45_000 }],
          behavior: { target: 'ear.rotationDeg', keyframes: [[0, 0], [80, -12], [160, 0]] },
        },
        {
          id: 'hop',
          label: '小跳',
          triggers: [{ type: 'random', intervalMs: 15_000, chance: 0.5, weight: 3, cooldownMs: 30_000 }],
          behavior: { target: 'body.y', keyframes: [[0, 0], [120, -10], [240, 0]] },
        },
      ],
    },
    { id: 'b', name: 'B' },
  ]);
  const reg = new ActionRegistry(randomOnlyPack, 'a');
  assert.equal(reg.hasIdleActions(), false);
  assert.equal(reg.nextIdleDueAt(0), Infinity);
  assert.equal(reg.hasRandomActions(), true);
  assert.equal(reg.nextRandomCheckAt(0, 0), 15_000);

  // Before interval: nothing due
  assert.equal(reg.tryPickRandomAction(14_999, 0, () => 0), undefined);

  // At t=15_000: both pass chance (< 0.5); weight draw 0.9 * (1+3)=3.6 -> picks 'hop' (weight 3)
  const firstPick = reg.tryPickRandomAction(15_000, 0, makeSeededRng([0.1, 0.2, 0.9]));
  assert.equal(firstPick?.action.id, 'hop');
  assert.equal(reg.nextRandomCheckAt(15_000, 0), 30_000);

  // At t=30_000: 'hop' is still on 30s cooldown (until 45_000), only 'flick' is eligible!
  const secondPick = reg.tryPickRandomAction(30_000, 0, makeSeededRng([0.1, 0.0]));
  assert.equal(secondPick?.action.id, 'flick');
  assert.equal(reg.nextRandomCheckAt(30_000, 0), 45_000);

  // At t=45_000: 'flick' is on 45s cooldown (until 75_000), 'hop' cooldown just expired!
  const thirdPick = reg.tryPickRandomAction(45_000, 0, makeSeededRng([0.2, 0.0]));
  assert.equal(thirdPick?.action.id, 'hop');
  assert.equal(reg.nextRandomCheckAt(45_000, 0), 75_000);

  // Chance miss returns undefined without applying cooldown
  const missPick = reg.tryPickRandomAction(75_000, 0, makeSeededRng([0.9, 0.9]));
  assert.equal(missPick, undefined);
  assert.equal(reg.nextRandomCheckAt(75_000, 0), 90_000);

  // Switching member clears cooldowns and random triggers
  reg.bind(randomOnlyPack, 'b');
  assert.equal(reg.hasRandomActions(), false);
  assert.equal(reg.tryPickRandomAction(90_000, 0, () => 0), undefined);
}

// =============================================================================
// 5. Builtin pack explicit registration, exclusivity, weights, hold deadlines & runtime lifecycle
// =============================================================================
{
  const builtin = makeMockRuntime(
    BUILTIN_PACK_ID,
    [
      { id: BUILTIN_MEMBER_YIER, name: '一二', actions: BUILTIN_YIER_ACTIONS },
      { id: BUILTIN_MEMBER_BUBU, name: '布布', actions: BUILTIN_BUBU_ACTIONS },
    ],
    BUILTIN_HANDOFFS,
  );
  const host = new CharacterRuntimeHost(builtin, 'yier');
  const reg = new ActionRegistry(builtin, 'yier');
  function checkRandomHeadStack(bubu = false) {
    const total = 19;
    assert.deepEqual(reg.index.menu.filter(m => m.action.interruptible === false).map(m => m.id),
      ['headStack', bubu ? 'nuzzle' : 'cheekKiss']);
    assert.equal(reg.index.random.reduce((s, r) => s + r.weight, 0), total);
    assert(reg.index.random.every(entry => entry.chance === 0.5));
    // Tea, boba, cola and cookie occupy the first eight slots. Head stack gets the next two.
    const pick = reg.pickWeightedRandomAction(() => 9 / total);
    assert.equal(pick.action.id, 'headStack');
    assert.equal(pick.weight, 2);
    assert.equal(pick.cooldownMs, BUILTIN_TIMINGS.shortIdleCooldownMs);
  }

  // Yier exclusivity: makeup YES, nosePick NO
  assert.equal(reg.hasAction('makeup'), true);
  assert.equal(reg.hasAction('nosePick'), false);
  assert.equal(reg.hasAction('nuzzle'), false);
  assert.equal(reg.findMenuAction('cheekKiss')?.label, '亲亲');
  assert.equal(reg.pickWeightedRandomAction(() => 16 / 19).action.id, 'cheekKiss');
  assert.equal(Boolean(reg.findMenuAction('makeup')), true);
  assert.equal(Boolean(reg.findMenuAction('nosePick')), false);
  const workIds = ['aiThink', 'aiType', 'aiRaise', 'aiCelebrate', 'aiCrazy'];
  assert.deepEqual(
    reg.menuActions().slice(-11).map(m => m.id),
    ['headStack', 'cheekRub', 'stretch', 'whistle', ...workIds, 'cheekKiss', 'makeup'],
  );
  checkRandomHeadStack();
  // Menu-only items must not be in random pool; cookie is in both menu and random pool
  assert.equal(Boolean(reg.findMenuAction('noodle')), true);
  assert.equal(Boolean(reg.findMenuAction('drumstick')), true);
  assert.equal(Boolean(reg.findMenuAction('cookie')), true);
  for (const id of workIds) {
    assert.equal(Boolean(reg.findMenuAction(id)), true, `Missing work menu action ${id}`);
    assert.equal(reg.index.random.some((r) => r.action.id === id), false, `Work action ${id} must not enter random pool`);
  }
  assert.equal(reg.index.random.some((r) => r.action.id === 'noodle' || r.action.id === 'drumstick'), false);
  assert.equal(reg.index.random.some((r) => r.action.id === 'cookie'), true);
  // Rest reminder & lifecycle
  assert.equal(reg.restReminderStartAction()?.id, 'cheekRub');
  assert.equal(reg.restReminderAcknowledgeAction()?.id, 'stretch');
  assert.equal(reg.planEntrance().durationMs, BUILTIN_TIMINGS.entranceMs);
  assert.equal(reg.planExit().durationMs, BUILTIN_TIMINGS.exitMs);
  assert.equal(reg.planHandoff('yier', 'bubu').durationMs, BUILTIN_TIMINGS.handoffMs);
  assert.equal(reg.planHandoff('bubu', 'yier').durationMs, BUILTIN_TIMINGS.handoffMs);

  // Switch to Bubu: nosePick YES, makeup NO
  host.selectMember('bubu');
  reg.bind(builtin, 'bubu');
  assert.equal(reg.hasAction('nosePick'), true);
  assert.equal(reg.hasAction('makeup'), false);
  assert.equal(reg.hasAction('cheekKiss'), false);
  assert.equal(reg.findMenuAction('nuzzle')?.label, '贴贴');
  assert.equal(reg.pickWeightedRandomAction(() => 16 / 19).action.id, 'nuzzle');
  checkRandomHeadStack(true);
  assert.equal(host.deviceTheme.id, 'cool');

  const caps = summarizeMemberCapabilities(builtin.members[1]);
  assert.deepEqual(
    caps.menuActions.slice(-11).map(m => m.id),
    ['headStack', 'cheekRub', 'stretch', 'whistle', ...workIds, 'nuzzle', 'nosePick'],
  );
  assert.equal(reg.findMenuAction('headStack')?.label, '叠叠乐');
  assert(!caps.menuActions.some((m) => m.id === 'makeup'));
  assert(caps.supportedTriggers.includes('pointer'));

  // Reloading same packId creates new instanceId -> invalidates cacheKey & disposes old runtime
  const r1 = makeMockRuntime('example.same', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  const r2 = makeMockRuntime('example.same', [{ id: 'a', name: 'A2' }, { id: 'b', name: 'B2' }]);
  const h = new CharacterRuntimeHost(r1, 'a');
  const key1 = h.cacheKey;
  h.activateRuntime(r2, 'a');
  assert.notEqual(h.cacheKey, key1, 'Reinstalling same packId must change cacheKey');
  assert.equal(r1.disposedCount, 1, 'Previous runtime must be disposed on swap');
}

console.log('PASS B3 action registry, zero/partial/mixed triggers, simulated clock/RNG, animation independence, and builtin parity');

const { TeamSequence, watchTeam } = await loadTsModule('src/aiTeam.ts');

function groupUpdate(active, kind, overrides) {
  return { enabled: true, active, workers: 0, pending: 0, kind, ...overrides };
}

for (const kind of ['command', 'typing', 'testing']) {
  const group = new TeamSequence();
  assert.equal(group.advance(groupUpdate(1, 'start'), 0), undefined);
  assert.equal(group.advance(groupUpdate(2, kind), 100), kind === 'testing' ? 'teamReview' : 'teamCode', kind);
  assert.equal(group.advance(groupUpdate(2, kind), 200000), undefined);
  const startup = new TeamSequence();
  assert.equal(startup.advance(groupUpdate(2), 0), undefined);
  assert.equal(startup.advance(groupUpdate(2, kind), 100), kind === 'testing' ? 'teamReview' : undefined);
}

for (const kind of ['failed', 'cancel', undefined, 'command']) {
  // Expiry may be delivered alone or together with an unrelated command.
  const group = new TeamSequence();
  const step = (active, kind) => group.advance(groupUpdate(active, kind), 0);
  assert.equal(step(2, 'start'), 'teamCode');
  step(1, kind);
  step(1);
  assert.equal(step(2, 'testing'), undefined);
  step(1, 'end');
  assert.equal(step(0, 'end'), 'skip');
  assert.equal(step(2, 'start'), 'teamCode');
}

{
  const canvas = new EventTarget();
  const accepted = new Set();
  const attempts = [];
  let pose;
  canvas.addEventListener('pet-ai-team-action', event => {
    attempts.push(event.detail);
    if (accepted.has(event.detail)) {
      pose = event.detail;
      event.preventDefault();
    }
  });
  canvas.addEventListener('pet-ai-team-stop', () => { pose = undefined; });
  watchTeam(canvas);
  const send = (...args) => canvas.dispatchEvent(new CustomEvent('pet-ai-group', {
    cancelable: true, detail: groupUpdate(...args),
  }));
  // No renderer. The host may still play the ordinary actions, including end.
  assert.equal(send(2, 'start'), true);
  assert.equal(send(2, 'testing'), true);
  send(1, 'end');
  assert.equal(send(0, 'end'), true);
  assert.deepEqual(attempts, ['teamCode', 'teamReview', 'teamHighFive']);
  // Partial registration. Only a successful handoff consumes a single action.
  accepted.add('teamCode');
  assert.equal(send(2, 'start'), false);
  send(2);
  assert.equal(pose, 'teamCode');
  assert.equal(send(2, 'testing'), true);
  assert.equal(pose, undefined);
  send(1, 'end');
  accepted.add('teamHighFive');
  assert.equal(send(0, 'end'), false);
  assert.equal(pose, 'teamHighFive');
  send(0, undefined, { enabled: false });
  assert.equal(pose, undefined);
  // Cooldowns apply only to accepted phases.
  assert.equal(send(2, 'start'), true);
  accepted.add('teamReview');
  assert.equal(send(2, 'testing'), false);
  send(2);
  assert.equal(pose, 'teamReview');
  send(2, 'attention', { pending: 1 });
  assert.equal(pose, 'teamReview', 'Approval is handled by the selected reaction, not a group stop');
  send(1, 'cancel');
  assert.equal(pose, undefined);
  assert.equal(send(0, 'end'), false);
  send(2, 'start', { enabled: false });
  assert.equal(send(0, 'end'), true);
}

// Rebinding the listener drops the previous member's cooldown and in-flight group.
{
  const canvas = new EventTarget();
  const accepted = [];
  canvas.addEventListener('pet-ai-team-action', event => {
    accepted.push(event.detail);
    event.preventDefault();
  });
  const send = kind => canvas.dispatchEvent(new CustomEvent('pet-ai-group', {
    detail: groupUpdate(2, kind), cancelable: true,
  }));
  const detach = watchTeam(canvas);
  assert.equal(send('start'), false);
  detach();
  assert.equal(send('testing'), true);
  const detachNext = watchTeam(canvas);
  assert.equal(send('start'), false);
  assert.deepEqual(accepted, ['teamCode', 'teamCode']);
  detachNext();
}

// Pack-owned playback only claims registered members and supported requests.
{
  const { startBuiltinCollaboration } = await loadTsModule('src/characters/builtin/collaboration.ts');
  const start = (member, id = 'teamCode') =>
    startBuiltinCollaboration(member, id, 100, (pose, at) => at + pose.elapsedMs + 50);
  assert.equal(start('unknown'), undefined);
  assert.equal(start('一二'), undefined);
  assert.equal(start('yier', 'teamReview'), undefined);
  assert.equal(start('bubu', 'unknown'), undefined);
  const yier = start('yier');
  const bubu = start('bubu');
  assert.equal(yier.advance(200, false, 0).holdUntil, 250);
  assert.equal(yier.advance(220, true, 220).pose.snapshot.guest, '布布');
  assert(yier.advance(240, false, 220).pose.liveBlend > 0);
  assert.equal(bubu.advance(240, false, 0).pose.liveBlend, 0);
  assert.equal(yier.request('tea', 250), false);
  assert.equal(yier.request('teamCode', 260), false);
  assert.equal(yier.request('teamHighFive', 5170), true);
  assert.equal(bubu.request('teamHighFive', 5170), true);
  // Guest Bubu meets on work frame 1 (70 ms), guest Yier on frame 2 (160 ms).
  assert.equal(yier.advance(5240, false, 0).pose.snapshot.phase, 'highFive');
  assert.equal(bubu.advance(5240, false, 0).pose.snapshot.phase, 'working');
  assert.equal(bubu.advance(5330, false, 0).pose.snapshot.phase, 'highFive');
  yier.stop(5340);
  assert(yier.isStopping && !bubu.isStopping);
  assert.equal(yier.advance(9000, false, 0), null);

  // Per-member collaboration capability on CharacterRuntimeHost (zero, partial, full).
  const zeroHost = new CharacterRuntimeHost(
    makeMockRuntime('example.nocolab', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]),
    'a',
  );
  assert.equal(zeroHost.canCollaborate, false);
  assert.equal(zeroHost.startCollaboration('teamCode', 0), undefined);

  const partialRuntime = {
    ...makeMockRuntime('example.partialcolab', [
      { id: 'a', name: 'A', collaboration: true },
      { id: 'b', name: 'B' },
    ]),
    startCollaboration(memberId, actionId, startedAt) {
      return actionId === 'teamCode' ? { memberId, actionId, startedAt } : undefined;
    },
  };
  const partialHost = new CharacterRuntimeHost(partialRuntime, 'a');
  assert.equal(partialHost.canCollaborate, true);
  assert.deepEqual(partialHost.startCollaboration('teamCode', 120), {
    memberId: 'a', actionId: 'teamCode', startedAt: 120,
  });
  assert.equal(partialHost.startCollaboration('teamReview', 120), undefined);
  partialHost.selectMember('b');
  assert.equal(partialHost.canCollaborate, false);
  assert.equal(partialHost.startCollaboration('teamCode', 150), undefined);

  const builtinCollabRuntime = {
    ...makeMockRuntime(BUILTIN_PACK_ID, [
      { id: BUILTIN_MEMBER_YIER, name: '一二', collaboration: true },
      { id: BUILTIN_MEMBER_BUBU, name: '布布', collaboration: true },
    ]),
    startCollaboration: (member, id, at) => startBuiltinCollaboration(member, id, at, () => 0),
  };
  const builtinHost = new CharacterRuntimeHost(builtinCollabRuntime, BUILTIN_MEMBER_YIER);
  assert.equal(builtinHost.canCollaborate, true);
  assert.equal(builtinHost.startCollaboration('teamCode', 0).advance(10, false, 0).pose.snapshot.guest, '布布');
  assert.equal(builtinHost.startCollaboration('partnerHelp', 0).advance(10, false, 0).pose.snapshot.guest, '布布');
  builtinHost.selectMember(BUILTIN_MEMBER_BUBU);
  assert.equal(builtinHost.canCollaborate, true);
  assert.equal(builtinHost.startCollaboration('teamCode', 0).advance(10, false, 0).pose.snapshot.guest, '一二');
  assert.equal(builtinHost.startCollaboration('partnerHelp', 0).advance(10, false, 0).pose.snapshot.guest, '一二');
}

// TeamSession: solo intro -> continuous working -> aligned review -> return to working -> highFive -> exiting, plus stops.
{
  const {
    TeamSession, manualHelpSchedule, teamWorkStartMs, reviewMs, highFiveMs, guestExitMs, abortShowMs, showEndMs, showFrameCount,
  } = await loadTsModule('src/teamMotion.ts');
  const { SHOW_ENTRANCE_FRAMES } = await loadTsModule('src/entranceShowData.ts');
  assert.equal(SHOW_ENTRANCE_FRAMES.length, showFrameCount);
  for (const guest of ['布布', '一二']) {
    const session = new TeamSession(guest, 1000);
    assert.equal(session.advance(1000).phase, 'entering');
    assert.equal(session.advance(1000 + teamWorkStartMs - 1).phase, 'entering');
    assert.equal(session.advance(1000 + teamWorkStartMs).phase, 'working');
    // Stays in working indefinitely until review, highFive, or stop.
    assert.equal(session.advance(1000 + teamWorkStartMs + 30000).phase, 'working');
    assert.equal(session.triggerReview(1000 + teamWorkStartMs + 30050), true);
    // Aligns to work#0 within one cycle, plays reviewMs, then seamlessly resumes working.
    const revSnap = session.advance(1000 + teamWorkStartMs + 30400);
    assert.equal(revSnap.phase, 'reviewing');
    assert.equal(session.advance(1000 + teamWorkStartMs + 30400 + reviewMs).phase, 'working');
    assert.equal(session.triggerHighFive(1000 + teamWorkStartMs + 35000), true);
    assert.equal(session.advance(1000 + teamWorkStartMs + 35400).phase, 'highFive');
    assert.equal(session.advance(1000 + teamWorkStartMs + 35400 + highFiveMs).phase, 'exiting');
    assert.equal(session.advance(1000 + teamWorkStartMs + 35400 + highFiveMs + guestExitMs), null);
  }
  // A high-five can be queued during entry or review, or wait for frame alignment.
  const queued = new TeamSession('布布', 0);
  assert.equal(queued.triggerHighFive(100), true);
  assert.equal(queued.isHighFivePendingOrPlaying, true);
  queued.advance(teamWorkStartMs);
  assert.equal(queued.isHighFivePendingOrPlaying, true);
  queued.stop(teamWorkStartMs + 10);
  assert.equal(queued.isHighFivePendingOrPlaying, false);
  const queuedInReview = new TeamSession('一二', 0);
  assert.equal(queuedInReview.triggerReview(100), true);
  assert.equal(queuedInReview.advance(teamWorkStartMs).phase, 'reviewing');
  assert.equal(queuedInReview.triggerHighFive(teamWorkStartMs + 100), true);
  assert.equal(queuedInReview.isHighFivePendingOrPlaying, true);
  assert.equal(queuedInReview.advance(teamWorkStartMs + reviewMs).phase, 'working');
  assert.equal(queuedInReview.isHighFivePendingOrPlaying, true);
  const hfSnap = queuedInReview.advance(teamWorkStartMs + reviewMs + 400);
  assert.equal(hfSnap.phase, 'highFive');
  assert.equal(queuedInReview.isHighFivePendingOrPlaying, true);
  assert.equal(queuedInReview.advance(teamWorkStartMs + reviewMs + 400 + highFiveMs).phase, 'exiting');
  assert.equal(queuedInReview.isHighFivePendingOrPlaying, false);
  assert.equal(queuedInReview.isStopping, true);
  // Early stop during show retracts via abortShow; stop during working plays guest kick-off exit.
  const early = new TeamSession('布布', 0);
  early.stop(showEndMs - 500);
  assert.equal(early.advance(showEndMs - 500).phase, 'abortShow');
  assert.equal(early.advance(showEndMs - 500 + abortShowMs), null);
  const mid = new TeamSession('一二', 0);
  mid.advance(teamWorkStartMs + 500);
  mid.stop(teamWorkStartMs + 500);
  assert.equal(mid.advance(teamWorkStartMs + 500).phase, 'exiting');
  assert.equal(mid.advance(teamWorkStartMs + 500 + guestExitMs), null);

  // Approval raises left host's paw in-place without ending teamCode or blocking teamHighFive.
  const { teamRaiseDurationMs } = await loadTsModule('src/teamMotion.ts');
  const appr = new TeamSession('布布', 0);
  appr.advance(teamWorkStartMs + 200);
  assert.equal(appr.triggerAttention(teamWorkStartMs + 200), true);
  assert.equal(appr.advance(teamWorkStartMs + 700).phase, 'working');
  assert.equal(appr.advance(teamWorkStartMs + 700).attentionElapsedMs, 500);
  assert.equal(appr.advance(teamWorkStartMs + 200 + teamRaiseDurationMs).attentionElapsedMs, null);
  assert.equal(appr.triggerHighFive(teamWorkStartMs + 3000), true);
  assert.equal(appr.advance(teamWorkStartMs + 3400).phase, 'highFive');

  // Manual partner help schedule: 90s total, teamReview at 40s/60s/80s, teamHighFive + exit at 90s;
  // manual stop skips teamHighFive cleanly.
  assert.deepEqual(manualHelpSchedule, { reviewStartMs: 40_000, reviewIntervalMs: 20_000, durationMs: 90_000 });
  for (const guest of ['布布', '一二']) {
    const manual = new TeamSession(guest, 1000, manualHelpSchedule);
    assert.equal(manual.advance(1000 + 39_999).phase, 'working');
    assert.equal(manual.advance(1000 + 40_400).phase, 'reviewing');
    assert.equal(manual.advance(1000 + 40_400 + reviewMs).phase, 'working');
    assert.equal(manual.advance(1000 + 59_999).phase, 'working');
    assert.equal(manual.advance(1000 + 60_400).phase, 'reviewing');
    assert.equal(manual.advance(1000 + 60_400 + reviewMs).phase, 'working');
    assert.equal(manual.advance(1000 + 79_999).phase, 'working');
    assert.equal(manual.advance(1000 + 80_400).phase, 'reviewing');
    assert.equal(manual.advance(1000 + 80_400 + reviewMs).phase, 'working');
    assert.equal(manual.advance(1000 + 89_999).phase, 'working');
    assert.equal(manual.advance(1000 + 90_400).phase, 'highFive');
    assert.equal(manual.isHighFivePendingOrPlaying, true);
    assert.equal(manual.advance(1000 + 90_400 + highFiveMs).phase, 'exiting');
    assert.equal(manual.advance(1000 + 90_400 + highFiveMs + guestExitMs), null);
  }
  const cancelled = new TeamSession('布布', 1000, manualHelpSchedule);
  assert.equal(cancelled.advance(1000 + 40_400).phase, 'reviewing');
  assert.equal(cancelled.advance(1000 + 50_000).phase, 'working');
  cancelled.stop(1000 + 50_000);
  assert.equal(cancelled.isStopping, true);
  assert.equal(cancelled.isHighFivePendingOrPlaying, false);
  assert.equal(cancelled.advance(1000 + 50_500).phase, 'exiting');
  assert.equal(cancelled.advance(1000 + 50_000 + guestExitMs), null);
}

// Cooldown on teamReview must not emit pet-ai-team-stop and kill an active teamCode;
// approvals do not synthesize a stop, cancel emits 'stop', and reactionsEnabled=false emits 'disabled'.
{
  const realNow = performance.now.bind(performance);
  let clock = 1_000_000;
  performance.now = () => clock;
  try {
    const canvas = new EventTarget();
    const stops = [];
    canvas.addEventListener('pet-ai-team-action', event => event.preventDefault());
    canvas.addEventListener('pet-ai-team-stop', event => stops.push(event.detail?.reason));
    watchTeam(canvas);
    const send = (...args) => canvas.dispatchEvent(new CustomEvent('pet-ai-group', {
      cancelable: true, detail: groupUpdate(...args),
    }));
    // Round 1: teamCode at t=0, teamReview late at t=120s, highFive at t=130s.
    assert.equal(send(2, 'start'), false);
    clock += 120_000;
    assert.equal(send(2, 'testing'), false);
    clock += 10_000;
    send(1, 'end');
    assert.equal(send(0, 'end'), false);
    assert.deepEqual(stops, []);
    // Round 2 at t=190s: teamCode is off cooldown (>180s), teamReview is still on cooldown (70s < 180s).
    clock += 60_000;
    assert.equal(send(2, 'start'), false);
    clock += 10_000;
    // teamReview is skipped by cooldown -> must NOT stop the running teamCode!
    assert.equal(send(2, 'testing'), true);
    assert.deepEqual(stops, []);
    // Approvals no longer synthesize a stop that races the selected action.
    send(2, 'attention', { pending: 1 });
    assert.deepEqual(stops, []);
    send(1, 'cancel');
    assert.deepEqual(stops, ['stop']);
    send(2, undefined, { enabled: false, reactionsEnabled: false });
    assert.deepEqual(stops, ['stop', 'disabled']);
  } finally {
    performance.now = realNow;
  }
}
console.log('PASS team phases, missing and partial renderers, cooldowns and interruptions');
