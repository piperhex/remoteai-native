import { localeForLanguage, type Language } from '../localization/language';
import { displayText } from '../localization/messages';

export { boardDocument } from './markup';

export function boardSettings(language: Language, dark: boolean, accent: string, muted: string) {
  const locale = language === 'en' ? 'en' : localeForLanguage(language);
  return { locale, dark, accent, muted, label: displayText('client.boards.editor') };
}

export function boardMessage(value: unknown) {
  if (!value || typeof value !== 'object' || !('type' in value)) return;
  if (value.type === 'ready' || value.type === 'failed' || value.type === 'save' || value.type === 'loaded') {
    return { type: value.type } as const;
  }
  if (value.type === 'input' && 'scene' in value && typeof value.scene === 'string') {
    return { type: value.type, scene: value.scene } as const;
  }
}
