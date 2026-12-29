import english from './locales/en.json';
import traditional from './locales/zh-TW.json';

export type Language = 'zh-CN' | 'zh-TW' | 'en';
const translations: Record<Exclude<Language, 'zh-CN'>, typeof english> = {
  'zh-TW': traditional, en: english,
};

export function languageOf(value?: string): Language {
  return value === 'en' || value === 'zh-TW' ? value : 'zh-CN';
}

export let language: Language = 'zh-CN';

export function hasMessage(source: string): source is keyof typeof english {
  return Object.prototype.hasOwnProperty.call(english, source);
}

export function t(source: string): string {
  return language !== 'zh-CN' && hasMessage(source) ? translations[language][source] : source;
}

export function named(source: string, name: string): string {
  return t(source).replace('{name}', () => name);
}

// Capture only the original HTML. Never translate user content or replace form controls.
export function bindPageLanguage() {
  const render: (() => void)[] = [];
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const source = text.data.trim();
    if (!hasMessage(source)) continue;
    const original = text.data;
    render.push(() => { text.data = original.replace(source, () => t(source)); });
  }
  for (const element of document.querySelectorAll('[aria-label]')) {
    const source = element.getAttribute('aria-label')!;
    if (hasMessage(source)) render.push(() => element.setAttribute('aria-label', t(source)));
  }
  return (value?: string) => {
    const next = languageOf(value);
    if (next === language) return;
    language = next;
    document.documentElement.lang = next;
    for (const update of render) update();
  };
}
