import { tauri } from './desktopApi';
import type { ActionKind, AiPreferences, AiSnapshot, AiSwitch } from './aiReminders';
import { BUILTIN_BUBU_ACTIONS, BUILTIN_YIER_ACTIONS } from './characters/builtin/actions';

// Saved values identify the intent, even when a character uses a fallback.
const reactions = [
  ['aiThink', '思考'], ['aiType', '工作'], ['aiRaise', '提醒'],
  ['aiCelebrate', '庆祝'], ['aiFrustrated', '失落'],
] as const;

export async function loadAiSettings() {
  if (!tauri) return;
  const panel = document.querySelector<HTMLFieldSetElement>('#ai-settings')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const controls = [...panel.querySelectorAll<HTMLInputElement>('input[data-ai]')];
  const actions = panel.querySelector<HTMLElement>('#ai-actions')!;
  const choices = [...actions.querySelectorAll<HTMLSelectElement>('select[data-ai-action]')];
  const clear = panel.querySelector<HTMLButtonElement>('button')!;
  // Keep in sync with ReactionChoice. A new menu item is not automatically
  // safe to play from a hook, or necessarily accepted by the backend.
  const menuChoices = new Set(['tea', 'boba', 'cola', 'noodle', 'drumstick', 'cookie', 'cheekRub', 'stretch', 'whistle']);
  const menu = BUILTIN_YIER_ACTIONS.filter(action => menuChoices.has(action.id) && action.interruptible !== false
    && action.triggers.some(trigger => trigger.type === 'menu')
    && BUILTIN_BUBU_ACTIONS.some(other => other.id === action.id && other.interruptible !== false
      && other.triggers.some(trigger => trigger.type === 'menu')));
  for (const choice of choices) {
    choice.add(new Option('不播放', 'none'));
    for (const [id, label] of reactions) choice.add(new Option('自动 · ' + label, id));
    for (const action of menu) choice.add(new Option(action.label ?? action.id, action.id));
  }
  const api = tauri.core;
  let saved: AiPreferences;

  function display(preferences: AiPreferences) {
    saved = preferences;
    const enabled = saved.codex || saved.claude;
    for (const input of controls) {
      const key = input.dataset.ai as AiSwitch;
      input.checked = Boolean(saved[key]);
      input.disabled = (key === 'reactions' && (!enabled || !saved.actions)) || (key === 'team' && !enabled)
        || (key === 'actionsOnly' && (!enabled || !saved.reactions || saved.actionsOnly === undefined));
    }
    actions.hidden = !enabled || !saved.reactions || !saved.actions;
    for (const choice of choices) {
      const id = saved.actions?.[choice.dataset.aiAction as ActionKind];
      choice.disabled = id === undefined;
      choice.value = id && [...choice.options].some(option => option.value === id) ? id : 'none';
    }
    clear.disabled = !enabled;
  }

  try {
    const snapshot = await api.invoke<AiSnapshot>('ai_status');
    if (!snapshot) return;
    display(snapshot.preferences);
    panel.hidden = false;
  } catch (error) {
    if (String(error).includes('ai_status')) return; // Older desktop backend.
    panel.hidden = false;
    panel.disabled = true;
    status.textContent = '无法读取 AI 联动设置，请检查本机事件通道。';
    return;
  }

  async function change(preferences?: AiPreferences) {
    panel.disabled = true;
    try {
      const next = preferences
        ? await api.invoke<AiSnapshot>('set_ai_preferences', { preferences })
        : await api.invoke<AiSnapshot>('clear_ai_sessions', { tool: null });
      display(next.preferences);
      status.textContent = preferences ? '已保存。' : '已清除桌宠提醒，原任务继续运行。';
    } catch {
      display(saved);
      status.textContent = '未能更新，请重试。';
    } finally {
      panel.disabled = false;
    }
  }

  for (const input of controls) {
    input.addEventListener('change', () => void change({ ...saved, [input.dataset.ai!]: input.checked }));
  }
  for (const choice of choices) {
    choice.addEventListener('change', () => {
      if (saved.actions) void change({ ...saved, actions: { ...saved.actions, [choice.dataset.aiAction!]: choice.value } });
    });
  }
  clear.addEventListener('click', () => void change());
}
