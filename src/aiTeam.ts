import { BUILTIN_TIMINGS } from './characters/builtin/actions';

export type TeamAction = 'teamCode' | 'teamReview' | 'teamHighFive';

/** Aggregate counts only. A worker leaving is never a parent turn ending. */
interface GroupUpdate {
  enabled: boolean;
  active: number;
  workers: number;
  pending: number;
  kind?: string;
}

export class TeamSequence {
  private paired = false;
  private reviewed = false;
  private interrupted = false;
  private quietUntil = 0;
  private active = 0;

  interrupts({ active, kind }: GroupUpdate) {
    // An end accounts for one departure. A further drop means silent expiry,
    // which can arrive in the same snapshot as an unrelated activity.
    return kind === 'failed' || kind === 'cancel' || active < this.active - (kind === 'end' ? 1 : 0);
  }

  advance(update: GroupUpdate, now: number): TeamAction | 'skip' | undefined {
    const { enabled, active, workers, pending, kind } = update;
    const previous = this.active;
    const interrupted = this.interrupts(update);
    this.active = active;
    if (!enabled || (!kind && !active)) {
      this.paired = this.reviewed = this.interrupted = false;
      return;
    }
    if (interrupted) this.interrupted = true;
    // Settings snapshots preserve the current group but never start a pose.
    if (!kind) return;
    if (pending || kind === 'attention') this.quietUntil = now + 5000;
    const quiet = this.interrupted || now < this.quietUntil;
    if (active > 0) {
      if (active < 2 && !workers) return;
      const first = !this.paired;
      this.paired = true;
      if (kind === 'testing' && !this.reviewed) {
        this.reviewed = true;
        if (!quiet) return 'teamReview';
      }
      const implicitStart = previous < 2 && active >= 2 && (kind === 'command' || kind === 'typing');
      if (first && !quiet && (kind === 'start' || kind === 'join' || implicitStart)) return 'teamCode';
      return;
    }
    const groupedEnd = this.paired && kind === 'end';
    this.paired = this.reviewed = this.interrupted = false;
    if (groupedEnd) return previous === 1 && !quiet ? 'teamHighFive' : 'skip';
  }
}

export function watchTeam(canvas: HTMLCanvasElement) {
  const group = new TeamSequence();
  const lastPlayed: Partial<Record<TeamAction, number>> = {};
  canvas.addEventListener('pet-ai-group', event => {
    const update = (event as CustomEvent<GroupUpdate>).detail;
    if (!update) return;
    const now = performance.now();
    const interrupted = group.interrupts(update);
    const action = group.advance(update, now);
    let cooledDown = false;
    if (action === 'skip') {
      // A cancelled or interrupted group must not play a normal sign-off.
      event.preventDefault();
    } else if (action) {
      if (now - (lastPlayed[action] ?? -Infinity) >= BUILTIN_TIMINGS.shortIdleCooldownMs) {
        // A player claims the phase only after it actually starts. A missing
        // animation must leave the user's single action and reminders intact.
        const request = new CustomEvent('pet-ai-team-action', { detail: action, cancelable: true });
        if (!canvas.dispatchEvent(request)) {
          lastPlayed[action] = now;
          event.preventDefault();
          return;
        }
      } else {
        cooledDown = true;
      }
    }
    // Only stop an active team session on real termination or an unaccepted phase.
    // A teamReview skipped solely due to cooldown must not terminate an active teamCode.
    // Approval prompts emit reason='approval' so persistent team scenes can raise a paw in place.
    const hardStop = action === 'skip'
      || (Boolean(action) && !(cooledDown && action === 'teamReview'))
      || !update.enabled || interrupted || Boolean(update.kind && !update.active);
    const approval = Boolean(update.pending || update.kind === 'attention');
    if (hardStop || approval) {
      canvas.dispatchEvent(new CustomEvent('pet-ai-team-stop', {
        detail: { reason: hardStop ? 'stop' : 'approval' },
      }));
    }
  });
}
