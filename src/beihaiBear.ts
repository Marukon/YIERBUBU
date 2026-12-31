import type { BeihaiBearColor } from './accessories';
import { clamp, clipAboveKeyboard } from './drawUtils';
import { beihaiBearLogo } from './beihaiBearLogo';

type Ctx = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
type Palette = typeof black;
const tau = 2 * Math.PI,
  pi = Math.PI;
const black = {
  ink: '#301e1c',
  seam: '#17171e',
  top: '#535860',
  mid: '#33373f',
  low: '#242730',
  lip: '#676d75',
  liner: '#20222a',
  pad: '#30313a',
  crease: '#181921',
  cloth: '#464954',
  grille: '#383c45',
  hole: '#14141b',
  bevel: '#787e86',
  lamp: '#2df516',
  light: '#a6ff78',
  well: '#16181f',
  cord: '#26262e',
  silver: '#828892',
  foam: '#25262e',
  foamTop: '#42434c',
};
const pink = {
  ink: '#48241c',
  seam: '#864951',
  top: '#ffdae3',
  mid: '#ffafc4',
  low: '#dc839b',
  lip: '#ffe5ed',
  liner: '#93969e',
  pad: '#b6bac2',
  crease: '#797e88',
  cloth: '#d7dbe1',
  grille: '#f7afc0',
  hole: '#ab6276',
  bevel: '#ffdae4',
  lamp: '#ffffff',
  light: '#ffffff',
  well: '#e087a6',
  cord: '#f49fb7',
  silver: '#ffe2ed',
  foam: '#d3cad2',
  foamTop: '#fff7f9',
};

function path(c: Ctx, d: Path2D, fill: Paint | null, border?: Paint, w = 1) {
  if (fill) {
    c.fillStyle = fill;
    c.fill(d);
  }
  if (border) {
    c.strokeStyle = border;
    c.lineWidth = w;
    c.stroke(d);
  }
  return d;
}
const stroke = (c: Ctx, d: Path2D, color: Paint, w: number) => path(c, d, null, color, w);

function ellipse(x: number, y: number, a: number, b: number, start = 0, end = tau) {
  const d = new Path2D();
  d.ellipse(x, y, a, b, 0, start, end);
  return d;
}

function box(x: number, y: number, w: number, h: number, r: number) {
  const d = new Path2D();
  d.roundRect(x, y, w, h, r);
  return d;
}

function shading(c: Ctx, x: number, y: number, X: number, Y: number, ...stops: string[]) {
  const g = c.createLinearGradient(x, y, X, Y);
  stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), v));
  return g;
}

function side(c: Ctx, sign: number) {
  c.save();
  c.scale(sign, 1);
}

// 左右猫耳共用轮廓，转头时只有侧面的厚度发生变化。
const earCover = new Path2D('M 24 9 C 47 -3 89 -18.7 100 -18.5 Q 105.8 -18.5 104.8 -10.8 Q 102 14 82 56 L 71 48 Q 51 23 24 9 Z');
const earRim = new Path2D('M 38 6 Q 72 -10 99 -15.5');
const earWell = new Path2D('M 33 10 Q 73 -7.4 99.5 -13 Q 98 5 81 43 Q 60 20 33 10 Z');
const earLight = new Path2D('M 44 7 Q 75 -5 97.6 -10.8 Q 94 11 84 32');
const earGlint = new Path2D('M 75 -4 Q 86 -7.5 97 -10.5');
const earPanel = new Path2D(
  'M 61 8.8 Q 59.8 7.6 61.9 6.6 Q 73 2 85 -.5 Q 87.7 -1 87 1.8 Q 84.3 13 80.5 21.7 Q 79.5 24.9 77.8 22.5 Q 70.6 14.6 61 8.8 Z',
);

function catEarBack(depth: number) {
  const back = new Path2D();
  back.moveTo(95, -18);
  back.quadraticCurveTo(105 + depth, -21, 105 + depth, -11);
  back.quadraticCurveTo(103 + depth, 15, 82 + depth, 53);
  back.lineTo(68, 46);
  back.closePath();
  return back;
}

function drawCatEar(c: Ctx, { p, yawSin, span, spread, band, paints }: HeadsetPose, sign: number) {
  side(c, sign);
  c.scale(span + spread * 0.085, 1);
  // 向上捏脸时只收起靠近窗口上沿的耳尖，另一侧继续贴住横梁。
  const pose = c.getTransform();
  const clearance = pose.f + pose.b * 94 - pose.d * 12;
  if (pose.d > 0 && clearance < 0) c.translate(0, -clearance / pose.d);
  c.translate(21.5, 3.35);
  c.scale(0.68, 0.68);
  const depth = sign * yawSin * 11;
  if (depth > 0 && band.back) path(c, band.back, p.low, p.ink, 3.9);
  c.translate(Math.min(0, depth), 0);
  path(c, earCover, paints.ear, p.ink, 4.15);
  stroke(c, earRim, p.lip, 1.2);
  path(c, earWell, p.well, p.seam, 1.25);
  stroke(c, earLight, p === pink ? '#b75e7d' : '#134b1e', 6.15);
  stroke(c, earLight, p.lamp, 3.8);
  stroke(c, earGlint, p.light, 0.78);
  path(c, earPanel, paints.panel, p === pink ? '#b75e7d' : p.seam, 1.35);
  c.restore();
}

function bandShape(c: Ctx, p: Palette, kitty: boolean, yawSin: number, span: number, spread: number, tilt: number) {
  const join = (87.2 + 9 * spread) * span + 34 * tilt;
  const half = 5.55 + 4.15 * Math.abs(yawSin);
  const R = join + half,
    I = join - half,
    top = -5.35 - spread;
  // 以两端和弧顶确定圆弧。内衬与高光共用这条弧线。
  function track(depth: number) {
    const x = R - (R - I) * depth,
      y = top + 17.55 * depth,
      rise = 66 + depth - y;
    const radius = (x * x + rise * rise) / (2 * rise);
    return { radius, cy: y + radius, limit: 2 * Math.atan2(rise, x) };
  }

  function draw(d: Path2D, depth: number, f = 1, reverse = false) {
    const a = track(depth),
      t = a.limit * f * (reverse ? -1 : 1);
    d.arc(0, a.cy, a.radius, -pi / 2 - t, -pi / 2 + t, reverse);
    return d;
  }

  function arch(depth: number, f = 1) {
    return draw(new Path2D(), depth, f);
  }

  function strip(a: number, b: number, f = 1) {
    const d = arch(a, f);
    draw(d, b, f, true);
    d.closePath();
    return d;
  }
  const seam = new Path2D();
  seam.moveTo(I - 10, 54);
  seam.lineTo(R + 4, 51.5);

  const plate = kitty ? new Path2D() : null;
  if (plate) {
    plate.moveTo(I - 11, 52.65);
    plate.lineTo(R, 50.4);
    plate.lineTo(R + 1, 56.5);
    plate.lineTo(I - 9, 58.3);
    plate.closePath();
  }
  const clip = kitty ? arch(0) : null;
  if (clip) {
    clip.lineTo(133, 66);
    clip.lineTo(133, -40);
    clip.lineTo(-133, -40);
    clip.lineTo(-133, 66);
    clip.closePath();
  }
  return {
    whole: strip(0, 1), wrap: strip(0.478, 1.025, 0.565),
    rim: arch(0.23, 0.94), light: arch(0.195, 0.41),
    liner: arch(0.88, 0.623), crease: arch(0.608, 0.51),
    clip, seam, plate,
    plateFill: kitty ? shading(c, I - 5, 53, R - 3, 55, p.low, p.silver, p.mid) : null,
    back: kitty && yawSin !== 0 ? catEarBack(Math.abs(yawSin) * 11) : null,
  };
}

function headband(c: Ctx, pose: HeadsetPose) {
  const { p, band } = pose;
  const { whole, wrap, clip, plate } = band;
  if (clip) {
    c.save();
    c.clip(clip);
    for (const sign of [-1, 1]) drawCatEar(c, pose, sign);
    c.restore();
  }
  path(c, whole, p.mid);
  c.save();
  c.clip(whole);
  stroke(c, band.rim, p === pink ? '#ffbfd1' : '#444851', 4.65);
  stroke(c, band.light, p === pink ? '#ffe5ee' : '#777f89', 1.38);
  path(c, wrap, p === pink ? '#b4b8c0' : '#292b33');
  c.save();
  c.clip(wrap);
  stroke(c, band.liner, p === pink ? '#90949d' : '#171920', 5.1);
  stroke(c, band.crease, p === pink ? '#c6cbd1' : '#373a42', 1.15);
  c.restore();
  stroke(c, wrap, p === pink ? '#553332' : '#141319', 1.45);
  for (const sign of [-1, 1]) {
    side(c, sign);
    stroke(c, band.seam, p.seam, 1.28);
    if (plate) path(c, plate, band.plateFill, p.seam, 1.05);
    c.restore();
  }
  c.restore();
  stroke(c, whole, p.ink, 3.08);
}

function cushionShape(c: Ctx, p: Palette, exposure: number, span: number) {
  const w = 7.85 + 20.2 * exposure,
    x = -7.65 * span;
  const a = x - w,
    b = x + w;
  const r = 1.75 + exposure * 12.6;
  const pad = new Path2D();
  pad.moveTo(x, -28.35);
  pad.bezierCurveTo(a + r, -28.35, a, -21.3, a, 0);
  pad.bezierCurveTo(a, 21.3, a + r, 28.35, x, 28.35);
  pad.bezierCurveTo(b - r, 28.35, b, 21, b, 0);
  pad.bezierCurveTo(b, -21, b - r, -28.35, x, -28.35);
  pad.closePath();
  const shade = new Path2D();
  shade.moveTo(a - 2, -2);
  shade.bezierCurveTo(a + 3, 18, x + 3, 31, b + 2, -2);
  shade.lineTo(b + 2, 32);
  shade.lineTo(a - 2, 32);
  shade.closePath();
  return {
    pad, shade, rim: ellipse(x, 0, w - 2.85, 25.2, 3.28, 4.42),
    fill: shading(c, x - 3, -26, x + 1, 27, p.cloth, p.pad, p.pad, p.liner),
    inner: exposure > 0.09 ? {
      crease: ellipse(-12.1 * span, 0, 15.5 * exposure, 18.7),
      hole: ellipse(-11.1 * span, 1, 13.7 * exposure, 16.45),
      edge: ellipse(-12 * span, 1, 14 * exposure, 16.75, pi * 1.36, pi * 1.95),
    } : null,
  };
}

function cushion(c: Ctx, { p, exposure, padShape }: HeadsetPose, near: boolean, shadow: number) {
  const { pad } = padShape;
  if (shadow > 0) {
    c.save();
    c.translate(-3.8, 2.1);
    c.globalAlpha *= shadow;
    path(c, pad, 'rgba(81,36,30,.145)');
    c.restore();
  }
  path(c, pad, padShape.fill);
  c.save();
  c.clip(pad);
  path(c, padShape.shade, p.liner);
  stroke(c, padShape.rim, p.cloth, 1.3);
  if (!near && padShape.inner) {
    c.globalAlpha *= clamp((exposure - 0.09) * 6);
    path(c, padShape.inner.crease, p.crease, p.liner, 1.28);
    path(c, padShape.inner.hole, p === pink ? '#565c65' : '#14151b');
    stroke(c, padShape.inner.edge, p === pink ? '#42454d' : p.seam, 1.22);
  }
  c.restore();
  stroke(c, pad, p.ink, 3.05);
}

// 先在离屏画布上绘制徽标，再逐级缩小，避免转头时斜侧的小图案闪烁。
const stamps = new Map<string, HTMLCanvasElement>();

function emblem(c: Ctx, p: Palette) {
  const tr = c.getTransform();
  const units = (a: number, b: number) =>
    Math.min(256, Math.max(12, 2 ** Math.ceil(Math.log2(19.84 * Math.hypot(a, b)))));
  const width = units(tr.a, tr.b),
    height = units(tr.c, tr.d);
  const key = (p === pink ? 'white' : 'green') + width + 'x' + height;
  let decal = stamps.get(key);
  if (!decal) {
    decal = document.createElement('canvas');
    decal.width = decal.height = 256;
    const ctx = decal.getContext('2d')!;
    ctx.scale(0.25, 0.25);
    ctx.fillStyle = p === pink ? '#ffffff' : '#1dff0d';
    ctx.fill(beihaiBearLogo, 'evenodd');
    while (decal.width > width || decal.height > height) {
      const next = document.createElement('canvas');
      next.width = Math.max(decal.width / 2, width);
      next.height = Math.max(decal.height / 2, height);
      next.getContext('2d')!.drawImage(decal, 0, 0, next.width, next.height);
      decal = next;
    }
    stamps.set(key, decal);
  }
  c.save();
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  c.drawImage(decal, -9.92, -9.92, 19.84, 19.84);
  c.globalAlpha *= 0.72;
  c.drawImage(decal, -9.92, -9.92, 19.84, 19.84);
  c.restore();
}

const reflection = new Path2D('M -13 -11 L 11 -13 Q 8 -5 -9 4 L -14 7 Z');
const dots = new Path2D();
for (let j = 0; j < 6; j++) {
  const r = 12.52 + 1.365 * j,
    count = Math.round((tau * r) / 1.73);
  for (let l = 0; l < count; l++) {
    const angle = (tau * (l + 0.48 * (j % 2))) / count,
      x = r * Math.cos(angle),
      y = r * Math.sin(angle);
    dots.moveTo(x + 0.465, y);
    dots.arc(x, y, 0.465, 0, tau);
  }
}

const grilleRim = ellipse(0, 0, 22.35, 22.35);
const grille = ellipse(0, 0, 21.19, 21.19);
const hub = ellipse(0, 0, 11.7, 11.7);
const face = ellipse(0, 0, 10.94, 10.94);
const bevel = ellipse(0, 0, 11, 11, 3.34, 4.76);

function speakerFace(c: Ctx, { p, kitty, exposure, paints }: HeadsetPose) {
  c.save();
  c.scale(exposure, 1);
  path(c, grilleRim, paints.rim, p.seam, 1.7);
  path(c, grille, paints.grille, p.seam, 1.15);
  path(c, dots, p.hole);
  path(c, hub, p.low, p.seam, 0.95);
  path(c, face, p === pink ? '#df628e' : '#0e1015');
  c.save();
  c.clip(face);
  path(c, reflection, paints.reflection);
  c.restore();
  if (kitty) {
    stroke(c, face, p === pink ? '#ffffff' : '#1def14', 1.18);
  } else stroke(c, bevel, p.bevel, 0.66);
  emblem(c, p);
  c.restore();
}

function housingShape(c: Ctx, p: Palette, exposure: number, span: number, tilt: number) {
  const r = 25 * exposure + 2.3 * clamp(1 - 2.7 * exposure);
  const dx = 14.9 * span;
  const l = -r - 0.9,
    h = dx + r * 0.87 + 1;
  const base = new Path2D();
  base.moveTo(1, -26.65);
  base.bezierCurveTo(l * 0.69, -26.25, l, -14, l, 0.5);
  base.bezierCurveTo(l, 15, l * 0.62, 26.35, 1, 26.35);
  base.bezierCurveTo(dx + 2.8, 26.35, h, 20, h, 0);
  base.bezierCurveTo(h, -19, dx + 3.3, -26.65, 1, -26.65);
  base.closePath();
  const center = 5.2 * span;
  function joint(yaw: number) {
    const top = new Path2D();
    const joinY = (x: number) => (-34.1 - 3 * yaw - Math.sin(tilt) * x) / Math.cos(tilt);
    top.moveTo(center - 3.75, joinY(center - 3.75));
    top.lineTo(center - 3.75, -31.85);
    top.bezierCurveTo(center - 3.95, -26.8, l + 3.2, -26.8, l + 2, -3.3);
    top.quadraticCurveTo(l + 2, -0.5, l + 4.4, -0.45);
    top.lineTo(h - 0.3, -0.45);
    top.bezierCurveTo(h - 0.4, -24, center + 4.7, -24.3, center + 4.15, -31.8);
    top.lineTo(center + 4.15, joinY(center + 4.15));
    top.closePath();
    return top;
  }
  const glint = new Path2D();
  glint.moveTo(l + 4.5, -5);
  glint.quadraticCurveTo(l + 5, -18, center - 3.7, -24.3);
  const edge = new Path2D();
  edge.moveTo(l + 6.5, -3);
  edge.quadraticCurveTo(l + 6.5, -14, center - 3.2, -21);
  const xx = h - 3.3;
  return {
    dx, base, glint, edge,
    seam: ellipse(1.95, 0, r + 0.88, 26.4, pi * 0.465, pi * 1.55),
    lip: ellipse(3.36, 0, r + 0.8, 26.2, pi * 0.64, pi * 0.96),
    nearTop: joint(exposure), farTop: joint(-exposure),
    topFill: shading(c, center - 3, -30, center + 2, 0, p.low, p.top, p.mid),
    slot: box(xx - 1.55, 3, 2.8, 5.05, 1.15),
    lamp: box(xx - 1.06, 3.8, 1.06, 3.5, 0.53),
    button: box(xx - 2.35, 10, 2.7, 5.55, 1),
  };
}

function housing(c: Ctx, pose: HeadsetPose, yaw: number) {
  const { p, exposure, shell, paints } = pose;
  const near = yaw >= 0;
  path(c, shell.base, paints.shell, p.ink, 3.03);
  c.save();
  c.clip(shell.base);
  stroke(c, shell.seam, p.seam, 1.53);
  stroke(c, shell.lip, p.lip, 0.77);
  c.restore();
  path(c, near ? shell.nearTop : shell.farTop, shell.topFill, p.seam, 1.62);
  stroke(c, shell.glint, p.lip, 1.14);
  stroke(c, shell.edge, p.mid, 1.2);
  if (near && exposure > 0.001) {
    c.save();
    c.translate(shell.dx, 1.22);
    c.globalAlpha *= clamp(exposure * 10);
    speakerFace(c, pose);
    c.restore();
  }
  if (!near) {
    path(c, shell.slot, p.seam);
    path(c, shell.lamp, p === pink ? '#ffdae9' : '#63e557');
    path(c, shell.button, p.low, p.seam, 0.66);
  }
}

function cup(c: Ctx, pose: HeadsetPose, sign: number, shadow: number) {
  const { span, spread, tilt, yawSin } = pose;
  const yaw = yawSin * sign;
  side(c, sign);
  c.translate((82 + 9 * spread) * span, 100 + 3 * yaw);
  c.rotate(tilt);
  if (yaw < 0) housing(c, pose, yaw);
  cushion(c, pose, yaw >= 0, shadow);
  if (yaw >= 0) housing(c, pose, yaw);
  c.restore();
}

const cord = new Path2D('M 0 1 C 1 25 10 30 -2 61');
const cordRibs = Array.from({ length: 3 }, (_, i) => new Path2D('M -1.5 ' + (5.6 + i * 1.48) + ' h 3'));
const micGlint = new Path2D('M -6.15 -2 Q -5.35 -3.2 -3.3 -3.2 L -.55 -3.2');

const plug = box(-2.25, 0, 4.5, 10, 1.35);
const micRing = box(2.55, -2.47, 5.05, 4.95, 1.2);
const micFoam = box(-8.95, -5.52, 14.65, 11.04, 4.9);

function cable(c: Ctx, { p, yawSin, span, spread }: HeadsetPose) {
  const x = (86 + 9 * spread) * span - 3.1,
    y = 122 + 3 * yawSin;
  c.translate(x, y);
  stroke(c, cord, p.ink, 3.5);
  stroke(c, cord, p.cord, 1.38);
  path(c, plug, p.low, p.ink, 1.48);
  for (const rib of cordRibs) stroke(c, rib, p.mid, 0.64);
}

function boomShape(yawSin: number, span: number, spread: number) {
  const x = (84.7 + spread * 9) * span - 2.6 - 18 * yawSin;
  const y = 115 + 3 * yawSin;
  const end = 32 * span - 39 * yawSin;
  const dy = 17.55 + 1.9 * yawSin + 4.6 * clamp(spread / 0.25);
  const rod = new Path2D();
  rod.moveTo(x, y);
  rod.bezierCurveTo(x - 9, y + 6, end + 22, y + dy - 1, end, y + dy);
  return { rod, pivot: ellipse(x, y, 2.85, 2.44), end, bottom: y + dy };
}

function boom(c: Ctx, { p, mic, paints }: HeadsetPose) {
  const { rod, pivot, end, bottom } = mic;
  c.save();
  path(c, pivot, p.seam, p.ink, 0.84);
  stroke(c, rod, p.ink, 3.95);
  stroke(c, rod, p.cord, 2.15);
  c.save();
  c.translate(0, -0.53);
  stroke(c, rod, p === pink ? p.lip : '#525665', 0.68);
  c.restore();
  c.translate(end, bottom);
  c.rotate(-0.165);
  path(c, micRing, p.silver, p.ink, 1.42);
  path(c, micFoam, paints.foam, p.ink, 2.16);
  stroke(c, micGlint, p === pink ? '#fff8fa' : '#5b5c66', 0.96);
  c.restore();
}

function headsetPaints(c: Ctx, p: Palette) {
  return {
    ear: shading(c, 77, -18, 90, 43, p.top, p.mid, p.low),
    panel: p === pink ? p.lamp : shading(c, 70, 1, 80, 26, '#16dd16', '#1aec17'),
    rim: shading(c, -7, -22, 8, 23, p.lip, p.mid, p.low),
    grille: shading(c, -9, -22, 12, 21, p.top, p.grille, p.mid),
    reflection: p === pink ? '#ed82a4' : shading(c, -9, -9, 0, 4, '#545864', '#282b33'),
    shell: shading(c, 0, -23, 4, 23, p.mid, p.mid, p.low),
    foam: shading(c, 0, -5, 0, 5, p.foamTop, p.foam),
  };
}

function createPose(
  c: Ctx, color: BeihaiBearColor, spread: number, turn: number,
  old?: { p: Palette; paints: ReturnType<typeof headsetPaints> },
) {
  const p = color.includes('pink') ? pink : black;
  const paints = old?.p === p ? old.paints : headsetPaints(c, p);
  const kitty = color.includes('cat');
  const yawSin = (1 - 2 * turn) * 0.374;
  const exposure = Math.abs(yawSin);
  const span = Math.sqrt(1 - yawSin * yawSin);
  const tilt = 0.115 + 0.07 * spread;
  return {
    color, turn, spread, p, kitty, yawSin, exposure, span, tilt, paints,
    band: bandShape(c, p, kitty, yawSin, span, spread, tilt),
    padShape: cushionShape(c, p, exposure, span),
    shell: housingShape(c, p, exposure, span, tilt),
    mic: boomShape(yawSin, span, spread),
  };
}
type HeadsetPose = ReturnType<typeof createPose>;

// 只保留每个画布的上一套局部矢量轮廓。听歌改变头部变换，转头和摘戴才改变几何。
const lastPose = new WeakMap<Ctx, HeadsetPose>();

function beginLayer(c: Ctx, color: BeihaiBearColor, spread: number, turn: number) {
  c.save();
  c.lineJoin = c.lineCap = 'round';
  c.translate(120.7 + turn * 2.6, 0);
  const old = lastPose.get(c);
  if (old && old.color === color && old.spread === spread && old.turn === turn) return old;
  const pose = createPose(c, color, spread, turn, old);
  lastPose.set(c, pose);
  return pose;
}

export function drawBeihaiBearBand(
  c: Ctx, color: BeihaiBearColor, spread: number, turn: number, sceneTransform?: DOMMatrix,
) {
  const pose = beginLayer(c, color, spread, turn);
  const local = c.getTransform();

  // 拿起和掉落时上层已裁切，佩戴时只裁切垂到桌后的线。
  c.save();
  if (sceneTransform) {
    c.setTransform(sceneTransform);
    clipAboveKeyboard(c, -1);
    c.setTransform(local);
  }
  cable(c, pose);
  c.restore();

  // 抬起或歪头时为顶端留出画布边距，保持横梁与两侧耳罩的接点不动。
  const top = pose.kitty ? -11 : -7 - spread;
  const edge = local.f + local.d * top - Math.abs(local.b) * (pose.kitty ? 96 : 18);
  c.save();
  if (local.d > 0 && edge < local.d) {
    const fit = Math.max(0.77, 1 - (local.d - edge) / (local.d * (66 - top)));
    c.translate(0, 66);
    c.scale(1, fit);
    c.translate(0, -66);
  }
  headband(c, pose);
  c.restore();

  // 远侧耳罩先画在脸后，转头时再在前层补上露出的部分。
  if (pose.yawSin !== 0) cup(c, pose, -Math.sign(pose.yawSin), 0);
  c.restore();
}

export function drawBeihaiBearCups(c: Ctx, color: BeihaiBearColor, spread: number, shadow: boolean, turn: number) {
  const pose = beginLayer(c, color, spread, turn);
  const opacity = shadow ? clamp(1 - 4 * spread) : 0;
  for (const sign of [-1, 1]) {
    const visibility = clamp(1 + (sign * pose.yawSin) / 0.28);
    if (!visibility) continue;
    c.save();
    if (visibility < 1) {
      const cut = 76.7 - 15 * visibility;
      c.beginPath();
      c.rect(sign * cut, 51, sign * 60, 87);
      c.clip();
    }
    cup(c, pose, sign, opacity * visibility);
    c.restore();
  }
  boom(c, pose);
  c.restore();
}
