import { t } from './i18n';
import { tauri } from './desktopApi';
import type { ActionKind, AiPreferences, AiSnapshot, AiSwitch } from './aiReminders';
import { BUILTIN_BUBU_ACTIONS, BUILTIN_YIER_ACTIONS } from './characters/builtin/actions';

// Saved values identify the intent, even when a character uses a fallback.
const reactions = [
  ['aiThink', '思考'], ['aiType', '工作'], ['aiRaise', '提醒'],
  ['aiCelebrate', '庆祝'], ['aiCrazy', '抓狂'],
] as const;

export function translateAiSettings() {
  for (const option of document.querySelectorAll<HTMLOptionElement>('#ai-actions option')) {
    const label = option.dataset.label!;
    option.textContent = option.dataset.auto ? t('自动') + ' · ' + t(label) : t(label);
  }
  for (const el of document.querySelectorAll<HTMLElement>('#ai-settings-section [data-message]')) {
    el.textContent = t(el.dataset.message!);
  }
}

export async function loadAiSettings() {
  if (!tauri) return;
  const section = document.querySelector<HTMLElement>('#ai-settings-section')!;
  const open = document.querySelector<HTMLButtonElement>('#ai-settings-open')!;
  const dialog = document.querySelector<HTMLDialogElement>('#ai-settings-dialog')!;
  const close = document.querySelector<HTMLButtonElement>('#ai-settings-close')!;
  const panel = document.querySelector<HTMLFieldSetElement>('#ai-settings')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const outsideError = section.querySelector<HTMLElement>(':scope > .ai-settings-error')!;
  const insideError = dialog.querySelector<HTMLElement>('.ai-settings-error')!;
  // A request can finish after the dialog closes. Keep both views in sync.
  function showError(message: string) {
    outsideError.dataset.message = insideError.dataset.message = message;
    outsideError.textContent = insideError.textContent = t(message);
  }
  function revealError() {
    if (!dialog.open && outsideError.textContent) outsideError.scrollIntoView({ block: 'nearest' });
  }
  const controls = [...panel.querySelectorAll<HTMLInputElement>('input[data-ai]')];
  const actions = panel.querySelector<HTMLElement>('#ai-actions')!;
  const choices = [...actions.querySelectorAll<HTMLSelectElement>('select[data-ai-action]')];
  const clear = panel.querySelector<HTMLButtonElement>('button')!;
  open.addEventListener('click', () => { if (!dialog.open) dialog.showModal(); });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    open.focus();
    revealError();
  });
  // Keep in sync with ReactionChoice. A new menu item is not automatically
  // safe to play from a hook, or necessarily accepted by the backend.
  const menuChoices = new Set(['tea', 'boba', 'cola', 'noodle', 'drumstick', 'cookie', 'cheekRub', 'stretch', 'whistle']);
  const menu = BUILTIN_YIER_ACTIONS.filter(action => menuChoices.has(action.id) && action.interruptible !== false
    && action.triggers.some(trigger => trigger.type === 'menu')
    && BUILTIN_BUBU_ACTIONS.some(other => other.id === action.id && other.interruptible !== false
      && other.triggers.some(trigger => trigger.type === 'menu')));
  for (const choice of choices) {
    function add(id: string, label: string, auto = false) {
      const option = new Option('', id);
      option.dataset.label = label;
      if (auto) option.dataset.auto = 'true';
      choice.add(option);
    }
    add('none', '不播放');
    for (const [id, label] of reactions) add(id, label, true);
    for (const action of menu) add(action.id, action.label ?? action.id);
  }
  translateAiSettings();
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
    section.hidden = false;
  } catch (error) {
    if (String(error).includes('ai_status')) return; // Older desktop backend.
    section.hidden = false;
    panel.disabled = true;
    showError('无法读取 AI 联动设置，请检查本机事件通道。');
    return;
  }

  async function change(preferences?: AiPreferences) {
    panel.disabled = true;
    status.textContent = status.dataset.message = '';
    try {
      const next = preferences
        ? await api.invoke<AiSnapshot>('set_ai_preferences', { preferences })
        : await api.invoke<AiSnapshot>('clear_ai_sessions', { tool: null });
      display(next.preferences);
      showError('');
      status.dataset.message = preferences ? '已保存。' : '已清除桌宠提醒，原任务继续运行。';
      status.textContent = t(status.dataset.message);
    } catch {
      display(saved);
      showError(preferences ? '未能保存 AI 联动设置，请重试。' : '未能清除桌宠提醒，请重试。');
      revealError();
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
