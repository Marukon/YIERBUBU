import { named, t } from './i18n';
import { tauri } from './desktopApi';
import { fillRoundRect, oval, scene } from './drawUtils';

type Tool = 'codex' | 'claude';
export type ActionKind = 'start' | 'typing' | 'command' | 'testing' | 'attention' | 'end' | 'passed' | 'failed';
type Kind = ActionKind | 'join' | 'leave' | 'resume' | 'cancel' | 'runfailed' | 'checkfailed' | 'toolfailed';
export type AiSwitch = Tool | 'reactions' | 'team' | 'actionsOnly';
export type AiPreferences = Record<AiSwitch, boolean> & { actions?: Record<ActionKind, string> };
interface Counts { working?: number; active: number; pending: number; pendingRevision?: number; workers?: number }
export interface AiSnapshot {
  revision: number;
  preferences: AiPreferences;
  codex: Counts;
  claude: Counts;
  notice: { tool: Tool; kind: Kind } | null;
}

function sessionsRunning(active: number) {
  return active === 1 ? t('1 个会话运行中') : named('{name} 个会话运行中', String(active));
}

const labels = { codex: 'Codex', claude: 'Claude Code' };
const tools = ['codex', 'claude'] as const;
const activityLabels: Partial<Record<Kind, string>> = {
  start: '提交任务', typing: '编辑文件', command: '发起命令', testing: '发起测试',
};
const resultLabels: Partial<Record<Kind, string>> = {
  passed: '验收通过', checkfailed: '验收未通过', runfailed: '本轮失败', toolfailed: '执行出错',
};

// Preserve the selected action ID for listeners and identify approvals without temporal guesses.
export class AiReactionEvent extends CustomEvent<string> {
  constructor(readonly kind: Kind, action: string) {
    super(resultLabels[kind] ? 'pet-ai-result' : 'pet-ai-action', { detail: action });
  }
}

function actionFor(preferences: AiPreferences, kind: Kind) {
  if (!preferences.reactions || kind === 'join' || kind === 'leave' || kind === 'resume' || kind === 'cancel') return;
  const choice = preferences.actions?.[kind === 'checkfailed' || kind === 'runfailed' || kind === 'toolfailed' ? 'failed' : kind];
  return choice === 'none' ? undefined : choice;
}

// Each update is a complete snapshot. Subscribe before requesting the initial
// state so a slow startup response cannot replace a newer permission prompt.
export class AiReminders {
  private state?: AiSnapshot;
  private hover = false;
  private lastEnded?: Tool;
  private readonly activity: Partial<Record<Tool, string>> = {};
  private transient?: { tool: Tool; until: number; revision: number };
  private occlusion?: { started: number; first: Partial<Record<Tool, number>> };

  private get actionsOnly() {
    return Boolean(this.state?.preferences.reactions && this.state.preferences.actionsOnly);
  }

  get hasSessions() {
    return !this.actionsOnly && Boolean(this.state && (this.state.codex.active || this.state.claude.active));
  }
  private bubble?: { text: string; tool: Tool; kind: Kind };
  private timer?: number;
  private lastStart = -Infinity;
  private lastWork = -Infinity;
  private reaction?: { tool: Tool; kind: Kind };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly live: HTMLElement,
    private readonly render: () => void,
    private readonly canReact: () => boolean,
  ) {}

  async connect() {
    if (!tauri) return;
    await tauri.window.getCurrentWindow().listen<AiSnapshot>('pet-ai-status', ({ payload }) => this.receive(payload));
    const initial = await tauri.core.invoke<AiSnapshot>('ai_status');
    if (initial) this.receive(initial);
    this.canvas.addEventListener('pointerenter', () => this.setHover(true));
    this.canvas.addEventListener('pointerleave', () => this.setHover(false));
  }

  private setHover(value: boolean) {
    this.hover = value;
    if (this.hasSessions) this.render();
  }

  private clearBubble() {
    window.clearTimeout(this.timer);
    this.bubble = undefined;
    this.live.textContent = '';
  }

  hide(temporary: boolean) {
    if (temporary) this.occlusion ??= { started: Date.now(), first: {} };
    else this.occlusion = undefined;
    this.hover = false;
    this.clearBubble();
  }

  reveal() {
    // AppKit and WebKit may signal the same reveal. Consume it only once.
    const gap = this.occlusion;
    this.occlusion = undefined;
    const state = this.state;
    if (!gap || !state) return;
    const elapsed = Date.now() - gap.started;
    // Match the short occlusion grace period for the keyboard layers.
    if (elapsed < 0 || elapsed >= 3000) return;
    // The count alone cannot distinguish which of two requests was resolved.
    const tool = tools.find(t => {
      const first = gap.first[t];
      if (first === undefined || !state.preferences[t] || !state[t].active) return false;
      const { pending, pendingRevision = state.revision } = state[t];
      return (pending > 0 && pendingRevision >= first)
        || (this.transient?.tool === t && this.transient.revision >= first);
    });
    const action = actionFor(state.preferences, 'attention');
    if (tool && action && this.canReact()) this.react(tool, 'attention', action);
  }

  private react(tool: Tool, kind: Kind, action: string) {
    this.reaction = { tool, kind };
    // Send the action with the result so the player can validate it before
    // replacing a paired pose. Reports do not reset the group of sessions.
    this.canvas.dispatchEvent(new AiReactionEvent(kind, action));
  }

  /** 每次只保留一个计时器，用户输入结束后按最新状态恢复动作。 */
  private repeatTimer?: number;
  /** 工作结束后短暂保留打字姿势，避免短命令让姿势连续跳变。 */
  private workUntil = 0;
  /** 最近的工作类型决定重复动作，尊重各项自定义偏好。 */
  private workKind: 'command' | 'typing' | 'testing' = 'command';

  /** 只在 Codex 活跃时调度，待确认优先于工作和思考。 */
  private scheduleRepeat(delay: number) {
    window.clearTimeout(this.repeatTimer);
    // 授权提示按请求去重，等待期间不重复举手。
    if (!this.state?.preferences.codex || !this.state.preferences.reactions || !this.state.codex.active || this.state.codex.pending) return;
    this.repeatTimer = window.setTimeout(() => {
      // 等待期间可能修改动作偏好或收到其他工具的审批请求。
      const state = this.state;
      if (!state?.preferences.codex || !state.preferences.reactions || !state.codex.active) return;
      const { codex, preferences } = state;
      const working = Boolean(codex.working) || performance.now() < this.workUntil;
      const kind = working ? this.workKind : 'start';
      const choice = actionFor(preferences, kind);
      // 不抢实体键鼠、手动交互或其他工具的审批提示。
      const ready = !this.occlusion && !state.claude.pending && this.canReact();
      // 手选的菜单动作只在事件到达时播放一次，短暂的无 ID 提醒也不循环。
      const automatic = choice === 'aiThink' || choice === 'aiType';
      if (automatic && ready && (!this.transient || performance.now() >= this.transient.until)) {
        this.react('codex', kind, choice);
      }
      this.scheduleRepeat(!ready ? 850 : working ? 2650 : 5100);
    }, delay);
  }

  private receive(next: AiSnapshot) {
    if (this.state && next.revision <= this.state.revision) return;
    const prev = this.state;
    const wasActionsOnly = this.actionsOnly;
    this.state = next;
    if (this.actionsOnly && this.bubble) this.clearBubble();
    const { preferences, notice, codex, claude } = next;
    if (this.occlusion && !preferences.reactions) this.occlusion.first = {};
    const active = codex.active + claude.active;
    if (!codex.active) this.workUntil = 0;
    if (codex.active && notice?.tool === 'codex' && (notice.kind === 'typing' || notice.kind === 'command' || notice.kind === 'testing')) {
      this.workKind = notice.kind;
      this.workUntil = performance.now() + 2400;
    }
    // 无关事件不推迟动作，频繁工具调用期间也能持续播放。
    if (!prev || !codex.active || !preferences.reactions || !prev.preferences.reactions ||
        !prev.codex.active || prev.codex.pending !== codex.pending || prev.codex.working !== codex.working) {
      this.scheduleRepeat(codex.working ? 2600 : 3300);
    }
    const pending = codex.pending + claude.pending;
    const workers = (codex.workers ?? 0) + (claude.workers ?? 0);
    // Let a resolved prompt or a short turn release its dedicated pose before
    // offering an end action to the group. Other tools retain their own state.
    const owner = this.reaction?.tool;
    if (owner && (!preferences.reactions || !preferences[owner]
      || (!active && !notice)
      || (owner === notice?.tool && notice.kind === 'resume' && !pending && this.reaction?.kind === 'attention')
      || (!active && (notice?.kind === 'end' || notice?.kind === 'cancel' || notice?.kind === 'failed')))) {
      this.canvas.dispatchEvent(new Event('pet-ai-stop'));
      this.reaction = undefined;
    }

    // A separate consumer may opt into paired reactions. No session metadata
    // leaves the bridge, and no UI event ever grants permission.
    // Verification reports are independent of the current group of sessions.
    const report = notice && resultLabels[notice.kind];
    const reactionsEnabled = (preferences.codex || preferences.claude) && preferences.reactions;
    const teamEnabled = preferences.team && reactionsEnabled;
    const allowSingle = (Boolean(report) && teamEnabled) || this.canvas.dispatchEvent(new CustomEvent('pet-ai-group', {
      cancelable: true,
      detail: {
        enabled: teamEnabled, reactionsEnabled,
        active, workers, pending, kind: notice?.kind,
      },
    }));

    const now = performance.now();
    for (const tool of tools) {
      if (!next[tool].active || !preferences[tool]) {
        delete this.activity[tool];
        delete this.occlusion?.first[tool];
      }
    }
    // A second session of the same tool can start while the first still
    // waits for permission. Only a replacement turn invalidates its prompt.
    const replacement = notice?.kind === 'start' && prev && next[notice.tool].active <= prev[notice.tool].active
      ? notice.tool : undefined;
    if (this.transient && (now >= this.transient.until || !next[this.transient.tool].active
      || !preferences[this.transient.tool] || replacement === this.transient.tool)) {
      this.transient = undefined;
    }
    if (!active || !notice || (this.lastEnded && next[this.lastEnded].active)) this.lastEnded = undefined;
    if (active && notice?.kind === 'end' && !next[notice.tool].active) this.lastEnded = notice.tool;
    if (this.bubble) {
      const owner = this.bubble.tool;
      const prompt = this.bubble.kind === 'attention';
      const keepPrompt = prompt && (next[owner].pending || this.transient?.tool === owner);
      const previousPending = prev ? prev.codex.pending + prev.claude.pending : 0;
      if (!preferences[owner] || (!notice && !next[owner].active)
        || (this.bubble.kind === 'join' && !workers)
        || (this.bubble.kind === 'start' && active < 2)
        || next[owner].pending < (prev?.[owner].pending ?? 0)
        || (prompt && previousPending > 1 && pending < previousPending)
        || (notice?.tool === owner && (!next[owner].active || (notice.kind === 'start' && !keepPrompt)))) {
        this.clearBubble();
      }
    }
    if (notice && preferences[notice.tool]) {
      const { kind, tool } = notice;
      const label = labels[tool];
      const attention = kind === 'attention';
      if (activityLabels[kind] && next[tool].active) this.activity[tool] = activityLabels[kind];
      if (attention && (!next[tool].pending || (next[tool].pendingRevision ?? next.revision) < next.revision)) {
        this.transient = { tool, until: now + 5000, revision: next.revision };
      }
      const protectedPrompt = pending > 0 || Boolean(this.transient) || this.bubble?.kind === 'attention';
      let text = '';
      if (attention) {
        text = pending > 1 ? named('还有 {name} 项待确认', String(pending)) : label + ' ' + t('等你确认');
      } else if (!protectedPrompt) {
        if (report) text = label + ' ' + t(report);
        if (kind === 'failed') text = label + ' ' + t('本轮失败');
        if (kind === 'end' && (!preferences.team || !active)) text = label + ' ' + t('本轮已结束');
        if (kind === 'start' && preferences.team && active > 1) text = sessionsRunning(active);
        if (kind === 'join' && preferences.team && workers === 1) text = label + ' ' + t('开始协作');
      }
      if (text && !this.actionsOnly) {
        this.clearBubble();
        this.bubble = { text, tool, kind };
        this.live.textContent = text;
        this.timer = window.setTimeout(() => {
          this.clearBubble();
          this.render();
        }, attention ? 5000 : 2800);
      }
      const action = actionFor(preferences, kind);
      // Only an incoming approval can survive a brief Space transition.
      // Work, results and previously displayed prompts are never replayed.
      if (this.occlusion && attention && action && allowSingle) this.occlusion.first[tool] ??= next.revision;
      if (kind === 'cancel' && !next[tool].pending) delete this.occlusion?.first[tool];
      // A turn may start editing immediately. Limit repeated work without
      // suppressing that first transition or delaying an approval or result.
      const working = kind === 'typing' || kind === 'command' || kind === 'testing';
      const coolingDown = (kind === 'start' && now - this.lastStart < 8000)
        || (working && now - this.lastWork < 8000);
      if (action && allowSingle && (kind !== 'end' || !active) && (attention || !protectedPrompt)
        && !coolingDown && this.canReact()) {
        if (kind === 'start') this.lastStart = now;
        if (working) this.lastWork = now;
        this.react(tool, kind, action);
      }
    }
    // An accepted action already starts its own render. When overlays
    // are hidden there is nothing else to paint except the mode transition.
    if (wasActionsOnly !== this.actionsOnly || (!this.actionsOnly && (prev || active || this.bubble))) this.render();
  }

  paint(ctx: CanvasRenderingContext2D, transform: DOMMatrix, top: number, passThroughHover: boolean) {
    if (!this.state || this.actionsOnly) return;
    const { codex, claude } = this.state;
    const pending = codex.pending + claude.pending;
    const hovering = (this.hover || passThroughHover) && (codex.active || claude.active);
    // 运行期间常显会话数量，悬停时保留原有详细活动记录。
    const live = codex.active > 0 && !hovering && !this.bubble;
    if (!this.bubble && !pending && !hovering && !live) return;
    const lines: string[] = [];
    if (this.bubble) lines.push(this.bubble.text);
    if (live) {
      const phase = codex.pending ? '等你确认' : codex.working ? '工作中' : '思考中';
      const sessions = codex.active === 1 ? t('1 个会话') : codex.active + ' ' + t('个会话');
      lines.push('Codex · ' + sessions + ' · ' + t(phase));
    }
    if (hovering) {
      for (const tool of tools) {
        const { active, pending, workers } = this.state[tool];
        if (this.lastEnded === tool && this.bubble?.tool !== tool) lines.push(labels[tool] + ' ' + t('本轮已结束'));
        if (!active || (this.bubble?.tool === tool && this.bubble.kind === 'attention')) continue;
        const summary = pending ? pending + ' ' + t('项待确认')
          : workers ? (active === 1 ? t('1 会话') : active + ' ' + t('会话'))
            + ' · ' + (workers === 1 ? t('1 子任务') : workers + ' ' + t('子任务'))
          : sessionsRunning(active);
        const recent = !pending && this.activity[tool] ? ' · ' + named('最近{name}', t(this.activity[tool])) : '';
        lines.push(labels[tool] + ' · ' + summary + recent);
      }
    }
    ctx.save();
    ctx.setTransform(transform);
    ctx.font = '600 25px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#694338';
    let y = 6 - top;
    const right = scene.width - 10;
    for (const text of lines) {
      const width = Math.min(402, Math.ceil(ctx.measureText(text).width) + 36);
      ctx.fillStyle = '#fff9ec';
      fillRoundRect(ctx, right - width, y, width, 43, 20);
      ctx.stroke();
      ctx.fillStyle = '#493332';
      ctx.fillText(text, right - width / 2, y + 22, width - 26);
      y += 48;
    }
    if (pending) {
      ctx.fillStyle = '#b33d31';
      const x = right - 25;
      oval(ctx, x, y + 23, 25, 22);
      ctx.strokeStyle = '#fff9ec';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(pending > 99 ? '99+' : String(pending), x, y + 23, 40);
    }
    ctx.restore();
  }
}
