import { manualHelpSchedule, TeamSession, type TeamSnapshot } from '../../teamMotion';
import { approach } from '../../pawSolver';
import { findPartner } from '../catalog';
import type { CollaborationSession } from '../types';
import { BUILTIN_PACK_ID, BUILTIN_PACK_SUMMARY, refToLegacyCharacter } from './catalog';

export interface BuiltinCollaborationPose {
  readonly snapshot: TeamSnapshot;
  readonly liveActive: boolean;
  readonly liveBlend: number;
}

export function startBuiltinCollaboration(
  memberId: string, actionId: string, startedAt: number,
  holdUntil: (pose: TeamSnapshot, start: number) => number,
): CollaborationSession | undefined {
  if (actionId !== 'teamCode' && actionId !== 'partnerHelp') return;
  const guest = refToLegacyCharacter(findPartner([BUILTIN_PACK_SUMMARY], { packId: BUILTIN_PACK_ID, memberId }));
  if (!guest) return;
  let lastFrameAt = startedAt;
  let liveBlend = 0;
  const session = new TeamSession(guest, startedAt, actionId === 'partnerHelp' ? manualHelpSchedule : undefined);
  return {
    get isStopping() { return session.isStopping; },
    get isFinishing() { return session.isHighFivePendingOrPlaying; },
    request(id, now) {
      switch (id) {
        case 'teamReview': return session.triggerReview(now);
        case 'teamHighFive': return session.triggerHighFive(now);
        case 'aiRaise': return session.triggerAttention(now);
        default: return false;
      }
    },
    clearAttention: () => session.clearAttention(),
    stop: now => session.stop(now),
    advance(now, liveActive, lastActivityAt) {
      const snapshot = session.advance(now);
      if (!snapshot) return null;
      // Blend back to automatic typing only after the user's last stroke settles.
      const recent = lastActivityAt > startedAt && now - lastActivityAt < 1200;
      const seconds = Math.min(50, Math.max(0, now - lastFrameAt)) / 1000;
      lastFrameAt = now;
      liveBlend = approach(liveBlend, liveActive || recent ? 1 : 0, 1 - Math.exp(-8 * seconds), 0.01);
      const pose: BuiltinCollaborationPose = { snapshot, liveActive, liveBlend };
      const rawHoldUntil = holdUntil(snapshot, startedAt);
      const nextDue = session.nextScheduledAt();
      const clampedHoldUntil = Number.isFinite(nextDue) && rawHoldUntil > nextDue ? nextDue : rawHoldUntil;
      return { pose, description: snapshot.description, holdUntil: clampedHoldUntil };
    },
  };
}
