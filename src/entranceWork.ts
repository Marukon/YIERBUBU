import { drawSwivelChair } from './swivelChair';
import {
  bearToScene, colors, ink, type Character,
} from './bearScene';
import { bell, clamp, mix, oval, scene, smoothStep } from './drawUtils';
import type { Pt, EarSpec, ShowHeadData, MouthSpec, TongueSpec } from './entranceShowData';
import { workTransitionMs, workFramePeriodMs } from './teamMotion';

export function segmentsToHeadPaths(segments: readonly (readonly number[])[]): {
  outline: Path2D;
  cheeks: Path2D;
  chin: Path2D;
} {
  const cheeks = `M ${segments[0].join(' ')} C ${segments.slice(1, -2).flat().join(' ')}`;
  const chinStart = segments[segments.length - 3].slice(-2).join(' ');
  const chin = ` C ${segments.slice(-2).flat().join(' ')}`;
  return {
    outline: new Path2D(`${cheeks}${chin} Z`),
    cheeks: new Path2D(cheeks),
    chin: new Path2D(`M ${chinStart}${chin}`),
  };
}

// ============================================================================
// 逐帧像素级对齐的左右反转 work.gif（yier-work.gif / bubu-work.gif #0–#3，移除黄色桌面）
// + 统一镜头拉远视角下的坐转椅滑行与掀开闭合笔记本过渡动画
// ============================================================================

// 按坐姿肩线安放两人，键盘布局和敲键时的点头不改变座位。左侧肩根使用熊坐标，右侧用 work 坐标。
export const pairCenter = { x: 312, y: 360 } as const;
const seatOffset = 138;
export const seatSpacing = 2 * seatOffset;
const hostShoulders = bearToScene.transformPoint({ x: 120, y: 143 });
export const HOST_GROUP_END_SCALE = 0.56;
export const HOST_GROUP_END_TX = pairCenter.x - seatOffset - hostShoulders.x * HOST_GROUP_END_SCALE;
export const HOST_GROUP_END_TY = pairCenter.y - hostShoulders.y * HOST_GROUP_END_SCALE;
// 两套原画含描边的头宽分别约为 153 和 156。
const WORK_SCENE_SCALE = bearToScene.a * HOST_GROUP_END_SCALE * (153 / 156);
const WORK_ORIGIN_X = pairCenter.x + seatOffset - 133 * WORK_SCENE_SCALE;
const WORK_ORIGIN_Y = pairCenter.y - 161 * WORK_SCENE_SCALE;
export const WORK_CAMERA_SETTLE_MS = 550;
const WORK_TRANSITION_MS = workTransitionMs; // show 阶段结束后 920ms 无缝进入 4 帧 work 循环

export const workToScene = new DOMMatrix()
  .translate(WORK_ORIGIN_X, WORK_ORIGIN_Y)
  .scale(WORK_SCENE_SCALE, WORK_SCENE_SCALE);
const workToSceneInv = workToScene.inverse();

interface BubuEarSpec {
  readonly outer: readonly [number, number, number, number, number];
  readonly inner: readonly [number, number, number, number, number];
}

// 耳廓和内耳各用两段三次曲线。内耳靠脸的一侧单独控制弯度。
interface NearEar {
  readonly rim: readonly number[];
  readonly cup: readonly number[];
  readonly root: Pt;
}

interface WorkLaptopSpec {
  // 逐帧实测笔记本外壳（圆润顶角屏幕背盖 + 微弧键盘底缘连成一体）
  readonly lidPath: string;
  readonly kbTrayPath: string;
  readonly kbWhitePath: string;
  readonly keyWellPath: string;
  readonly keyDashes: readonly (readonly [number, number, number, number])[];
  // 逐帧实测「优秀员工」白纸签与左右双胶带（还原 #0/#2 垂落、#1/#3 敲键上弹时纸签下沿右摆的灵动细节）
  readonly paperPath: string;
  readonly leftTapePath: string;
  readonly rightTapePath: string;
  // 「优秀员工」手写字绕顶部胶带轴线同步摆动参数（dx, dy, bottom-right shear）
  readonly textDx: number;
  readonly textDy: number;
  readonly textSkewX: number;
}

export interface WorkFrameExactSpec {
  // 镜像后按 240 × 240 像素坐标拟合的 8 段头廓
  readonly headShape: readonly number[][];
  // 一二逐帧实测领带与蝴蝶结路径
  readonly yierCollarPath: string;
  // 一二 #2/#3 近爪抬入下颌时，下巴描边在近爪处断开避免穿掌
  readonly yierChinMaskBox?: readonly [number, number, number, number];
  // 布布逐帧实测颈部敞口区间（保留两侧鼓腮弧线，精确还原原 GIF 颈胸开口）
  readonly bubuChinMaskBox: readonly [number, number, number, number];
  // 一二实心熊猫耳与布布外耳/内耳蜗分别按 yier-work.gif / bubu-work.gif 逐帧实测
  readonly yierLeftEar: readonly [number, number, number, number, number];
  readonly yierRightEar: readonly [number, number, number, number, number];
  readonly bubuLeftEar: BubuEarSpec;
  readonly bubuRightEar: NearEar;
  readonly leftEye: readonly [number, number, number, number];
  readonly rightEye: readonly [number, number, number, number];
  readonly leftBrow: readonly [Pt, Pt];
  readonly rightBrow: readonly [Pt, Pt];
  readonly mouth: Pt;
  readonly sweat: Pt;
  readonly yierLeftBlush: readonly [number, number, number, number, number];
  readonly yierRightBlush: readonly [number, number, number, number, number];
  readonly bubuLeftBlush: readonly [number, number, number, number, number];
  readonly bubuRightBlush: readonly [number, number, number, number, number];
  readonly backEdgePath: string;
  readonly torsoFillPath: string;
  // 逐帧实测远端（左）与近端（右）双爪路径
  readonly farPawFill: string;
  readonly farPawStroke: string;
  readonly nearPawFill: string;
  readonly nearPawStroke: string;
  // 逐帧实测笔记本电脑与「优秀员工」纸签摆动几何
  readonly laptop: WorkLaptopSpec;
  readonly mouseOffset: Pt;
}

// 4 帧完整逐帧对齐数据（全部按镜像后的 yier-work.gif / bubu-work.gif #0–#3 亚像素实测标定）
export const WORK_EXACT_FRAMES: readonly WorkFrameExactSpec[] = [
  // === Frame #0 ===
  {
    headShape: [
      [65.3, 160.5],
      [53.5, 154.6, 59.0, 133.2, 55.5, 113.5],
      [54.6, 93.1, 61.3, 72.6, 76.6, 59.2],
      [91.3, 46.4, 111.6, 40.9, 131.0, 40.9],
      [149.7, 40.3, 168.8, 45.7, 182.6, 58.4],
      [198.5, 72.8, 207.9, 94.3, 207.6, 115.7],
      [207.9, 133.0, 201.0, 151.2, 184.7, 158.8],
      [168.0, 166.5, 149.3, 168.1, 131.0, 169.3],
      [110.8, 170.6, 86.5, 171.0, 65.3, 160.5],
    ],
    yierCollarPath:
      'M 93 165.5 Q 130 171.5 166 164.5 L 162 170.2 Q 145 174.8 133.5 175.2 ' +
      'C 135.8 182.8 130.5 188.8 123.5 187.8 C 120.8 187.0 119.2 183.2 118.8 180.2 ' +
      'C 117.8 186.2 110.8 187.8 108.0 182.2 C 106.5 178.8 108.2 174.0 111.5 171.8 ' +
      'Q 101 170.0 93 165.5 Z',
    bubuChinMaskBox: [66.5, 155.0, 99.5, 25.0],
    yierLeftEar: [74.2, 57.2, 15.7, 13.3, -0.79],
    yierRightEar: [182.7, 54.8, 16.5, 16.0, 0.40],
    bubuLeftEar: {
      outer: [74.6, 57.2, 15.6, 13.7, -0.57],
      inner: [74.4, 56.5, 10.1, 7.5, -0.42],
    },
    bubuRightEar: {
      rim: [168, 50, 174, 38, 184, 39, 191, 44, 199, 50, 199, 60, 190, 68],
      cup: [170, 54.5, 175, 47, 180, 45, 186, 49, 194, 53, 193, 61, 185, 66],
      root: [178, 59],
    },
    leftEye: [87.9, 136.1, 7.3, 7.1],
    rightEye: [142.5, 133.5, 7.3, 6.9],
    leftBrow: [[88.9, 118.9], [93.9, 120.6]],
    rightBrow: [[135.0, 117.5], [139.3, 115.7]],
    mouth: [113.8, 138.8],
    sweat: [175.3, 89.0],
    yierLeftBlush: [68.9, 149.4, 11.8, 8.6, 0.03],
    yierRightBlush: [165.7, 151.1, 14.3, 13.3, -0.23],
    bubuLeftBlush: [68.5, 147.6, 13.3, 7.7, 0.07],
    bubuRightBlush: [165.8, 151.6, 16.1, 15.6, -0.69],
    backEdgePath: 'M 182.0 160.8 C 189.2 170.5 194.2 182.5 196.2 195.8',
    torsoFillPath: 'M 90 152 L 182.0 160.8 C 189.2 170.5 194.2 182.5 196.4 196.5 L 98 196 Z',
    farPawFill: 'M 66.5 164 C 67.8 148.5 85.2 149.8 95.5 172.5 L 99.0 178.0 L 67.5 175.0 Z',
    farPawStroke: 'M 66.5 164 C 67.8 148.5 85.2 149.8 95.5 172.5',
    nearPawFill:
      'M 176.5 163.0 C 157.5 169.8 132.5 174.5 132.2 187.0 ' +
      'C 132.0 197.2 145.5 198.2 158.0 194.2 Q 163.5 193.0 169.0 195.5 ' +
      'L 193.0 197.2 L 185.0 163.5 Z',
    nearPawStroke:
      'M 176.5 163.0 C 157.5 169.8 132.5 174.5 132.2 187.0 ' +
      'C 132.0 197.2 145.5 198.2 158.0 194.2 Q 163.5 193.0 169.0 195.5 L 188.5 197.2 ' +
      'M 101.5 186.8 L 132.5 190.5',
    laptop: {
      lidPath:
        'M 176.0 198.8 L 118.5 210.4 L 90.5 173.8 Q 88.0 170.2 83.0 169.5 ' +
        'L 11.2 158.8 Q 5.8 158.0 7.2 162.8 L 27.5 200.5 L 118.5 217.2 ' +
        'L 176.2 205.2 Q 178.5 202.2 176.0 198.8 Z',
      kbTrayPath: 'M 118.5 210.4 L 176.0 198.8 Q 178.5 202.2 176.2 205.2 L 118.5 217.2 Z',
      kbWhitePath: 'M 101.5 186.8 L 176.0 196.2 L 176.0 198.8 L 118.5 210.4 Z',
      keyWellPath: 'M 107.0 195.4 L 160.2 202.4 L 118.5 210.4 Z',
      keyDashes: [
        [113.5, 199.8, 118.8, 200.2],
        [124.8, 203.3, 138.8, 202.6],
        [117.6, 206.1, 121.2, 205.9],
      ],
      paperPath: 'M 34.5 173.8 L 76.5 179.2 L 87.0 187.0 L 87.0 210.5 L 27.0 200.8 L 27.0 178.5 Z',
      leftTapePath: 'M 20.2 175.7 L 30.7 166.3 L 35.5 171.3 L 25.0 180.7 Z',
      rightTapePath: 'M 81.8 173.5 L 92.8 184.5 L 87.8 189.2 L 76.8 178.2 Z',
      textDx: 0,
      textDy: 0,
      textSkewX: 0,
    },
    mouseOffset: [0, 0],
  },
  // === Frame #1 ===
  {
    headShape: [
      [77.0, 153.4],
      [57.1, 148.3, 58.6, 130.3, 62.3, 111.5],
      [61.9, 91.0, 67.9, 70.0, 82.1, 56.8],
      [96.3, 43.0, 116.7, 37.6, 136.0, 38.6],
      [154.2, 38.9, 173.1, 43.6, 187.4, 56.0],
      [204.8, 69.1, 213.5, 91.0, 212.6, 112.8],
      [213.3, 129.9, 207.1, 149.0, 190.9, 156.8],
      [173.8, 165.7, 154.4, 163.4, 136.0, 164.0],
      [116.3, 162.9, 95.5, 163.8, 77.0, 153.4],
    ],
    yierCollarPath:
      'M 94 161.5 Q 134 166.8 161 162.0 Q 148 168.8 133.2 171.2 ' +
      'C 135.5 178.8 130.2 185.0 124.2 183.8 C 121.8 182.8 120.2 179.0 119.5 176.0 ' +
      'C 118.0 183.2 110.8 184.8 108.2 179.2 C 106.8 175.5 108.8 170.8 112.2 169.0 ' +
      'Q 102 166.8 94 161.5 Z',
    bubuChinMaskBox: [83.0, 154.0, 73.0, 22.0],
    yierLeftEar: [83.5, 51.8, 16.4, 12.5, -0.62],
    yierRightEar: [198.7, 61.3, 16.0, 15.1, 0.74],
    bubuLeftEar: {
      outer: [84.9, 53.0, 15.8, 13.9, -0.45],
      inner: [84.6, 52.2, 10.5, 7.5, -0.50],
    },
    bubuRightEar: {
      rim: [184, 54, 191, 46, 201, 45, 207, 51, 216, 60, 213, 69, 203, 75],
      cup: [186, 59, 192, 52, 200, 49, 205, 55, 210, 60, 207, 68, 199, 73],
      root: [194, 64],
    },
    leftEye: [91.8, 122.9, 7.2, 7.1],
    rightEye: [146.2, 125.1, 7.2, 7.1],
    leftBrow: [[94.6, 104.6], [99.2, 106.8]],
    rightBrow: [[140.9, 108.4], [145.1, 107.1]],
    mouth: [117.9, 128.0],
    sweat: [180.5, 88.1],
    yierLeftBlush: [72.6, 136.7, 13.3, 10.0, 1.32],
    yierRightBlush: [166.9, 145.8, 14.1, 14.0, 0.93],
    bubuLeftBlush: [73.0, 136.3, 15.0, 11.2, 1.20],
    bubuRightBlush: [166.8, 145.9, 15.0, 14.7, 0.15],
    backEdgePath: 'M 186.2 161.2 C 191.7 171.8 195.8 182.8 197.0 195.8',
    torsoFillPath: 'M 79 150 L 186.5 161.2 C 191.7 171.8 195.8 182.8 197.2 196.5 L 98 196 Z',
    farPawFill: 'M 69.2 164.5 C 71.5 154.5 85.0 155.5 96.5 164.5 L 101.0 175.0 L 70.0 173.0 Z',
    farPawStroke: 'M 69.2 164.5 C 71.5 154.5 85.0 155.5 96.5 164.5',
    nearPawFill:
      'M 157.0 165.0 C 143.5 160.8 133.5 169.0 133.5 177.2 ' +
      'C 133.5 186.0 146.0 188.5 155.5 181.8 L 165.0 185.0 L 157.0 170.0 Z',
    nearPawStroke:
      'M 157.0 165.0 C 143.5 160.8 133.5 169.0 133.5 177.2 ' +
      'C 133.5 186.0 146.0 188.5 155.5 181.8 ' +
      'M 102.0 186.8 L 176.0 196.3 L 188.5 197.2',
    laptop: {
      lidPath:
        'M 175.8 197.8 L 118.5 209.6 L 90.8 172.5 Q 88.2 168.9 83.2 168.3 ' +
        'L 11.8 157.7 Q 6.4 156.9 7.8 161.7 L 28.0 199.5 L 118.5 216.2 ' +
        'L 176.0 204.0 Q 178.4 201.0 175.8 197.8 Z',
      kbTrayPath: 'M 118.5 209.6 L 175.8 197.8 Q 178.4 201.0 176.0 204.0 L 118.5 216.2 Z',
      kbWhitePath: 'M 102.0 186.8 L 175.8 196.3 L 175.8 197.8 L 118.5 209.6 Z',
      keyWellPath: 'M 107.0 194.6 L 159.8 201.5 L 118.5 209.6 Z',
      keyDashes: [
        [113.5, 199.0, 118.8, 199.4],
        [125.0, 203.0, 137.5, 202.2],
        [117.8, 205.2, 121.2, 205.0],
      ],
      // #1 敲键上弹：屏幕盖+双胶带整体上弹，整张白纸签连同文字整体左上微震
      paperPath:
        'M 34.1 172.5 L 76.0 177.9 L 86.5 185.7 L 86.8 209.3 ' +
        'L 27.4 199.6 L 26.7 177.3 Z',
      leftTapePath: 'M 20.4 174.4 L 30.9 165.0 L 35.7 170.0 L 25.2 179.4 Z',
      rightTapePath: 'M 82.0 172.3 L 93.0 183.3 L 88.0 188.0 L 77.0 177.0 Z',
      textDx: -0.6,
      textDy: -1.3,
      textSkewX: 0.01,
    },
    mouseOffset: [0, 0],
  },
  // === Frame #2 ===
  {
    headShape: [
      [83.9, 156.6],
      [63.0, 150.0, 65.4, 131.8, 69.9, 114.4],
      [68.7, 92.6, 76.1, 72.6, 90.2, 58.8],
      [104.0, 44.8, 124.7, 39.6, 144.0, 39.9],
      [162.3, 39.9, 181.5, 45.6, 195.8, 57.3],
      [212.9, 71.2, 221.9, 93.1, 221.4, 114.9],
      [221.2, 131.9, 215.5, 151.0, 201.1, 161.0],
      [188.1, 169.0, 172.9, 170.1, 143.9, 168.8],
      [124.2, 166.0, 104.1, 163.9, 83.9, 156.6],
    ],
    yierCollarPath:
      'M 95 162.0 Q 120 167.5 145 169.0 L 145 173.8 Q 138 174.5 133.5 174.0 ' +
      'C 135.8 181.2 130.5 188.0 124.5 186.5 C 122.0 185.5 120.5 181.5 119.8 178.2 ' +
      'C 118.2 185.0 111.2 186.5 108.5 180.5 C 107.0 177.0 109.2 172.2 112.5 170.5 ' +
      'Q 102 167.8 95 162.0 Z',
    yierChinMaskBox: [146.0, 144.0, 25.0, 32.0],
    bubuChinMaskBox: [90.0, 155.0, 81.5, 24.0],
    yierLeftEar: [97.2, 48.7, 15.4, 12.3, -0.55],
    yierRightEar: [208.9, 69.3, 16.6, 15.2, 0.81],
    bubuLeftEar: {
      outer: [97.0, 49.6, 15.4, 13.0, -0.75],
      inner: [96.4, 49.2, 9.8, 6.5, -0.75],
    },
    bubuRightEar: {
      rim: [196, 59, 202, 54, 211, 54, 217, 60, 226, 68, 223, 78, 214, 84],
      cup: [197, 65, 202, 58.5, 209, 58.5, 215, 64, 221, 70, 217, 76, 211, 81],
      root: [206, 74],
    },
    leftEye: [98.7, 128.0, 7.2, 7.1],
    rightEye: [153.1, 134.0, 7.2, 7.1],
    leftBrow: [[102.4, 109.9], [107.0, 112.6]],
    rightBrow: [[148.0, 117.1], [152.7, 115.8]],
    mouth: [124.4, 135.0],
    sweat: [192.1, 95.4],
    yierLeftBlush: [79.4, 139.2, 13.6, 9.7, 1.03],
    yierRightBlush: [174.9, 153.7, 13.3, 11.4, 0.71],
    bubuLeftBlush: [80.3, 138.7, 14.7, 10.7, 1.08],
    bubuRightBlush: [176.9, 152.6, 14.7, 10.6, 0.86],
    backEdgePath: 'M 190.5 163.2 C 195.2 173.0 197.2 183.5 198.2 196.0',
    torsoFillPath: 'M 87 151 L 190.5 163.2 C 195.2 173.0 197.2 183.5 198.5 196.5 L 88 196 Z',
    farPawFill: 'M 83.0 168.0 L 89.5 160.5 L 94.0 172.0 L 83.0 175.0 Z',
    farPawStroke: 'M 83.0 168.0 L 89.5 160.5',
    nearPawFill:
      'M 148.0 172.0 C 142.0 161.0 142.2 146.0 154.5 146.0 ' +
      'C 165.5 146.0 170.5 157.5 171.8 169.2 L 172.0 184.5 L 178.0 195.5 L 148.0 192.0 Z',
    nearPawStroke:
      'M 148.0 172.0 C 142.0 161.0 142.2 146.0 154.5 146.0 ' +
      'C 165.5 146.0 170.5 157.5 171.8 169.2 ' +
      'M 102.0 186.6 L 176.0 196.0 L 188.5 197.4',
    laptop: {
      lidPath:
        'M 175.8 198.4 L 118.5 210.0 L 90.4 173.2 Q 87.8 169.6 82.8 169.0 ' +
        'L 11.0 158.4 Q 5.6 157.6 7.0 162.4 L 27.2 200.0 L 118.5 216.8 ' +
        'L 176.0 204.7 Q 178.4 201.7 175.8 198.4 Z',
      kbTrayPath: 'M 118.5 210.0 L 175.8 198.4 Q 178.4 201.7 176.0 204.7 L 118.5 216.8 Z',
      kbWhitePath: 'M 102.0 186.6 L 175.8 196.0 L 175.8 198.4 L 118.5 210.0 Z',
      keyWellPath: 'M 107.0 195.2 L 160.0 202.2 L 118.5 210.0 Z',
      keyDashes: [
        [113.5, 199.5, 118.8, 199.9],
        [124.8, 203.0, 138.8, 202.3],
        [117.6, 205.8, 121.0, 205.6],
      ],
      paperPath: 'M 34.0 173.2 L 76.0 178.6 L 86.5 186.4 L 86.6 209.8 L 26.8 200.0 L 26.6 177.8 Z',
      leftTapePath: 'M 19.6 175.2 L 30.1 165.8 L 34.9 170.8 L 24.4 180.2 Z',
      rightTapePath: 'M 81.3 172.9 L 92.3 183.9 L 87.3 188.6 L 76.3 177.6 Z',
      textDx: -0.4,
      textDy: -0.6,
      textSkewX: 0,
    },
    mouseOffset: [0, 0],
  },
  // === Frame #3 ===
  {
    headShape: [
      [75.0, 159.5],
      [56.8, 153.7, 63.9, 135.1, 63.4, 114.9],
      [62.5, 94.4, 69.3, 74.2, 83.6, 60.3],
      [98.3, 47.0, 118.3, 40.9, 138.0, 41.7],
      [156.6, 41.3, 176.1, 46.2, 190.3, 58.9],
      [206.9, 73.0, 216.0, 95.2, 215.1, 116.8],
      [215.1, 133.9, 208.9, 152.7, 193.1, 161.1],
      [176.4, 170.6, 156.7, 169.5, 138.0, 169.3],
      [118.9, 170.8, 95.0, 170.0, 75.0, 159.5],
    ],
    yierCollarPath:
      'M 95 165.5 Q 116 170.2 135 170.8 L 135 175.0 Q 133 175.5 132.5 175.5 ' +
      'C 134.8 182.8 129.5 188.8 124.2 187.2 C 121.8 186.2 120.5 182.5 119.8 179.2 ' +
      'C 118.2 186.0 111.2 187.2 108.5 181.5 C 107.0 178.0 109.2 173.2 112.5 171.5 ' +
      'Q 102 169.5 95 165.5 Z',
    yierChinMaskBox: [132.5, 161.0, 30.5, 18.0],
    bubuChinMaskBox: [83.0, 158.0, 78.5, 20.0],
    yierLeftEar: [85.5, 54.2, 15.6, 13.2, -0.77],
    yierRightEar: [194.2, 60.2, 16.3, 15.5, 0.42],
    bubuLeftEar: {
      outer: [86.0, 54.2, 15.7, 13.4, -0.45],
      inner: [86.2, 54.4, 10, 8, -0.60],
    },
    bubuRightEar: {
      rim: [181, 51.5, 188, 44, 196, 46, 202, 51, 211, 57, 209, 67, 201, 73],
      cup: [182, 56, 188, 49, 194, 50, 199, 54, 206, 59, 204, 66, 198, 70],
      root: [192, 64],
    },
    leftEye: [93.8, 134.2, 7.3, 7.1],
    rightEye: [148.1, 135.7, 7.2, 7.1],
    leftBrow: [[95.9, 116.0], [100.8, 118.3]],
    rightBrow: [[142.2, 119.1], [146.3, 117.7]],
    mouth: [120.1, 139.0],
    sweat: [184.1, 93.1],
    yierLeftBlush: [74.1, 147.9, 12.0, 7.8, 0.99],
    yierRightBlush: [170.6, 155.0, 14.6, 13.3, -0.27],
    bubuLeftBlush: [74.9, 147.2, 13.1, 8.7, 0.91],
    bubuRightBlush: [170.8, 155.3, 16.4, 15.5, -0.44],
    backEdgePath: 'M 187.5 164.0 C 193.4 173.5 196.2 184.0 198.0 195.8',
    torsoFillPath: 'M 83 150 L 187.5 164.0 C 193.4 173.5 196.2 184.0 198.2 196.5 L 98 196 Z',
    farPawFill: 'M 74.5 167.5 C 77.5 157.7 87.5 160.2 96.5 170.5 L 100.0 177.0 L 74.5 175.0 Z',
    farPawStroke: 'M 74.5 167.5 C 77.5 157.7 87.5 160.2 96.5 170.5',
    nearPawFill:
      'M 145.5 185.8 C 134.5 183.2 131.5 173.5 135.0 164.5 ' +
      'C 138.8 159.5 148.5 163.5 162.2 169.0 L 163.0 181.0 ' +
      'L 163.0 192.0 L 145.5 193.5 Z',
    nearPawStroke:
      'M 145.5 185.8 C 134.5 183.2 131.5 173.5 135.0 164.5 ' +
      'C 138.8 159.5 148.5 163.5 162.2 169.0 ' +
      'M 102.0 186.8 L 176.0 196.3 L 188.5 197.2',
    laptop: {
      lidPath:
        'M 175.8 197.8 L 118.5 209.6 L 92.2 172.2 Q 89.6 168.6 84.6 168.0 ' +
        'L 13.4 157.4 Q 8.0 156.6 9.4 161.4 L 29.6 199.8 L 118.5 216.2 ' +
        'L 176.0 204.0 Q 178.4 201.0 175.8 197.8 Z',
      kbTrayPath: 'M 118.5 209.6 L 175.8 197.8 Q 178.4 201.0 176.0 204.0 L 118.5 216.2 Z',
      kbWhitePath: 'M 102.0 186.8 L 175.8 196.3 L 175.8 197.8 L 118.5 209.6 Z',
      keyWellPath: 'M 107.0 194.6 L 159.8 201.5 L 118.5 209.6 Z',
      keyDashes: [
        [113.5, 199.0, 118.8, 199.4],
        [125.0, 202.8, 137.5, 202.1],
        [117.8, 205.2, 121.2, 205.0],
      ],
      // #3 再次上弹：屏幕盖+双胶带同步右晃上弹，整张白纸签四边与文字整体向右甩抖 (+3.8, -1.2)，左下露出粉/蓝壳角
      paperPath:
        'M 37.8 172.6 L 78.6 177.9 L 89.0 185.7 L 89.2 209.4 ' +
        'L 31.4 200.0 L 30.8 177.6 Z',
      leftTapePath: 'M 22.0 174.4 L 32.5 165.0 L 37.3 170.0 L 26.8 179.4 Z',
      rightTapePath: 'M 83.4 172.2 L 94.4 183.2 L 89.4 187.9 L 78.4 176.9 Z',
      textDx: 2.9,
      textDy: -1.2,
      textSkewX: 0.02,
    },
    mouseOffset: [0, 0],
  },
];

// 原画手写笔触逐笔提取的「优秀员工」四字矢量路径（与原图手写风格一致，居中对齐于实测贴签斜率）
const YOUXIU_HANDWRITTEN_STROKES = new Path2D(
  // 优
  'M 37.8 182.8 L 33.4 190.2 M 36.0 187.2 L 36.0 197.4 ' +
  'M 39.0 187.2 L 46.4 188.0 M 42.4 183.0 L 41.7 192.4 C 41.4 195.5 40.0 197.2 38.2 197.9 ' +
  'M 42.4 191.2 L 42.7 196.4 C 42.8 197.6 43.8 198.0 46.5 197.8 M 44.9 183.8 L 46.2 185.2 ' +
  // 秀
  'M 57.5 184.6 L 51.4 185.4 M 49.5 188.5 L 59.8 189.5 M 54.7 185.1 L 54.7 192.8 ' +
  'M 54.1 188.8 L 49.9 192.6 M 55.3 188.8 L 59.4 192.6 ' +
  'M 51.4 194.0 L 58.0 194.6 L 56.6 196.9 L 58.8 197.3 C 58.6 199.7 57.3 200.5 55.6 200.3 ' +
  'M 53.7 194.4 C 53.2 197.5 51.7 199.4 49.9 200.0 ' +
  // 员
  'M 63.0 186.6 L 70.4 187.5 L 70.0 191.4 L 63.3 190.6 Z ' +
  'M 62.7 193.2 L 70.8 194.2 L 70.6 199.4 M 62.7 193.2 L 62.7 199.0 ' +
  'M 66.7 195.2 L 66.5 199.2 C 65.9 200.8 64.2 201.7 62.5 202.1 M 68.2 200.1 L 71.2 202.4 ' +
  // 工（与前三个字保持等高并严格贴合纸签斜率）
  'M 74.2 189.2 L 82.0 190.2 M 78.1 189.8 L 78.0 202.0 M 73.2 201.6 L 82.8 202.8',
);

function drawExactWorkBubuEar(
  ctx: CanvasRenderingContext2D,
  ear: BubuEarSpec,
  strokeW: number,
): void {
  const [x, y, rx, ry, tilt] = ear.outer;
  const [ix, iy, irx, iry, itilt] = ear.inner;
  const border = Math.min(strokeW, 3.5);
  const rFurX = Math.max(1, rx - border);
  const rFurY = Math.max(1, ry - border);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.fillStyle = ink;
  oval(ctx, 0, 0, rx, ry);
  ctx.fillStyle = colors.布布.fur;
  oval(ctx, 0, 0, rFurX, rFurY);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = ink;
  oval(ctx, ix, iy, irx, iry, itilt);
  ctx.restore();
}

// 钻出时近耳向前折，内耳下沿弯向耳心。坐在后面的布布耳扇展开。
export function showNearEar([x, y, rx, ry]: EarSpec, host: boolean): NearEar {
  const dx = (v: number) => x + v * rx / 16.7;
  const dy = (v: number) => y + v * ry / 14.5;
  const points = (values: number[]) => values.map((v, i) => i % 2 ? dy(v) : dx(v));
  if (host) return {
    rim: points([-16, -3, -12, -16, 0, -16, 8, -9, 17, -1, 16, 11, 8, 18]),
    cup: points([-12.5, 1, -9, -6, -1, -7, 4, -3, 10, 1, 10, 12, 1, 16]),
    root: [dx(-5), dy(6)],
  };
  // 深色内耳的上缘沿同一圆弧分两段绘制。刚探头时还未折耳，耳根沿头廓斜切。
  if (y > 120) return {
    rim: points([-14, -2, -13, -13, -3, -14, 5, -10, 16, -5, 18, 11, 3, 14]),
    cup: points([-8, -2, -5.5, -7.06, 1.16, -8.3, 5.32, -4.49, 9.49, -0.67, 8.82, 6.07, 4, 9]),
    root: [dx(-1), dy(2)],
  };
  return {
    rim: points([-13.8, -1, -12.7, -13, -1, -14.2, 6, -11.3, 17.5, -6, 16, 11, 4, 14]),
    cup: points([-7, 0, -5.46, -6.39, 2.6, -8.43, 7, -3.55, 11.39, 1.33, 8.51, 9.14, 2, 10]),
    root: [dx(3.1), dy(0.5)],
  };
}

export function drawNearBubuEar(ctx: CanvasRenderingContext2D, ear: NearEar, stroke: number): void {
  const curve = (p: readonly number[]) => {
    const path = new Path2D();
    path.moveTo(p[0], p[1]);
    path.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7]);
    path.bezierCurveTo(p[8], p[9], p[10], p[11], p[12], p[13]);
    return path;
  };
  ctx.save();
  const rim = curve(ear.rim);
  const fur = new Path2D(rim);
  fur.quadraticCurveTo(ear.rim[0], ear.rim[13], ear.rim[0], ear.rim[1]);
  ctx.fillStyle = colors.布布.fur;
  ctx.fill(fur);
  ctx.strokeStyle = ink;
  ctx.lineWidth = stroke;
  ctx.stroke(rim);
  const cup = curve(ear.cup);
  cup.quadraticCurveTo(...ear.root, ear.cup[0], ear.cup[1]);
  ctx.fillStyle = ink;
  ctx.fill(cup);
  ctx.restore();
}

// 合盖时上下两层共用四个角，盖沿和机身下沿之间留出等厚的侧壁。
function laptopPose(open: number) {
  const angle = 1.94 * open;
  const depth = Math.sin(angle) / Math.sin(1.94);
  const flat = Math.cos(angle) - Math.cos(1.94) * depth;
  const lift = depth + flat - 1;
  const closed = 1 - smoothStep(open);
  const hingeY = 200.5 - 6.8 * closed;
  const baseY = 198.8 - 6.4 * closed;
  const left = 27.5 + 57.5 * flat - 21.7 * depth;
  const top = hingeY - 18 * flat - 42.5 * depth;
  const right = 118.5 + 57.5 * flat - 30.5 * depth;
  const rightY = 210.4 - 18 * flat - 40.2 * depth;

  // 越靠近水平位置，长边两端的圆角越扁。完全展开时与 work 第一帧的控制点重合。
  const hingeX = 27.5 + 2.7 * closed;
  const baseX = 176 - 2.6 * closed;
  const cornerX = 5 * closed;
  const cornerY = 1.56 * closed;
  const front: Pt = [118.5 + cornerX, 210.4 - cornerY];
  const shell = new Path2D();
  shell.moveTo(hingeX, hingeY);
  shell.quadraticCurveTo(hingeX, hingeY - 0.8 * closed, 27.5 + cornerX, hingeY - cornerY);
  shell.lineTo(left + mix(-5, 1.4, open), top + mix(1.56, 4.8, open));
  shell.quadraticCurveTo(left, top, left + 5.4, top + mix(1, 0.8, open));
  shell.lineTo(right - 5, rightY - mix(0.92, 0.7, open));
  shell.quadraticCurveTo(right, rightY, right + mix(-5, 2.5, open), rightY + mix(1.56, 3.6, open));
  shell.lineTo(...front);

  // 单独画合盖接缝。抬盖后接缝被屏幕挡住，外轮廓与 work 原画连成一笔。
  const seam = new Path2D();
  seam.moveTo(hingeX, hingeY);
  seam.lineTo(118.5 - 6 * closed, 210.4 - 1.1 * closed);
  seam.quadraticCurveTo(118.5, 210.4, ...front);

  // 键盘与侧壁共用上边缘，防止抬盖时原画的键盘托盘从侧壁下方露出。
  const deck = new Path2D();
  deck.moveTo(...front);
  deck.lineTo(baseX, baseY);
  deck.lineTo(baseX, baseY - 2.6 * (1 - closed));
  deck.lineTo(101.5, 186.8);
  deck.lineTo(hingeX, hingeY);
  deck.closePath();

  shell.lineTo(baseX, baseY);
  shell.lineTo(baseX, baseY + 4.5 * closed);
  shell.quadraticCurveTo(
    mix(178.5, 173.4, closed), baseY + mix(3.4, 7.2, closed),
    mix(176.2, 170.2, closed), baseY + mix(6.4, 8.6, closed),
  );
  shell.lineTo(118.5 + cornerX, 217.2 - cornerY);
  shell.quadraticCurveTo(118.5, 217.2, 118.5 - 6 * closed, 217.2 - 1.1 * closed);
  shell.lineTo(hingeX + 4 * closed, 200.5 + 1.2 * closed);
  shell.quadraticCurveTo(hingeX, 200.5 + 0.5 * closed, hingeX, 200.5 - 2 * closed);
  shell.closePath();

  // 爪尖跟随盖沿，纸张、胶带和笔迹始终等比缩放。
  const grip = mix(0.185, 0.77, open);
  const label = {
    x: 57 + 44 * flat - 12 * lift,
    y: 191 + 3.5 * flat - 19 * lift,
    scale: mix(0.55, 1, Math.min(depth, 1)),
  };
  return {
    shell, deck, label, seam, seamOpacity: 1 - smoothStep((open - 0.6) / 0.35),
    gripX: mix(left, right, grip), gripY: mix(top, rightY, grip),
  };
}

type LaptopPose = ReturnType<typeof laptopPose>;

// 绘制完全展开态键盘底面（位于近爪下层，确保近爪底缘与键盘后缘 3.95px 描边完整不被白底裁切）
export function drawExactKeyboardDeck(
  ctx: CanvasRenderingContext2D,
  character: Character,
  laptopSpec: WorkLaptopSpec,
): void {
  const isBubu = character === '布布';
  const shellColor = isBubu ? '#a5e2fb' : '#feadd1';

  ctx.save();

  ctx.fillStyle = shellColor;
  ctx.fill(new Path2D(laptopSpec.kbTrayPath));

  ctx.fillStyle = '#fffefd';
  ctx.fill(new Path2D(laptopSpec.kbWhitePath));

  ctx.fillStyle = ink;
  ctx.fill(new Path2D(laptopSpec.keyWellPath));

  ctx.strokeStyle = '#fffefd';
  ctx.lineCap = 'butt';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of laptopSpec.keyDashes) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();

  ctx.restore();
}

export function drawLaptopFront(
  ctx: CanvasRenderingContext2D, character: Character, laptopSpec: WorkLaptopSpec,
  mouseOffset: Pt, lid?: LaptopPose,
): void {
  const isBubu = character === '布布';
  const shellColor = isBubu ? '#a5e2fb' : '#feadd1';
  const mouseColor = isBubu ? '#bce8ff' : '#b1e1fe';
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineWidth = workStroke;
  ctx.fillStyle = shellColor;

  const shell = lid?.shell ?? new Path2D(laptopSpec.lidPath);
  ctx.fill(shell);
  ctx.stroke(shell);
  if (lid && lid.seamOpacity > 0) {
    ctx.save();
    ctx.globalAlpha *= lid.seamOpacity;
    ctx.stroke(lid.seam);
    ctx.restore();
  }

  ctx.save();
  if (lid) {
    const { x, y, scale } = lid.label;
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.translate(-57, -191);
  }
  ctx.fillStyle = '#fffefd';
  ctx.lineWidth = workStroke * 0.90;
  for (const path of [laptopSpec.paperPath, laptopSpec.leftTapePath, laptopSpec.rightTapePath]) {
    const part = new Path2D(path);
    ctx.fill(part);
    ctx.stroke(part);
  }
  ctx.translate(57 + laptopSpec.textDx, 176.5 + laptopSpec.textDy);
  ctx.transform(1, 0, laptopSpec.textSkewX, 1, 0, 0);
  ctx.translate(-57, -176.5);
  ctx.lineWidth = 1.65;
  ctx.stroke(YOUXIU_HANDWRITTEN_STROKES);
  ctx.restore();

  // 鼠标轮廓不随屏幕旋转。
  ctx.save();
  ctx.translate(...mouseOffset);
  ctx.fillStyle = mouseColor;
  ctx.beginPath();
  ctx.moveTo(183.6, 209);
  ctx.bezierCurveTo(186, 199, 192, 195.8, 203, 195.8);
  ctx.bezierCurveTo(214, 195.8, 219, 201, 218, 207);
  ctx.bezierCurveTo(217, 215, 209, 218.8, 200, 218.8);
  ctx.bezierCurveTo(189, 218.8, 181.5, 217, 183.6, 209);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(194.2, 210.2);
  ctx.quadraticCurveTo(196, 206, 199.1, 203.3);
  ctx.lineWidth = 3.8;
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

export const workStroke = 3.95;

// 滑行和工作共用同一条桌沿，只露出身体后面的椅背。
const aboveWorkDesk = new Path2D('M0 0 H240 V200 L0 180 Z');

export function drawWorkChair(
  ctx: CanvasRenderingContext2D, character: Character,
  { scale = 1, chin = 169.3, rest = 0 }: { scale?: number; chin?: number; rest?: number } = {},
): void {
  ctx.save();
  ctx.clip(aboveWorkDesk);
  // 回位时椅背转正，对齐蹬桌起势的普通坐姿。
  const ratio = bearToScene.a * HOST_GROUP_END_SCALE / WORK_SCENE_SCALE;
  ctx.translate(mix(134, 133 - 3 * ratio, rest), mix(196.5, 161 + 38 * ratio, rest));
  // 轮子贴着同一地面，镜头拉远时以座面为轴改变椅背透视。
  const seatY = chin + (196.5 - 169.3) * scale;
  const floorY = 249;
  ctx.scale(mix(1.16, ratio, rest), mix((floorY - seatY) / ((237 - 181) * scale), ratio, rest));
  ctx.translate(-117, -181);
  drawSwivelChair(ctx, 0, character === '一二');
  ctx.restore();
}

// 沿用工作时的遮挡顺序，外侧手搭在键盘上，屏幕始终在手前方。
export function drawRestingLaptop(
  ctx: CanvasRenderingContext2D, character: Character, part: 'deck' | 'screen',
): void {
  const spec = WORK_EXACT_FRAMES[0];
  ctx.save();
  ctx.transform(workToScene.a, 0, 0, workToScene.d, workToScene.e, workToScene.f);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (part === 'deck') {
    drawExactKeyboardDeck(ctx, character, spec.laptop);
    ctx.lineWidth = workStroke;
    ctx.strokeStyle = ink;
    ctx.stroke(new Path2D('M101.5 186.8 L176 196.2 L176 198.8'));
  } else {
    drawLaptopFront(ctx, character, spec.laptop, spec.mouseOffset);
  }
  ctx.restore();
}

function drawExactMirroredWorkFrame(
  ctx: CanvasRenderingContext2D, character: Character, frameIdx: number,
): void {
  const { fur } = colors[character];
  const spec = WORK_EXACT_FRAMES[((frameIdx % 4) + 4) % 4];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = workStroke;

  drawWorkChair(ctx, character);
  ctx.fillStyle = fur;
  ctx.fill(new Path2D(spec.torsoFillPath));
  ctx.stroke(new Path2D(spec.backEdgePath));

  drawWorkHead(ctx, character, spec);
  drawSeatedPaws(ctx, character, spec);
  drawLaptopFront(ctx, character, spec.laptop, spec.mouseOffset);
  ctx.restore();
}

export function drawWorkHead(
  ctx: CanvasRenderingContext2D, character: Character, spec: WorkFrameExactSpec,
  strokeW = workStroke, blink = 0, focus = 1, collarTransform?: DOMMatrix,
  tongue?: (ctx: CanvasRenderingContext2D) => void, sweat = 1,
): void {
  const isBubu = character === '布布';
  const { fur, blush } = colors[character];
  const headPaths = segmentsToHeadPaths(spec.headShape);
  const leftBlush = isBubu ? spec.bubuLeftBlush : spec.yierLeftBlush;
  const rightBlush = isBubu ? spec.bubuRightBlush : spec.yierRightBlush;
  ctx.save();
  if (isBubu) {
    drawExactWorkBubuEar(ctx, spec.bubuLeftEar, strokeW);
  } else {
    ctx.fillStyle = ink;
    oval(ctx, ...spec.yierLeftEar);
  }

  // 头部填色 + 腮红
  ctx.fillStyle = fur;
  ctx.fill(headPaths.outline);

  ctx.save();
  ctx.clip(headPaths.outline);
  ctx.fillStyle = blush;
  oval(ctx, leftBlush[0], leftBlush[1], leftBlush[2], leftBlush[3], leftBlush[4]);
  oval(ctx, rightBlush[0], rightBlush[1], rightBlush[2], rightBlush[3], rightBlush[4]);
  ctx.restore();

  // 头部描边
  // - 布布：左耳根保留头廓分割线，右耳根耳廓敞口连通毛色，颈部按实测区间敞口保留两侧鼓腮弧线，近侧右耳蜗叠画在前层；
  // - 一二：描完整头廓（#2/#3 近爪抬起处挖空避让）+ 右侧近耳实心熊猫圆耳 + 颈下蝴蝶结领带！
  ctx.strokeStyle = ink;
  ctx.lineWidth = strokeW;
  if (isBubu) {
    ctx.save();
    const [bx, by, bw, bh] = spec.bubuChinMaskBox;
    const clip = new Path2D();
    clip.rect(-300, -300, 700, 700);
    clip.rect(bx, by, bw, bh);
    ctx.clip(clip, 'evenodd');
    ctx.stroke(headPaths.outline);
    ctx.restore();
    drawNearBubuEar(ctx, spec.bubuRightEar, strokeW);
  } else {
    ctx.save();
    if (spec.yierChinMaskBox) {
      const [mx, my, mw, mh] = spec.yierChinMaskBox;
      const clip = new Path2D();
      clip.rect(-300, -300, 700, 700);
      clip.rect(mx, my, mw, mh);
      ctx.clip(clip, 'evenodd');
    }
    ctx.stroke(headPaths.outline);
    ctx.restore();

    ctx.fillStyle = ink;
    oval(ctx, spec.yierRightEar[0], spec.yierRightEar[1], spec.yierRightEar[2], spec.yierRightEar[3], spec.yierRightEar[4]);
    ctx.save();
    if (collarTransform) {
      const m = collarTransform;
      ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    }
    ctx.fill(new Path2D(spec.yierCollarPath));
    ctx.restore();
  }

  // 滑行时眼睛先睁开，眉毛和汗滴随后出现。
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  for (const [x, y, rx, ry] of [spec.leftEye, spec.rightEye]) {
    oval(ctx, x, y, rx, mix(ry, strokeW * 0.46, blink));
  }

  drawWorkFocus(ctx, spec, focus, sweat);
  if (tongue) {
    tongue(ctx);
  } else {
    drawWorkSmile(ctx, spec.mouth);
  }

  ctx.restore();
}

export function drawWorkFocus(ctx: CanvasRenderingContext2D, spec: WorkFrameExactSpec, focus: number, sweat = 1): void {
  ctx.save();
  ctx.globalAlpha *= focus;
  ctx.translate(0, (focus - 1) * 3);
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.moveTo(spec.leftBrow[0][0], spec.leftBrow[0][1]);
  ctx.lineTo(spec.leftBrow[1][0], spec.leftBrow[1][1]);
  ctx.moveTo(spec.rightBrow[0][0], spec.rightBrow[0][1]);
  ctx.lineTo(spec.rightBrow[1][0], spec.rightBrow[1][1]);
  ctx.stroke();

  ctx.restore();
  ctx.save();
  const drop = sweat * smoothStep((focus - 0.3) / 0.7);
  ctx.globalAlpha *= drop;
  ctx.translate(0, (drop - 1) * 5);
  drawWorkSweat(ctx, spec.sweat);
  ctx.restore();
}

export function drawWorkSmile(ctx: CanvasRenderingContext2D, [mx, my]: Pt): void {
  ctx.lineWidth = 3.1;
  ctx.beginPath();
  ctx.moveTo(mx - 6.2, my - 0.9);
  ctx.bezierCurveTo(mx - 5.0, my + 2.5, mx - 1.6, my + 2.5, mx, my - 0.7);
  ctx.bezierCurveTo(mx + 1.6, my + 2.5, mx + 5.0, my + 2.5, mx + 6.2, my - 0.9);
  ctx.stroke();
}

function drawWorkSweat(ctx: CanvasRenderingContext2D, [sx, sy]: Pt): void {
  const sweatPath = new Path2D(
    `M ${sx - 1.9} ${sy - 4.4} L ${sx - 1.9} ${sy + 1.1} ` +
    `C ${sx - 1.9} ${sy + 4.4} ${sx + 1.9} ${sy + 4.4} ${sx + 1.9} ${sy + 1.1} ` +
    `L ${sx + 1.9} ${sy - 3.8}`,
  );
  ctx.fillStyle = '#fffefd';
  ctx.fill(sweatPath);
  ctx.lineWidth = 2.8;
  ctx.stroke(sweatPath);

}

function drawSeatedPaws(ctx: CanvasRenderingContext2D, character: Character, spec: WorkFrameExactSpec): void {
  const { fur } = colors[character];
  const strokeW = workStroke;
  ctx.fillStyle = fur;
  ctx.strokeStyle = ink;
  ctx.lineWidth = strokeW;
  ctx.fill(new Path2D(spec.farPawFill));
  ctx.stroke(new Path2D(spec.farPawStroke));

  // 底座在两只爪之间。
  drawExactKeyboardDeck(ctx, character, spec.laptop);

  // 近爪压在键盘上，重描背部分界线。
  ctx.fillStyle = fur;
  ctx.strokeStyle = ink;
  ctx.lineWidth = strokeW;
  ctx.fill(new Path2D(spec.nearPawFill));
  ctx.stroke(new Path2D(spec.nearPawStroke));
  ctx.stroke(new Path2D(spec.backEdgePath));
}

export function drawTongueMouth(
  ctx: CanvasRenderingContext2D,
  mouth: MouthSpec,
  tongue: TongueSpec,
  rotRad: number,
): void {
  const [mx, my, mw] = mouth;
  const [tx, ty, trx, try_] = tongue;
  const hw = mw * 0.5;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 下方粉红小舌头（按实测中心与半宽/半高绘制，自然垂在 w 上唇下方）
  const topY = Math.min(ty - try_ * 0.35, my + 0.8);
  const botY = ty + try_;
  const tHw = clamp(trx, 3.6, 5.8);

  const lower = new Path2D();
  lower.moveTo(tx - tHw, topY);
  lower.bezierCurveTo(tx - tHw - 0.5, mix(topY, botY, 0.72), tx - tHw * 0.52, botY, tx, botY);
  lower.bezierCurveTo(tx + tHw * 0.52, botY, tx + tHw + 0.5, mix(topY, botY, 0.72), tx + tHw, topY);

  const pink = new Path2D(lower);
  pink.lineTo(tx, topY - 1.2);
  pink.closePath();
  ctx.fillStyle = '#ff8c98';
  ctx.fill(pink);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.85;
  ctx.stroke(lower);

  // w 形上唇
  ctx.translate(mx, my);
  ctx.rotate(rotRad);
  ctx.beginPath();
  ctx.moveTo(-hw, -1.1);
  ctx.bezierCurveTo(-hw * 0.82, 2.8, -hw * 0.24, 2.7, 0, -0.8);
  ctx.bezierCurveTo(hw * 0.24, 2.7, hw * 0.82, 2.8, hw, -1.1);
  ctx.lineWidth = 2.95;
  ctx.stroke();
  ctx.restore();
}

// 镜头拉远时，椅面与身体共用一条水平滑行轨迹。起步、刹车时头部随惯性轻微侧倾。
const slideMs = WORK_CAMERA_SETTLE_MS;

function slidePose(show: ShowHeadData, gifToScene: DOMMatrix, ms: number) {
  const target = WORK_EXACT_FRAMES[0];
  const start = workToSceneInv.multiply(gifToScene);
  const p = smoothStep(ms / slideMs);
  const cx = mix(start.a * show.cx + start.e, 131, p);
  const cy = mix(start.d * show.cy + start.f, 105, p);
  const tilt = -2.2 * bell(ms, 0, 155, 316) + 1.6 * bell(ms, 316, 430, slideMs);
  const pose = new DOMMatrix().translate(cx, cy).rotate(tilt).translate(-cx, -cy);
  const scale = mix(start.a, 1, p);
  const point = (from: readonly number[], to: readonly number[], i = 0): Pt => {
    const x = mix(start.a * from[i] + start.e, to[i], p);
    const y = mix(start.d * from[i + 1] + start.f, to[i + 1], p);
    return [pose.a * x + pose.c * y + pose.e, pose.b * x + pose.d * y + pose.f];
  };
  const size = (a: number, b: number) => mix(a * start.a, b, p);
  const ellipse = (a: readonly number[] | EarSpec, b: readonly number[]): BubuEarSpec['outer'] => [
    ...point([a[0], a[1]], b), size(a[2], b[2]), size(a[3], b[3]), mix(a[4] ?? 0, b[4], p) + tilt * Math.PI / 180,
  ];
  const [far, near] = show.bEars!;
  const [x, y, rx, ry, angle] = far;
  const fromEar = showNearEar(near, false);
  const toEar = target.bubuRightEar;
  const curve = (from: readonly number[], to: readonly number[]) => {
    const result = [];
    for (let i = 0; i < to.length; i += 2) result.push(...point(from, to, i));
    return result;
  };
  const eye = (a: readonly number[], b: readonly number[]): WorkFrameExactSpec['leftEye'] =>
    [...point(a, b), size(a[2], b[2]), size(a[3], b[3])];
  const headShape = target.headShape.map((seg, i) => curve(show.segs[i], seg));
  const jaw = headShape[7];
  const reach = smoothStep((ms - (slideMs - 180)) / 180);
  const release = smoothStep((ms - 763) / (readyMs - 763));
  const left = mix(cx - 38 * scale, mix(93, 66.5, release), reach);
  const right = mix(cx + 45 * scale, 166, reach);
  const spec: WorkFrameExactSpec = {
    ...target, headShape,
    yierLeftEar: ellipse(show.yEars![0], target.yierLeftEar),
    yierRightEar: ellipse(show.yEars![1], target.yierRightEar),
    bubuLeftEar: {
      outer: ellipse(far, target.bubuLeftEar.outer),
      inner: ellipse([x, y + (far[6] ?? 0.6), rx - 6.7, ry - 6.7, angle], target.bubuLeftEar.inner),
    },
    bubuRightEar: {
      rim: curve(fromEar.rim, toEar.rim),
      cup: curve(fromEar.cup, toEar.cup),
      root: point(fromEar.root, toEar.root),
    },
    bubuChinMaskBox: [left, jaw[5] - 22 * scale, right - left, 48 * scale],
    leftEye: eye(show.le!.p, target.leftEye), rightEye: eye(show.re!.p, target.rightEye),
    mouth: point(show.m!, target.mouth),
    yierLeftBlush: ellipse(show.lb!, target.yierLeftBlush),
    yierRightBlush: ellipse(show.rb!, target.yierRightBlush),
    bubuLeftBlush: ellipse(show.lb!, target.bubuLeftBlush),
    bubuRightBlush: ellipse(show.rb!, target.bubuRightBlush),
  };
  const collar = new DOMMatrix().translate(jaw[4], jaw[5]).scale(scale).translate(-131, -169.3);
  const tongue = (ctx: CanvasRenderingContext2D) => {
    const remain = 1 - smoothStep((ms - 55) / 200);
    const [x, y] = spec.mouth;
    const [mx, my, width] = show.m!;
    const [tx, ty, rx, ry] = show.t!;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    if (remain > 0.05) {
      const angle = Math.atan2(show.re!.p[1] - show.le!.p[1], show.re!.p[0] - show.le!.p[0]);
      drawTongueMouth(ctx, [0, 0, width], [(tx - mx) * remain, (ty - my) * remain, rx, ry * remain], angle * remain);
    } else drawWorkSmile(ctx, [0, 0]);
    ctx.restore();
  };
  return { spec, collar, tongue, reveal: smoothStep(ms / 160), cx, chin: jaw[5], scale, reach, release, stroke: size(3.5, workStroke) };
}

type SlidePose = ReturnType<typeof slidePose>;

function drawSlidingBody(ctx: CanvasRenderingContext2D, character: Character, pose: SlidePose): void {
  const { cx, chin, scale, release } = pose;
  const spec = WORK_EXACT_FRAMES[0];
  ctx.save();
  ctx.translate(cx, chin);
  ctx.scale(scale, scale);
  ctx.translate(-131, -169.3);
  ctx.save();
  ctx.globalAlpha *= pose.reveal;
  drawWorkChair(ctx, character, { scale, chin });
  ctx.restore();
  ctx.lineWidth = pose.stroke / scale;
  ctx.fillStyle = colors[character].fur;
  ctx.fill(new Path2D(spec.torsoFillPath));
  ctx.stroke(new Path2D(spec.backEdgePath));
  if (release < 0.5) ctx.stroke(new Path2D('M91 156 L98 196 Q145 203 196 196'));
  ctx.restore();
}

// 双爪先放在身前，靠近工位后远爪搭住盖沿，近爪扶稳底座。
function drawSlidingPaws(
  ctx: CanvasRenderingContext2D, character: Character, pose: SlidePose, ms: number, lid: LaptopPose,
): void {
  const { cx, chin, scale, reach, release } = pose;
  const spec = WORK_EXACT_FRAMES[0];
  const fx = mix(cx - 30 * scale, mix(lid.gripX, 79, release), reach);
  const fy = mix(chin + 15 * scale, mix(lid.gripY + 2, 165, release), reach);
  ctx.fillStyle = colors[character].fur;
  const r = (12 - 2.5 * reach) * scale;
  const far = new Path2D();
  far.moveTo(mix(fx - r, 66.5, release), mix(fy + 4, 164, release));
  far.bezierCurveTo(
    mix(fx - r * 1.25, 67.8, release), mix(fy - r * 1.6, 148.5, release),
    mix(fx + r, 85.2, release), mix(fy - r * 1.35, 149.8, release),
    mix(fx + r, 95.5, release), mix(fy + 3, 172.5, release),
  );
  far.quadraticCurveTo(fx + r * 0.7, fy + r * 1.8, fx - r * 0.75, fy + r);
  far.quadraticCurveTo(fx - r, fy + r * 0.85, fx - r, fy + 4);
  ctx.fill(far);
  ctx.stroke(far);

  const brace = 1 - smoothStep((ms - 663) / 216);
  const sx = mix(cx + 45 * scale, 176.5, reach);
  const sy = mix(chin - 4 * scale, 163, reach);
  const tipX = mix(cx + 14 * scale, 132.2 + 19 * brace, reach);
  const tipY = mix(chin + 14 * scale, 187 - 4 * brace, reach);
  const near = new Path2D();
  near.moveTo(sx, sy);
  near.bezierCurveTo(mix(sx, tipX, 0.43), sy + 6.8 * scale, tipX + 0.3, tipY - 12.5 * scale, tipX, tipY);
  near.bezierCurveTo(tipX - 0.2, tipY + 10.2 * scale, tipX + 13.3 * scale, tipY + 11.2 * scale, tipX + 25.8 * scale, tipY + 7.2 * scale);
  near.quadraticCurveTo(mix(sx, 163.5 + 13 * brace, reach), tipY + 6 * scale, mix(sx + 4, 169 + 12 * brace, reach), tipY + 8.5 * scale);
  near.lineTo(mix(cx + 64 * scale, 188.5, reach), mix(chin + 27 * scale, 197.2, reach));
  const edge = new Path2D(near);
  near.lineTo(sx + 2 * scale, sy + 4 * scale);
  ctx.fill(near);
  ctx.stroke(edge);
  if (reach === 1) {
    ctx.stroke(new Path2D(spec.backEdgePath));
    ctx.beginPath();
    ctx.moveTo(101.5, 186.8);
    ctx.lineTo(tipX + 0.3, 190.5);
    ctx.stroke();
  }
}

// 开盖收手后短暂停在第 0 帧，再按两个原 GIF 各自的延时播放。
const readyMs = WORK_TRANSITION_MS - 33;

interface GuestStrip {
  readonly context: CanvasRenderingContext2D;
  readonly transform: DOMMatrix;
  readonly guest: Character;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  filled: number;
  frame: number;
}

const maxGuestPixels = 2 * 1024 * 1024; // up to 8 MiB of RGBA pixels across all four poses
let guestStrip: GuestStrip | undefined;

export function releaseGuestStrip(): void {
  if (!guestStrip) return;
  guestStrip.context.canvas.width = 0;
  guestStrip = undefined;
}

function workIndex(character: Character, ms: number): number {
  return Math.floor(Math.max(0, ms - WORK_TRANSITION_MS) / workFramePeriodMs(character)) % WORK_EXACT_FRAMES.length;
}

// Borrow the blank scene on each pose's first visit. Moving the origin to a
// smaller canvas changes WebKit's antialiasing. The work artwork is in local
// positive coordinates, so keep only the region from its origin to the corner.
export function prepareWorkGuest(ctx: CanvasRenderingContext2D, guest: Character, ms: number): GuestStrip | undefined {
  if (ms < readyMs || ctx.globalAlpha !== 1 || ctx.globalCompositeOperation !== 'source-over') return;
  const t = ctx.getTransform();
  if (t.b || t.c || t.a <= 0 || t.d <= 0) return;
  const x = Math.max(0, Math.floor(t.e + t.a * WORK_ORIGIN_X) - 2);
  const y = Math.max(0, Math.floor(t.f + t.d * WORK_ORIGIN_Y) - 2);
  const width = ctx.canvas.width - x;
  const height = ctx.canvas.height - y;
  let strip = guestStrip;
  const prev = strip?.transform;
  if (!strip || !prev || strip.guest !== guest || strip.width !== width || strip.height !== height ||
      prev.a !== t.a || prev.d !== t.d || prev.e !== t.e || prev.f !== t.f) {
    releaseGuestStrip();
    if (width <= 0 || height <= 0 || width * height * WORK_EXACT_FRAMES.length > maxGuestPixels) return;
    const canvas = document.createElement('canvas');
    canvas.width = width * WORK_EXACT_FRAMES.length;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    strip = { context, transform: t, guest, x, y, width, height, filled: 0, frame: 0 };
    guestStrip = strip;
  }
  const i = workIndex(guest, ms);
  strip.frame = i;
  if (!(strip.filled & (1 << i))) {
    ctx.save();
    ctx.transform(workToScene.a, 0, 0, workToScene.d, workToScene.e, workToScene.f);
    drawExactMirroredWorkFrame(ctx, guest, i);
    ctx.resetTransform();
    strip.context.drawImage(ctx.canvas, x, y, width, height, i * width, 0, width, height);
    ctx.clearRect(x, y, width, height);
    ctx.restore();
    strip.filled |= 1 << i;
  }
  return strip;
}

export function paintWorkGuest(ctx: CanvasRenderingContext2D, strip: GuestStrip): void {
  const { x, y, width, height, frame } = strip;
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(strip.context.canvas, frame * width, 0, width, height, x, y, width, height);
  ctx.restore();
}

export function drawEmergerMirroredWork(
  ctx: CanvasRenderingContext2D, character: Character, show: ShowHeadData, gifToScene: DOMMatrix, ms: number,
): void {
  ctx.save();
  ctx.transform(workToScene.a, 0, 0, workToScene.d, workToScene.e, workToScene.f);
  if (ms >= readyMs) {
    drawExactMirroredWorkFrame(ctx, character, workIndex(character, ms));
    ctx.restore();
    return;
  }
  const pose = slidePose(show, gifToScene, ms);
  const spec = WORK_EXACT_FRAMES[0];
  const deskOffset = (scene.width - WORK_ORIGIN_X) / WORK_SCENE_SCALE * (1 - smoothStep((ms - 156) / 353));
  const open = smoothStep((ms - slideMs - 5) / 315);
  const lid = laptopPose(open);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = pose.stroke;
  drawSlidingBody(ctx, character, pose);
  drawWorkHead(ctx, character, pose.spec, pose.stroke, bell(ms, 174, 226, 289),
    smoothStep((ms - 655) / 220), pose.collar, pose.tongue);
  ctx.save();
  ctx.translate(deskOffset, 0);
  ctx.lineWidth = workStroke;
  ctx.fillStyle = character === '布布' ? '#a5e2fb' : '#feadd1';
  ctx.fill(lid.deck);
  ctx.clip(lid.deck);
  drawExactKeyboardDeck(ctx, character, spec.laptop);
  ctx.restore();
  drawSlidingPaws(ctx, character, pose, ms, lid);
  ctx.translate(deskOffset, 0);
  drawLaptopFront(ctx, character, spec.laptop, spec.mouseOffset, open === 1 ? undefined : lid);
  ctx.restore();
}
