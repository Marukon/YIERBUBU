import type { LegacyCharacterName } from './characters/types';
import { smoothStep } from './drawUtils';

export interface MusicPose {
  amount: number;
  tilt: number;
  bob: number;
  lean: number;
  x: number;
  y: number;
  lid: number;
  notesAt: number;
}

const gate = (t: number, start: number, end: number, fade: number) =>
  smoothStep((t - start) / fade) * smoothStep((end - t) / fade);

const bodyDips = [[1.45, 1.66, .1], [3.37, 4.73, .17], [7.02, 7.24, .1], [10.6, 12.37, .19], [13.5, 13.7, .1]];
const yierEyes = [[1.04, 1.27, .11], [2.13, 4.31, .16], [6.33, 6.52, .09], [9.42, 11.74, .2], [12.47, 12.74, .13]];

function envelope(windows: number[][], t: number, amount: number, focus: number): number {
  let value = 0;
  for (const [start, end, fade] of windows) {
    value = Math.max(value, gate(t, start, end, fade) * (end - start > .5 ? focus : 1) * amount);
  }
  return value;
}
const notes = {
  一二: [.47, 1.78, 2.69, 4, 6.03, 8.46, 9.73, 11.04, 12.36],
  布布: [1.23, 3.12, 4.23, 6.7, 9.67, 10.83, 12.21],
};

// 100 BPM. Only expressions and accents repeat every six bars. Keep the beat
// running through track changes and input so the head never snaps to phase zero.
export function musicPose(character: LegacyCharacterName, seconds: number, amount: number,
  typing: number, mouse: number, rapid: number): MusicPose {
  const bubu = character === '布布';
  const beat = seconds / .6;
  const t = seconds % 14.4;
  const big = gate(t, 9.5, 13.48, .65);
  const strength = amount * (1 - Math.max(.58 * typing, .4 * mouse, .8 * rapid));
  const bodyPhase = Math.PI * (beat - .1) - .32 + .08 * Math.sin(seconds * 2);
  const phase = bubu ? bodyPhase : bodyPhase + .36;
  const groove = Math.sin(phase) * (.95 + .06 * Math.cos(phase * 2));
  const focus = 1 - Math.max(typing, mouse);
  const dip = envelope(bodyDips, t, amount, focus);
  const lid = bubu ? dip : envelope(yierEyes, t, amount, focus);
  const rock = strength * (bubu ? 3.5 : 5.45) * (1 + big * .29 + .1 * Math.sin(phase * .5));
  // Both bears stay at the same seat height, including while typing.
  const nod = (Math.cos(2 * Math.PI * (beat - .114)) + .23 * Math.cos(4 * Math.PI * (beat - .1))) * .82;
  const bounce = strength * 4.15 * (1 + .36 * big + .12 * Math.cos(bodyPhase));
  const rise = bounce * (nod - .04) - dip * 1.8;
  const y = strength * 1.55 * Math.cos(2 * Math.PI * (beat - .05)) + .73 * rise;
  return {
    amount, tilt: rock * groove + lid * (bubu ? -.45 : .9), bob: .27 * rise,
    lean: strength * (bubu ? 1.1 : 1.6) * Math.sin(phase + .36),
    x: strength * 2.6 * Math.sin(phase + .3),
    y,
    lid, notesAt: t,
  };
}

export class MusicMotion {
  private started = 0;
  private from = 0;
  private changed = 0;
  active = false;

  reset(): void {
    this.active = false;
    this.from = 0;
  }

  transitionDelay(playing: boolean, now: number): number {
    if (!playing) return 200;
    return this.amount(now) > 0 ? 0 : 800;
  }

  setActive(active: boolean, now: number): void {
    if (active === this.active) return;
    this.from = this.amount(now);
    if (active && !this.from) this.started = now;
    this.changed = now;
    this.active = active;
  }

  amount(now: number): number {
    const progress = smoothStep((now - this.changed) / (this.active ? 600 : 280));
    return this.active ? this.from + (1 - this.from) * progress : this.from * (1 - progress);
  }

  seconds(now: number): number {
    return Math.max(0, now - this.started) / 1000;
  }
}

export function drawMusicEye(ctx: CanvasRenderingContext2D, x: number, y: number, lid: number): void {
  const k = smoothStep(lid);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 14 - 10.45 * k;
  ctx.beginPath();
  ctx.moveTo(x - 7.25 * k, y + 1.4 * k);
  ctx.quadraticCurveTo(x, y - 5.5 * k, x + 7.25 * k, y + 1.4 * k);
  ctx.stroke();
  ctx.restore();
}

function createNotePaths() {
  const dot = new Path2D();
  dot.ellipse(-5, 0, 8.8, 6, -.45, 0, Math.PI * 2);
  const secondDot = new Path2D();
  secondDot.ellipse(16, -4, 8.8, 6, -.45, 0, Math.PI * 2);
  return {
    dot, secondDot,
    singleStem: new Path2D('M1 -2 V-29 C3 -22 15 -22 13 -13'),
    doubleStem: new Path2D('M1 -2 V-29 L22 -34 V-6'),
  };
}

let notePaths: ReturnType<typeof createNotePaths> | undefined;

export function drawMusicNotes(ctx: CanvasRenderingContext2D, character: LegacyCharacterName, pose: MusicPose): void {
  const bubu = character === '布布';
  const times = notes[character];
  for (let i = 0; i < times.length; i++) {
    const p = (pose.notesAt - times[i]) / 1.46;
    if (p <= 0 || p >= 1) continue;
    const glyph = notePaths ??= createNotePaths();
    const index = i + Number(bubu);
    const side = index % 2 ? 1 : -1;
    const paired = index % 3 === 1;
    const alpha = gate(p, 0, 1, .21);
    ctx.save();
    ctx.translate((side > 0 ? 536 : 88) + side * (33 * p + 10 * Math.sin(p * Math.PI * 2 - .6)), 134 - 82 * p);
    ctx.rotate(.22 * side + .24 * Math.sin(Math.PI * 2 * p));
    ctx.scale(.6 + .4 * alpha, .6 + .4 * alpha);
    ctx.globalAlpha *= alpha * pose.amount;
    ctx.fillStyle = ctx.strokeStyle = bubu ? (i % 2 ? '#689bc2' : '#469f9b') : (i % 2 ? '#a482ce' : '#ee8698');
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = 5.5;
    ctx.fill(glyph.dot);
    ctx.stroke(paired ? glyph.doubleStem : glyph.singleStem);
    if (paired) ctx.fill(glyph.secondDot);
    ctx.restore();
  }
}
