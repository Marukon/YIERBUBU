import type { Character } from './bearScene';
import { highFiveMs, reviewMs } from './entranceMotion';
import { exitMs } from './exitMotion';

export type TeamPhase = 'entering' | 'working' | 'reviewing' | 'highFive' | 'exiting' | 'abortShow';

export const soloIntroMs = 280;
export const firstShowFrameMs = 360;
export const showStepFrameMs = 90;
export const showFrameCount = 40;
export const showPhaseMs = firstShowFrameMs + (showFrameCount - 1) * showStepFrameMs; // 3870ms
export const showEndMs = soloIntroMs + showPhaseMs; // 4150ms
export const workTransitionMs = 920;
export const teamWorkStartMs = showEndMs + workTransitionMs; // 5070ms
export const guestExitMs = exitMs; // 2700ms
export const abortShowMs = 360;
export const teamRaiseDurationMs = 1_820; // 与 aiRaise.ts 的 raiseDurationMs 一致
export { highFiveMs, reviewMs };

export function workFramePeriodMs(guest: Character): number {
  return guest === '布布' ? 70 : 80;
}

/**
 * 将右侧 work 动画对齐到指定帧（#0 用于 teamReview，布布 #1 / 一二 #2 用于 teamHighFive），
 * 最多等待不到一个 4 帧循环（≤ 280ms / 320ms）。
 */
export function alignWorkMs(workElapsedMs: number, guest: Character, targetFrame: 0 | 1 | 2 | 3): number {
  const safe = Math.max(0, workElapsedMs);
  const period = workFramePeriodMs(guest);
  const cycle = 4 * period;
  const targetOffset = targetFrame * period;
  const phase = safe % cycle;
  const delta = (targetOffset - phase + cycle) % cycle;
  return safe + delta;
}

export interface TeamSnapshot {
  readonly phase: TeamPhase;
  /** 从 teamCode 启动至今的毫秒数 */
  readonly elapsedMs: number;
  /** 当前阶段内经过的毫秒数 */
  readonly phaseElapsedMs: number;
  /** 扣除 review 暂停后，右侧 work 动画所处的 afterShowMs（用于保持 work 相位连续） */
  readonly workAfterShowMs: number;
  /** 进入 abortShow 时冻结的 Show 毫秒数 */
  readonly frozenShowMs: number;
  /** 进入 highFive 时锁定左侧最后一拍的时间（用于平滑抬手） */
  readonly highFiveAtWorkMs: number;
  /** 若协作期间收到审批提示，左侧主机在双人画面内举爪提醒的进度毫秒数 */
  readonly attentionElapsedMs: number | null;
  readonly description: string;
}

const phaseDescriptions: Record<TeamPhase, string> = {
  entering: '正在和伙伴准备协作',
  working: '正在和伙伴协作打字',
  reviewing: '正在和伙伴协作思考',
  highFive: '正在和伙伴击掌庆祝',
  exiting: '伙伴正在蹬桌下班',
  abortShow: '正在回到单人工作',
};

export class TeamSession {
  private phase: TeamPhase = 'entering';
  private phaseStartedAt: number;
  private reviewAccumMs = 0;
  private pendingReviewAt: number | null = null;
  private pendingHighFiveAt: number | null = null;
  private queuedReview = false;
  private queuedHighFive = false;
  private frozenShowMs = 0;
  private highFiveAtWorkMs = 0;
  private attentionStartedAt: number | null = null;
  private queuedAttention = false;
  private done = false;

  constructor(
    public readonly guest: Character,
    public readonly startedAt: number,
  ) {
    this.phaseStartedAt = startedAt;
  }

  get currentPhase(): TeamPhase {
    return this.phase;
  }

  get isFinished(): boolean {
    return this.done;
  }

  get isHighFivePendingOrPlaying(): boolean {
    return this.queuedHighFive || this.pendingHighFiveAt !== null || this.phase === 'highFive';
  }

  get isStopping(): boolean {
    return this.phase === 'exiting' || this.phase === 'abortShow';
  }

  private workElapsedAt(t: number): number {
    return Math.max(0, t - this.startedAt - teamWorkStartMs - this.reviewAccumMs);
  }

  private scheduleAlignedReview(now: number): void {
    const workElapsed = this.workElapsedAt(now);
    const aligned = alignWorkMs(workElapsed, this.guest, 0);
    this.pendingReviewAt = now + (aligned - workElapsed);
  }

  private scheduleAlignedHighFive(now: number): void {
    const workElapsed = this.workElapsedAt(now);
    const targetFrame: 1 | 2 = this.guest === '布布' ? 1 : 2;
    const aligned = alignWorkMs(workElapsed, this.guest, targetFrame);
    this.pendingHighFiveAt = now + (aligned - workElapsed);
  }

  canAcceptReview(now: number): boolean {
    this.advance(now);
    if (this.done) return false;
    return (this.phase === 'entering' || this.phase === 'working')
      && !this.queuedReview && this.pendingReviewAt === null
      && !this.queuedHighFive && this.pendingHighFiveAt === null;
  }

  triggerReview(now: number): boolean {
    if (!this.canAcceptReview(now)) return false;
    if (this.phase === 'entering') {
      this.queuedReview = true;
    } else {
      this.scheduleAlignedReview(now);
      this.advance(now);
    }
    return true;
  }

  canAcceptHighFive(now: number): boolean {
    this.advance(now);
    if (this.done) return false;
    return (this.phase === 'entering' || this.phase === 'working' || this.phase === 'reviewing')
      && !this.queuedHighFive && this.pendingHighFiveAt === null;
  }

  triggerHighFive(now: number): boolean {
    if (!this.canAcceptHighFive(now)) return false;
    this.queuedReview = false;
    this.pendingReviewAt = null;
    this.queuedAttention = false;
    if (this.phase === 'entering' || this.phase === 'reviewing') {
      this.queuedHighFive = true;
    } else {
      this.scheduleAlignedHighFive(now);
      this.advance(now);
    }
    return true;
  }

  /**
   * 协作期间收到权限审批（方案 A）：不赶走右侧同伴，由左侧主机在双人画面内直接举爪提醒。
   */
  triggerAttention(now: number): boolean {
    this.advance(now);
    if (this.done || this.isStopping || this.phase === 'highFive') return false;
    if (this.phase === 'entering') {
      this.queuedAttention = true;
    } else {
      this.attentionStartedAt = now;
    }
    return true;
  }

  clearAttention(): void {
    this.queuedAttention = false;
    this.attentionStartedAt = null;
  }

  /**
   * 收到 pet-ai-team-stop（失败、取消、过期或关闭协作开关）时按选项 A 播放退场动画回到单人。
   */
  stop(now: number): void {
    this.advance(now);
    if (this.done || this.phase === 'exiting' || this.phase === 'abortShow') return;
    this.queuedReview = false;
    this.queuedHighFive = false;
    this.pendingReviewAt = null;
    this.pendingHighFiveAt = null;
    this.queuedAttention = false;
    this.attentionStartedAt = null;
    const elapsed = Math.max(0, now - this.startedAt);
    if (this.phase === 'entering' && elapsed < showEndMs) {
      this.frozenShowMs = elapsed;
      this.phase = 'abortShow';
      this.phaseStartedAt = now;
      return;
    }
    this.phase = 'exiting';
    this.phaseStartedAt = now;
  }

  advance(now: number): TeamSnapshot | null {
    if (this.done) return null;
    for (let guard = 0; guard < 8; guard++) {
      if (this.phase === 'entering') {
        const workStartAt = this.startedAt + teamWorkStartMs;
        if (now < workStartAt) break;
        this.phase = 'working';
        this.phaseStartedAt = workStartAt;
        if (this.queuedAttention) {
          this.queuedAttention = false;
          this.attentionStartedAt = workStartAt;
        }
        if (this.queuedHighFive) {
          this.queuedHighFive = false;
          this.scheduleAlignedHighFive(workStartAt);
        } else if (this.queuedReview) {
          this.queuedReview = false;
          this.scheduleAlignedReview(workStartAt);
        }
        continue;
      }

      if (this.phase === 'working') {
        if (this.pendingHighFiveAt !== null && now >= this.pendingHighFiveAt) {
          const at = this.pendingHighFiveAt;
          this.pendingHighFiveAt = null;
          this.queuedAttention = false;
          this.attentionStartedAt = null;
          this.highFiveAtWorkMs = Math.max(0, at - this.startedAt - showEndMs);
          this.phase = 'highFive';
          this.phaseStartedAt = at;
          continue;
        }
        if (this.pendingReviewAt !== null && now >= this.pendingReviewAt) {
          const at = this.pendingReviewAt;
          this.pendingReviewAt = null;
          this.phase = 'reviewing';
          this.phaseStartedAt = at;
          continue;
        }
        break;
      }

      if (this.phase === 'reviewing') {
        const endAt = this.phaseStartedAt + reviewMs;
        if (now < endAt) break;
        this.reviewAccumMs += reviewMs;
        this.phase = 'working';
        this.phaseStartedAt = endAt;
        if (this.queuedHighFive) {
          this.queuedHighFive = false;
          this.scheduleAlignedHighFive(endAt);
        }
        continue;
      }

      if (this.phase === 'highFive') {
        const endAt = this.phaseStartedAt + highFiveMs;
        if (now < endAt) break;
        this.phase = 'exiting';
        this.phaseStartedAt = endAt;
        continue;
      }

      if (this.phase === 'exiting') {
        if (now >= this.phaseStartedAt + guestExitMs) {
          this.done = true;
          return null;
        }
        break;
      }

      if (this.phase === 'abortShow') {
        if (now >= this.phaseStartedAt + abortShowMs) {
          this.done = true;
          return null;
        }
        break;
      }
    }

    if (this.attentionStartedAt !== null && now - this.attentionStartedAt >= teamRaiseDurationMs) {
      this.attentionStartedAt = null;
    }
    const attentionElapsedMs = this.attentionStartedAt !== null
      ? Math.max(0, now - this.attentionStartedAt)
      : null;

    const elapsedMs = Math.max(0, now - this.startedAt);
    const phaseElapsedMs = Math.max(0, now - this.phaseStartedAt);
    const rawAfterShow = Math.max(0, elapsedMs - showEndMs);
    const workAfterShowMs = this.phase === 'working'
      ? Math.max(workTransitionMs, rawAfterShow - this.reviewAccumMs)
      : rawAfterShow;

    return {
      phase: this.phase,
      elapsedMs,
      phaseElapsedMs,
      workAfterShowMs,
      frozenShowMs: this.frozenShowMs,
      highFiveAtWorkMs: this.highFiveAtWorkMs,
      attentionElapsedMs,
      description: attentionElapsedMs !== null ? '正在协作中举爪提醒' : phaseDescriptions[this.phase],
    };
  }
}
