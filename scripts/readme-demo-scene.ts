import { createBuiltinPackRuntime, preloadBuiltinArtwork } from '../src/characters/builtin/runtime';
import { keyForCode, keyPoint, keyPosition } from '../src/keyboard';
import { mouseHomeFor, mouseGripPoint, addMouseClickEffect, drawMouseClickEffects, type MouseClickEffect } from '../src/mouse';
import { deskIdlePoseAt, deskIdleExitPoseAt } from '../src/idleActions';
import { fishingEnterMs } from '../src/fishingChairMotion';
import { musicPose } from '../src/musicMotion';
import { drawRestReminderTitle, restReminderSceneOffset } from '../src/restReminder';
import { scene, smoothStep } from '../src/drawUtils';
import { drawExitingBear, drawExitForeground } from '../src/exit';
import { exitMotionAt } from '../src/exitMotion';
import { addCanvasKeyProjection, drawCanvasKeyProjections, type CanvasKeyProjection } from '../src/keyProjection';
import type { BuiltinCollaborationPose } from '../src/characters/builtin/collaboration';
import type { MemberFrame } from '../src/characters/types';

const width = 760;
const height = 584;
// Include the full chair entrance, two patting cycles and the natural return.
const fishingDemoMs = fishingEnterMs + 3600 + 1340;
// Milliseconds from the start of the mouse segment. Space out the clicks
// so each label has time to fade before the next button goes down.
const mouseClicks = [
  { at: 200, button: 'left' },
  { at: 1000, button: 'right' },
  { at: 1800, button: 'middle' },
] as const;
// Keep the camera fixed across phases. Jumps and the lowered reminder desk
// need the whole stage, while the spinning exit also needs room for ear tips.
const seated = { scale: .92, top: 86 };
const tall = { scale: .88, top: 107 };
const fullStage = { scale: .82, top: 107 };
const cards = [
  ['hero-yier-typing', '键鼠与触摸', 'INPUT & TOUCH', '#f8e1df', seated],
  ['hero-character-switch', '双角色交班', 'CHARACTER HANDOFF', '#e5e3fa', fullStage],
  ['demo-entrance-exit', '开工与下班', 'ENTRANCE & EXIT', '#f8e8d0', { ...fullStage, top: 115 }],
  ['demo-idle-fishing-phone', '摸鱼与手机', 'LONG IDLE', '#dceee9', tall],
  ['demo-idle-drinks', '茶歇小动作', 'IDLE BREAKS', '#f5e1e7', tall],
  ['demo-eat-snacks', '随时来点吃的', 'SNACK TIME', '#f8e8d0', seated],
  ['demo-sleep-settings', '趴桌打盹', 'SLEEP & WAKE', '#e5e3fa', seated],
  ['demo-rest-mouse', '休息与鼠标', 'REMINDERS & MOUSE', '#dceee9', fullStage],
  ['demo-music', '戴耳机听歌', 'MUSIC MOTION', '#e5e3fa', tall],
  ['demo-team', '双人协作', 'TEAM WORKFLOW', '#f8e1df', seated],
] as const;

export async function initialize() {
  await preloadBuiltinArtwork();
  await document.fonts.ready;
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function frameCard(ctx: CanvasRenderingContext2D, index: number, phase: string) {
  const [, title, english, tint] = cards[index];
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#fffaf2';
  ctx.fillRect(0, 0, width, height);
  const wash = ctx.createLinearGradient(0, 0, width, height);
  wash.addColorStop(0, '#fffaf2');
  wash.addColorStop(1, tint);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  rounded(ctx, 16, 16, width - 32, height - 32, 25);
  ctx.clip();
  ctx.strokeStyle = '#6a4b3820';
  ctx.lineWidth = 1;
  for (let x = 20; x < width; x += 28) {
    ctx.beginPath(); ctx.moveTo(x, 100); ctx.lineTo(x, height - 58); ctx.stroke();
  }
  for (let y = 104; y < height - 58; y += 28) {
    ctx.beginPath(); ctx.moveTo(18, y); ctx.lineTo(width - 18, y); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#85645355';
  ctx.lineWidth = 1.5;
  rounded(ctx, 16, 16, width - 32, height - 32, 25); ctx.stroke();
  ctx.fillStyle = '#52392e';
  ctx.textBaseline = 'middle';
  ctx.font = '700 29px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText(title, 38, 51);
  ctx.font = '600 12px "Segoe UI", sans-serif';
  ctx.fillStyle = '#765747';
  ctx.fillText(english, 40, 80);
  ctx.fillStyle = '#563d32';
  rounded(ctx, 646, 32, 76, 34, 17); ctx.fill();
  ctx.fillStyle = '#fffaf2';
  ctx.textAlign = 'center';
  ctx.font = '700 13px "Segoe UI", sans-serif';
  ctx.fillText(String(index + 1).padStart(2, '0') + ' / 10', 684, 49);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#694c3c';
  ctx.font = '600 13px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('YIERBUBU  /  ' + phase, 40, height - 36);
  ctx.textAlign = 'right';
  ctx.font = '500 11px "Segoe UI", sans-serif';
  ctx.fillText('CANVAS MOTION STUDY', width - 40, height - 36);
  ctx.textAlign = 'left';
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  canvas.width = width;
  canvas.height = height;
  const runtime = createBuiltinPackRuntime();
  const devicesFacePet = true;
  const home = mouseHomeFor('87');
  const mouseAt = (ms: number) => ({ x: home.x - 10 * Math.sin(ms / 220), y: home.y - 7 * Math.cos(ms / 180) });
  const baseDesk = () => ({
    mouse: { ...home }, keyboardLayout: '87' as const, devicesFacePet,
    pressDepths: new Map(),
  });
  const baseFrame = (memberId = 'yier'): MemberFrame => ({
    memberId, nowMs: 0, facing: 'left', workstation: baseDesk(),
    leftPaw: null, rightPaw: null, headRub: { x: 0, y: 0, amount: 0 }, sweat: null,
    // The live desk cache assumes an empty canvas with no horizontal offset.
    cleanFrame: false,
  });
  const projections: CanvasKeyProjection[] = [];
  let previousEvent = -1;
  let previousCard = -1;
  function render(index: number, t: number, duration: number) {
    if (previousCard !== index || t === 0) {
      projections.splice(0);
      previousEvent = -1;
      previousCard = index;
    }
    let frame = baseFrame();
    let phase = '';
    let restTitle = false;
    const clickEffects: MouseClickEffect[] = [];
    let typing = false;
    const segment = (n: number) => Math.min(n - 1, Math.floor(t / duration * n));
    const local = (n: number) => (t / duration * n % 1) * 2400;
    switch (index) {
      case 0: {
        const part = segment(3);
        if (part === 0) {
          typing = true; phase = '实时敲键 · 按键投影';
        } else if (part === 1) {
          phase = '左键拖动 · 揉头';
          frame = { ...frame, headRub: { x: 15 * Math.sin(t / 130), y: 5 * Math.cos(t / 130), amount: 1 } };
        } else {
          phase = '左键拖动 · 捏脸';
          frame = { ...frame, cheekPinch: { x: 18 + 8 * Math.sin(t / 170), y: 5 * Math.cos(t / 170), amount: Math.min(1, local(3) / 350), returning: false } };
        }
        break;
      }
      case 1: {
        const reverse = t >= duration / 2;
        const elapsed = (t % (duration / 2)) / (duration / 2) * 4720;
        phase = reverse ? '布布 → 一二' : '一二 → 布布';
        frame = { ...baseFrame(reverse ? 'bubu' : 'yier'), transition: {
          kind: 'handoff', fromMemberId: reverse ? 'bubu' : 'yier',
          toMemberId: reverse ? 'yier' : 'bubu', elapsedMs: elapsed,
        } };
        break;
      }
      case 2: {
        const entering = t < duration / 2;
        phase = entering ? '启动 · 从键盘后出场' : '退出 · 蹬桌下班';
        frame = { ...frame, transition: { kind: entering ? 'entrance' : 'exit',
          elapsedMs: (t % (duration / 2)) / (duration / 2) * (entering ? 3000 : 2700) } };
        break;
      }
      case 3: {
        const phone = t >= fishingDemoMs;
        const elapsed = phone ? t - fishingDemoMs : t;
        phase = phone ? '左右放风 · 偷偷玩手机' : '转椅摸鱼';
        if (phone) {
          const pose = deskIdlePoseAt('phone', Math.min(elapsed, 5150), '布布');
          frame = { ...baseFrame('bubu'), deskIdle: pose && elapsed > 5150
            ? deskIdleExitPoseAt(pose, elapsed - 5150) : pose };
        } else {
          const exitMs = Math.max(0, elapsed - fishingEnterMs - 3600);
          const activeMs = elapsed - exitMs;
          frame = { ...frame, fishing: {
            amount: Math.min(1, activeMs / fishingEnterMs) * (1 - exitMs / 1340),
            elapsedMs: activeMs, exiting: exitMs > 0,
          } };
        }
        break;
      }
      case 4:
      case 5: {
        const kinds = index === 4 ? ['tea', 'boba', 'cola'] as const : ['noodle', 'drumstick', 'cookie'] as const;
        const labels = index === 4 ? ['喝热茶', '喝珍珠奶茶', '喝可乐'] : ['吃泡面', '吃鸡腿', '吃饼干'];
        const part = segment(3);
        const character = part === 1 ? '布布' : '一二';
        const elapsed = 400 + local(3) * 1.8;
        phase = labels[part];
        frame = { ...baseFrame(part === 1 ? 'bubu' : 'yier'), deskIdle: deskIdlePoseAt(kinds[part], elapsed, character) };
        break;
      }
      case 6: {
        const wake = t > duration * .78;
        phase = wake ? '键鼠唤醒' : '深度待机 · 趴桌打盹';
        frame = wake ? baseFrame('bubu') : {
          ...baseFrame('bubu'), deskIdle: deskIdlePoseAt('sleep', 400 + t / duration * 5700, '布布'),
        };
        typing = wake;
        break;
      }
      case 7: {
        const part = segment(2);
        phase = part === 0 ? '休息时间到' : '鼠标三键 · 左右滑动';
        restTitle = part === 0;
        if (part === 1) {
          const mouse = mouseAt(t);
          const buttons = { left: 0, right: 0, middle: 0 };
          for (const { at, button } of mouseClicks) {
            const down = duration / 2 + at;
            if (t < down) break;
            if (t - down < 300) buttons[button] = .9;
            addMouseClickEffect(clickEffects, button, mouseAt(down), devicesFacePet, down);
          }
          frame = { ...frame, workstation: { ...baseDesk(), mouse, mouseButtons: buttons },
            leftPaw: { aim: mouseGripPoint(mouse, devicesFacePet, buttons), swing: 1, pressDepth: .2, mouseGrip: 1 } };
        } else {
          frame = { ...frame, sceneOffsetY: restReminderSceneOffset,
            deskIdle: deskIdlePoseAt('cheekRub', Math.max(0, t * 1.5), '一二') };
        }
        break;
      }
      case 8: {
        phase = '播放音乐 · 随节拍律动';
        const character = t < duration / 2 ? '一二' : '布布';
        frame = { ...baseFrame(character === '一二' ? 'yier' : 'bubu'),
          headphones: { kind: 'wearing', model: 'airpodsMax' },
          music: musicPose(character, t / 1000 + .4, 1, 0, 0, 0) };
        break;
      }
      case 9: {
        const p = t / duration;
        const teamPhase = p < .34 ? 'entering' : p < .60 ? 'working' : p < .78 ? 'reviewing' : 'highFive';
        const phaseElapsedMs = teamPhase === 'highFive' ? (p - .78) / .22 * 2400 : teamPhase === 'reviewing' ? (p - .60) / .18 * 2100 : t;
        phase = { entering: '伙伴入场', working: '并排敲键', reviewing: '协作思考', highFive: '击掌庆祝' }[teamPhase];
        const pose: BuiltinCollaborationPose = {
          liveActive: false, liveBlend: 0,
          snapshot: {
            guest: '布布', phase: teamPhase, elapsedMs: teamPhase === 'entering' ? p / .34 * 5070 : t,
            phaseElapsedMs, workAfterShowMs: t, frozenShowMs: 0, highFiveAtWorkMs: 1000,
            attentionElapsedMs: null, description: phase,
          },
        };
        frame = { ...frame, collaboration: { description: phase, holdUntil: 0, pose } };
        break;
      }
    }
    if (typing) {
      const codes = ['KeyF', 'KeyJ', 'KeyD', 'KeyK', 'KeyA', 'KeyL', 'KeyS', 'KeyH'];
      const beat = Math.floor(t / 160);
      const code = codes[beat % codes.length];
      const key = keyForCode(code, '87')!;
      const depth = Math.max(.1, 1 - (t % 160) / 160);
      const left = keyPosition(key, devicesFacePet).hand === 'left';
      const paw = { aim: keyPoint(key, depth, devicesFacePet, '87'), swing: 1, pressDepth: depth };
      frame = { ...frame, workstation: { ...baseDesk(), pressDepths: new Map([[key, depth]]) },
        leftPaw: left ? paw : null, rightPaw: left ? null : paw,
        facing: keyPosition(key, devicesFacePet).facing,
        gazeOffset: { x: left ? -8 : 8, y: 3 },
        sweat: index === 0 && t > 650 ? { elapsedMs: t, opacity: Math.min(1, (t - 650) / 250) } : null };
      if (beat !== previousEvent) {
        addCanvasKeyProjection(projections, key, runtime.deviceThemeFor(frame.memberId), devicesFacePet, '87');
        projections[projections.length - 1].startedAt = t - (t % 160);
        previousEvent = beat;
      }
    }
    frameCard(ctx, index, phase);
    ctx.save();
    const { scale, top } = cards[index][4];
    rounded(ctx, 22, 98, width - 44, height - 156, 14);
    ctx.clip();
    ctx.translate((width - scene.width * scale) / 2, top);
    ctx.scale(scale, scale);
    if (frame.transition?.kind === 'exit') {
      // The original poses from #16 onward are cropped to the desktop window.
      // Slide the last complete pose off the wider card, keeping the desk in place.
      const motion = exitMotionAt(frame.transition.elapsedMs);
      const desk = baseDesk();
      ctx.save();
      ctx.translate(scene.width * .75 * smoothStep((motion.rawFrame - 15) / 7), 0);
      drawExitingBear(ctx, { ...motion, rawFrame: Math.min(motion.rawFrame, 15) }, '一二', desk, 'framed');
      ctx.restore();
      drawExitForeground(ctx, motion, '一二', desk);
    } else {
      runtime.drawMember(ctx, { ...frame, nowMs: t });
    }
    if (typing) drawCanvasKeyProjections(ctx, projections, t);
    if (restTitle) drawRestReminderTitle(ctx, Math.max(1000, t), false);
    if (clickEffects.length) drawMouseClickEffects(ctx, clickEffects, true, t, scene.width);
    ctx.restore();
  }
  return { render, cards, dispose: () => runtime.dispose() };
}
