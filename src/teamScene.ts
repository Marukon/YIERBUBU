import type { WornHeadphones } from './accessories';
import type { Character, Workstation } from './bearScene';
import { drawHighFive } from './entranceHighFive';
import { exitHoldUntil } from './exit';
import { abortShowMs, showEndMs, type TeamSnapshot } from './teamMotion';
import {
  buildHostShrunkSceneTyping, drawAbortShowPhase, drawGuestExit, drawPairWorkFrame, drawShowPhase,
  partnerOf, settlePhaseMs, showHoldUntil, type HostLiveInput,
} from './teamShow';

export { partnerOf };

export function drawTeamScene(
  ctx: CanvasRenderingContext2D,
  snapshot: TeamSnapshot,
  host: Character,
  workstation: Workstation,
  worn: WornHeadphones = null,
  liveInput?: HostLiveInput,
): void {
  const guest = partnerOf(host);
  switch (snapshot.phase) {
    case 'entering': {
      if (snapshot.elapsedMs < showEndMs) {
        drawShowPhase(ctx, snapshot.elapsedMs, host, guest, workstation, worn);
        return;
      }
      drawPairWorkFrame(
        ctx,
        snapshot.elapsedMs - showEndMs,
        host,
        guest,
        workstation,
        null,
        worn,
        liveInput,
      );
      return;
    }
    case 'working': {
      drawPairWorkFrame(
        ctx,
        snapshot.workAfterShowMs,
        host,
        guest,
        workstation,
        null,
        worn,
        liveInput,
        snapshot.attentionElapsedMs,
      );
      return;
    }
    case 'reviewing': {
      drawPairWorkFrame(
        ctx,
        snapshot.workAfterShowMs,
        host,
        guest,
        workstation,
        snapshot.phaseElapsedMs,
        worn,
        liveInput,
        snapshot.attentionElapsedMs,
      );
      return;
    }
    case 'highFive': {
      const lastBeat = buildHostShrunkSceneTyping(
        host,
        workstation,
        1,
        Math.max(0, snapshot.highFiveAtWorkMs - settlePhaseMs),
      );
      drawHighFive(ctx, host, guest, workstation, snapshot.phaseElapsedMs, lastBeat, worn);
      return;
    }
    case 'exiting': {
      drawGuestExit(ctx, host, guest, workstation, snapshot.phaseElapsedMs, worn, liveInput);
      return;
    }
    case 'abortShow': {
      drawAbortShowPhase(
        ctx,
        snapshot.frozenShowMs,
        snapshot.phaseElapsedMs / abortShowMs,
        host,
        guest,
        workstation,
        worn,
      );
      return;
    }
  }
}

export function teamSceneHoldUntil(snapshot: TeamSnapshot, startedAt: number): number {
  if (snapshot.phase === 'entering') {
    const hold = showHoldUntil(snapshot.elapsedMs);
    return hold ? startedAt + hold : 0;
  }
  if (snapshot.phase === 'exiting') {
    const hold = exitHoldUntil(snapshot.phaseElapsedMs);
    if (!hold) return 0;
    const phaseStart = startedAt + snapshot.elapsedMs - snapshot.phaseElapsedMs;
    return phaseStart + hold;
  }
  return 0;
}
