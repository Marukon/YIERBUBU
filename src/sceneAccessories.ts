import { headphonePreference, type SavedAccessoryState } from './accessories';
import type { PetPreferences } from './desktopApi';
import { HeadphoneController } from './headphoneState';

type States = Readonly<Record<string, SavedAccessoryState>>;
type PreferenceEffect = 'redraw' | 'none' | { enabled: boolean };

export class SceneAccessories {
  readonly headphones = new HeadphoneController();
  private states: States = {};
  private readonly members = new Map<string, States | null>();

  initialize(prefs: PetPreferences | undefined, now: number, blocked: boolean): void {
    this.states = prefs?.accessories ?? {};
    this.members.clear();
    const { enabled, color, model } = headphonePreference(this.states, prefs?.headphones);
    this.headphones.initFromPreference(enabled, now, blocked, color, model);
  }

  update(prefs: PetPreferences, vector: boolean, locked: boolean, exiting: boolean): PreferenceEffect {
    this.states = prefs.accessories ?? {};
    this.members.clear();
    const { enabled, color, model } = headphonePreference(this.states, prefs.headphones);
    const h = this.headphones;
    const colorChanged = h.configuredColor !== color;
    const modelChanged = h.configuredModel !== model;
    h.configuredModel = model;
    h.configuredColor = color;
    if (enabled === h.desired && !(enabled && modelChanged)) {
      return colorChanged || vector ? 'redraw' : 'none';
    }
    if (vector || locked || exiting) {
      h.desired = enabled;
      if (vector || locked) h.pausedForBlocker = enabled;
      return vector ? 'redraw' : 'none';
    }
    return { enabled };
  }

  // A preference snapshot is immutable. Both sides of a handoff can reuse
  // their own member lookup until the next preference event.
  forMember(packId: string, memberId: string): States | null {
    const prefix = `${packId}:${memberId}:`;
    const cached = this.members.get(prefix);
    if (cached !== undefined) return cached;
    let result: Record<string, SavedAccessoryState> | null = null;
    for (const [key, state] of Object.entries(this.states)) {
      if (!key.startsWith(prefix)) continue;
      result ??= Object.create(null) as Record<string, SavedAccessoryState>;
      result[key.slice(prefix.length)] = state;
    }
    this.members.set(prefix, result);
    return result;
  }
}
