import type { MarketText } from '../provider-market/i18n';
import { searchEngines, searchUrl, type SearchEngine } from './searchEngine';

const MAX_PREVIEW_CHARS = 32;

function preview(value: string) {
  const chars = Array.from(value.replace(/[\s\u0000-\u001f\u007f-\u009f]+/gu, ' ').trim());
  return chars.length <= MAX_PREVIEW_CHARS ? chars.join('') : chars.slice(0, MAX_PREVIEW_CHARS).join('') + '…';
}

export function selectionSearchLabel(t: MarketText, engine: SearchEngine, text: string) {
  const name = typeof engine === 'string'
    ? t((searchEngines.find(item => item.id === engine) ?? searchEngines[0]).label) : preview(engine.name);
  return t('market.browserSearchSelection', { engine: name, text });
}

export function selectionSearch(t: MarketText, engine: SearchEngine, text: string, open: (url: string) => void) {
  if (!text.trim()) return;
  return { label: selectionSearchLabel(t, engine, preview(text)), run: () => open(searchUrl(text, engine).href) };
}
