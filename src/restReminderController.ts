import { defaultRestReminder, type RestReminderPreferences } from './desktopApi';
import { restReminderButtonDelayMs, restReminderResponseMs } from './restReminder';

type Reminder =
  | { phase: 'vector' | 'rubbing'; startedAt: number; respondBy: number | null }
  | { phase: 'closing'; rubbingElapsedMs: number; stretch: boolean }
  | { phase: 'stretching' };

export class RestReminderController {
  private reminder: Reminder | null = null;
  private dueAt = Infinity;
  private timer?: number;

  constructor(
    private preferences: Readonly<RestReminderPreferences>,
    private readonly button: HTMLButtonElement,
    private readonly canRender: () => boolean,
    private readonly render: () => void,
  ) {}

  get current() { return this.reminder; }

  due(now: number): boolean { return now >= this.dueAt; }

  pause(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
  }

  private arm(at: number): void {
    this.pause();
    if (!Number.isFinite(at) || !this.canRender()) return;
    const delay = Math.min(2_147_483_647, Math.max(1, Math.ceil(at - performance.now())));
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      if (performance.now() < at) this.arm(at);
      else this.render();
    }, delay);
  }

  resume(): void { this.arm(this.dueAt); }

  restart(now: number): void {
    this.dueAt = this.preferences.enabled ? now + this.preferences.minutes * 60_000 : Infinity;
    this.resume();
  }

  onLongIdle(now: number): void {
    if (this.preferences.enabled && this.preferences.condition === 'noFishing') this.restart(now);
  }

  updatePreferences(next = defaultRestReminder): void {
    const old = this.preferences;
    if (old.enabled === next.enabled && old.minutes === next.minutes && old.condition === next.condition) return;
    this.preferences = next;
    if (!this.reminder) this.restart(performance.now());
    else if (!next.enabled && this.reminder.phase === 'closing') this.reminder.stretch = false;
  }

  begin(phase: 'rubbing' | 'vector', now: number): void {
    this.dueAt = Infinity;
    this.reminder = { phase, startedAt: now, respondBy: null };
    this.arm(now + restReminderButtonDelayMs);
  }

  // Start the response window on the first visible button frame, even if a
  // long frame delayed the initial prompt.
  expired(now: number): boolean {
    const current = this.reminder;
    if (!current || !('respondBy' in current)) return false;
    if (current.respondBy === null && now >= current.startedAt + restReminderButtonDelayMs) {
      current.respondBy = now + restReminderResponseMs;
      this.button.hidden = false;
      this.arm(current.respondBy);
    }
    return current.respondBy !== null && now >= current.respondBy;
  }

  close(now: number, stretch: boolean): void {
    if (this.reminder?.phase !== 'rubbing') return;
    this.reminder = { phase: 'closing', rubbingElapsedMs: now - this.reminder.startedAt, stretch };
    this.button.hidden = true;
    this.pause();
  }

  startStretch(): boolean {
    if (this.reminder?.phase !== 'closing' || !this.reminder.stretch) return false;
    this.reminder = { phase: 'stretching' };
    return true;
  }

  finish(now: number): void {
    if (!this.reminder) return;
    this.reminder = null;
    this.button.hidden = true;
    this.restart(now);
  }
}
