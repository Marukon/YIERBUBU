import { typingHover } from './bearScene';
import { mix, smoothStep } from './drawUtils';
import { isMainTypingKey, keyPoint, keyPosition, typingShiftFor, type Hand, type KeyboardLayout, type KeyPlacement } from './keyboard';
import { emptyMouseButtonDepths, mouseGripPoint, mouseHomeFor, type MouseButton } from './mouse';
import {
  approach, contactProgress, hoverHoldMs, hoverRate, keyPressSeconds, mouseButtonOrder, mouseReachSeconds,
  needsPaw, pressDepthAt, sideZoneShift, updateHand,
  type HandMotion, type HandTarget, type KeyMotion, type MouseButtonMotion,
} from './pawSolver';

const typingIdleDelayMs = 450;

// Own the two paws and the workstation they share. Input events update key and
// button motions. Each frame resolves hand ownership before choosing a pose.
export function createPawController(initialLayout: KeyboardLayout, scheduleMotion: () => void) {
  const depths = new Map<KeyPlacement, number>();
  let gazeKey: KeyPlacement | undefined;
  const mouse = { ...mouseHomeFor(initialLayout) };
  const workstation = {
    pressDepths: depths,
    mouse,
    mouseButtons: { ...emptyMouseButtonDepths },
    devicesFacePet: false,
    keyboardLayout: initialLayout,
  };
  const motions = new Map<KeyPlacement, KeyMotion>();
  const mouseButtons: Record<MouseButton, MouseButtonMotion> = {
    left: { held: false, progress: 0, completingTap: false },
    right: { held: false, progress: 0, completingTap: false },
    middle: { held: false, progress: 0, completingTap: false },
  };
  const left: HandMotion = { target: null, pose: null, from: null, travel: 1, keyDistance: 0 };
  const right: HandMotion = { ...left };
  let typingZone: 'main' | 'side' | null = null;
  let typingZoneUntil = -Infinity;
  let hoverHoldUntil = -Infinity;
  let typingIdleTimer: number | undefined;
  const typingOffset = { x: 0, y: 0 };
  const typingGaze = { x: 0, y: 0 };
  let typingReady = 0;
  let mouseSwing = 0;

  function hasHeldMouseButton(): boolean {
    return mouseButtons.left.held || mouseButtons.right.held || mouseButtons.middle.held;
  }

  function resetMouseButtons(immediate = false): void {
    for (const button of mouseButtonOrder) {
      const motion = mouseButtons[button];
      motion.held = false;
      motion.completingTap = false;
      if (immediate) {
        motion.progress = 0;
        workstation.mouseButtons[button] = 0;
      }
    }
  }

  function mouseTarget(active: boolean, typing: boolean, seconds: number, immediate: boolean): HandTarget | null {
    if (!active && left.target !== 'mouse') {
      mouseSwing = 0;
      return null;
    }
    // 只在切入握鼠的首帧衔接当前抬爪高度，避免过渡弧的下压量反过来拖慢进度。
    if (active && left.target !== 'mouse') mouseSwing = left.pose?.swing ?? 0;
    const duration = !active && typing ? keyPressSeconds : mouseReachSeconds;
    const step = immediate ? 1 : seconds / duration;
    mouseSwing = active ? Math.min(1, mouseSwing + step) : Math.max(0, mouseSwing - step);
    if (!mouseSwing) return null;

    const buttons = workstation.mouseButtons;
    return {
      id: 'mouse',
      pose: {
        aim: mouseGripPoint(mouse, workstation.devicesFacePet, buttons),
        swing: mouseSwing,
        pressDepth: Math.max(buttons.left, buttons.right, buttons.middle) * 0.25,
        mouseGrip: 1,
      },
    };
  }

  function keyTarget(side: Hand, motion: KeyMotion | null): HandTarget | null {
    const { devicesFacePet, keyboardLayout } = workstation;
    // 空闲爪保持稳定悬停，不再随另一只手的按键深度上下抖动；握鼠标时右爪随身体前倾搭在键盘后沿。
    const brace = side === 'right' && left.pose ? (left.pose.mouseGrip ?? 0) * left.pose.swing : 0;
    const hover = Math.max(0.78 * typingReady, 0.70 * brace);
    if (!motion) {
      if (!hover) return null;
      return { id: 'hover', pose: { aim: typingHover(side, typingOffset.x, brace), swing: hover, pressDepth: 0 } };
    }
    const depth = pressDepthAt(motion.progress);
    let aim: { x: number; y: number } = keyPoint(motion.key, depth, devicesFacePet, keyboardLayout);
    const swing = Math.min(1, motion.progress / contactProgress);
    // 抬爪时尽早给另一爪让位，落爪时提前对准键帽，避免连敲 G、H 时挤在一起。
    const travel = motion.holds > 0 || motion.completingTap ? hover : typingReady;
    if (swing < travel) {
      const home = typingHover(side, typingOffset.x, brace);
      const back = smoothStep(1 - swing / travel);
      aim = { x: mix(aim.x, home.x, back), y: mix(aim.y, home.y, back) };
    }
    return { id: motion.key, pose: { aim, swing: Math.max(swing, hover), pressDepth: depth } };
  }

  function updateTypingPose(
    leftKey: KeyMotion | null, rightKey: KeyMotion | null, mouseActive: boolean, gesturing: boolean, seconds: number, immediate: boolean,
  ): boolean {
    const { devicesFacePet, keyboardLayout } = workstation;
    let homeShift = 0;
    if (!mouseActive && !gesturing) {
      const now = performance.now();
      const activeZone: 'main' | 'side' | null =
        (rightKey && !isMainTypingKey(rightKey.key)) || (leftKey && !isMainTypingKey(leftKey.key)) ? 'side'
        : leftKey || rightKey ? 'main'
        : typingZoneUntil > now ? typingZone : null;
      // 主打字区与副键区（方向键/编辑区/小键盘）各固定一个坐姿中心，同区内单手或双手连续打字不再左右来回挪动。
      if (activeZone === 'main') {
        homeShift = typingShiftFor(keyboardLayout, devicesFacePet);
      } else if (activeZone === 'side') {
        homeShift = devicesFacePet ? -sideZoneShift : sideZoneShift;
      }
    }
    const goalX = homeShift * Math.min(1, typingReady * 2);
    const goalY = typingReady * 4.5;
    const gazePoint = gazeKey && keyPoint(gazeKey, 0, devicesFacePet, keyboardLayout);
    const lookX = gazePoint ? Math.max(-2, Math.min(20, (gazePoint.x - 170) / 15)) : 0;
    const gazeBlend = immediate ? 1 : 1 - Math.exp(-12 * seconds);
    typingGaze.x = approach(typingGaze.x, lookX, gazeBlend, 0.04);
    typingGaze.y = 2 * typingReady;
    const typingBlend = immediate ? 1 : 1 - Math.exp(-(motions.size ? 16 : 8) * seconds);
    typingOffset.x = approach(typingOffset.x, goalX, typingBlend, 0.05);
    typingOffset.y = approach(typingOffset.y, goalY, typingBlend, 0.05);
    return typingOffset.x !== goalX || typingOffset.y !== goalY || typingGaze.x !== lookX;
  }

  function updatePaws(seconds: number, immediate: boolean, mouseMovingRecently: boolean, gesturing: boolean): boolean {
    const mouseHeld = hasHeldMouseButton();
    const mouseActive = mouseHeld || mouseMovingRecently;
    for (const button of mouseButtonOrder) workstation.mouseButtons[button] = mouseButtons[button].progress;

    let leftKey: KeyMotion | null = null;
    let rightKey: KeyMotion | null = null;
    let activeKey: KeyPlacement | undefined;
    depths.clear();
    for (const [key, motion] of motions) {
      // 左右以画面为准。正在握/动鼠标时左爪留在鼠标上，由右爪接管按键，避免鼠标凭空移动或无法同时操作。
      if (mouseActive || keyPosition(key, workstation.devicesFacePet).hand === 'right') {
        rightKey = motion;
      } else if (needsPaw(motion) || left.target === key) {
        leftKey = motion;
      }
      if (motion.holds > 0 || motion.completingTap) activeKey = key;
      const depth = pressDepthAt(motion.progress);
      if (depth > 0) depths.set(key, depth);
    }
    // 松键回弹时保持原朝向，避免在连续敲键之间闪回左侧。
    if (activeKey || motions.size === 0) gazeKey = activeKey;

    const now = performance.now();
    const readyGoal = activeKey || (!mouseActive && hoverHoldUntil > now) ? 1 : 0;
    const rate = readyGoal ? hoverRate.raise : hoverRate.release;
    typingReady = approach(typingReady, readyGoal, immediate ? 1 : 1 - Math.exp(-rate * seconds), 0.008);

    // 先更新身体侧移再算两爪目标，消除空闲爪悬停坐标落后一帧产生的微抖。
    const bodyMoving = updateTypingPose(leftKey, rightKey, mouseActive, gesturing, seconds, immediate);
    let grip: HandTarget | null = null;
    if (leftKey) mouseSwing = 0;
    else grip = mouseTarget(mouseActive, !!rightKey, seconds, immediate);
    const mouseMoving = grip !== null && mouseSwing !== (mouseActive ? 1 : 0);
    // 右爪的支撑高度取决于本帧左爪的握鼠进度，先更新左爪。
    const leftMoving = updateHand(left, grip ?? keyTarget('left', leftKey), seconds);
    const rightMoving = updateHand(right, keyTarget('right', rightKey), seconds);
    return leftMoving || rightMoving || mouseMoving || bodyMoving || typingReady !== readyGoal;
  }

  function clearTypingIdle(): void {
    window.clearTimeout(typingIdleTimer);
    typingIdleTimer = undefined;
    typingZone = null;
    typingZoneUntil = -Infinity;
    hoverHoldUntil = -Infinity;
  }

  function nextTypingIdleAt(now: number): number {
    let next = Infinity;
    for (const deadline of [typingZoneUntil, hoverHoldUntil]) {
      if (deadline > now && deadline < next) next = deadline;
    }
    return next;
  }

  function noteHandKey(key: KeyPlacement, mouseMovingRecently: boolean): void {
    const now = performance.now();
    const mouseBusy = mouseMovingRecently || hasHeldMouseButton();
    if (!mouseBusy) {
      hoverHoldUntil = now + hoverHoldMs;
      typingZone = isMainTypingKey(key) ? 'main' : 'side';
      typingZoneUntil = now + typingIdleDelayMs;
    } else {
      hoverHoldUntil = -Infinity;
      typingZone = null;
      typingZoneUntil = -Infinity;
    }
    if (typingIdleTimer !== undefined) {
      window.clearTimeout(typingIdleTimer);
      typingIdleTimer = undefined;
    }
  }

  // Active frames already check the typing pose. Only wake a sleeping loop.
  function scheduleTypingIdle(): void {
    if (typingIdleTimer !== undefined) return;
    const now = performance.now();
    const next = nextTypingIdleAt(now);
    if (!Number.isFinite(next)) return;
    typingIdleTimer = window.setTimeout(() => {
      typingIdleTimer = undefined;
      scheduleMotion();
    }, Math.max(0, Math.ceil(next - now)));
  }

  function resetHands(): void {
    if (left.target === 'mouse') left.from = null;
    else updateHand(left, null, 0);
    updateHand(right, null, 0);
    clearTypingIdle();
  }

  return {
    workstation, motions, mouseButtons, left, right, typingGaze, typingOffset, depths,
    get typingReady() { return typingReady; },
    get mouseSwing() { return mouseSwing; },
    get facing() { return gazeKey ? keyPosition(gazeKey, workstation.devicesFacePet).facing : 'left' as const; },
    clearGaze() { gazeKey = undefined; },
    updatePaws, resetHands, hasHeldMouseButton, resetMouseButtons, clearTypingIdle, noteHandKey, scheduleTypingIdle,
  };
}
