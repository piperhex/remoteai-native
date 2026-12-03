export const searchEngines = [
  { id: 'google', label: 'market.browserSearchGoogle', url: 'https://www.google.com/search', parameter: 'q' },
  { id: 'baidu', label: 'market.browserSearchBaidu', url: 'https://www.baidu.com/s', parameter: 'wd' },
  { id: 'bing', label: 'market.browserSearchBing', url: 'https://www.bing.com/search', parameter: 'q' },
  { id: 'duckduckgo', label: 'market.browserSearchDuckDuckGo', url: 'https://duckduckgo.com/', parameter: 'q' },
] as const;
export interface CustomSearchEngine { id: string; name: string; template: string }
export type SearchEngine = typeof searchEngines[number]['id'] | CustomSearchEngine;
export const DEFAULT_SEARCH_ENGINE = 'google';
export const SEARCH_PLACEHOLDER = '%s';

export function validSearchTemplate(template: string): boolean {
  const authority = /^https?:\/\/([^/?#]+)/i.exec(template)?.[1];
  if (!authority || authority.includes(SEARCH_PLACEHOLDER) || /[\s\\]/.test(template)) return false;
  try {
    const url = new URL(template);
    return !url.username && !url.password && template.includes(SEARCH_PLACEHOLDER);
  } catch { return false; }
}

export const searchEngine = (id: unknown, custom: readonly CustomSearchEngine[] = []): SearchEngine =>
  searchEngines.find(engine => engine.id === id)?.id ?? custom.find(engine => engine.id === id) ?? DEFAULT_SEARCH_ENGINE;

export const searchEngineId = (engine: SearchEngine) => typeof engine === 'string' ? engine : engine.id;

export function searchUrl(query: string, engine: SearchEngine): URL {
  if (typeof engine !== 'string') return new URL(engine.template.replaceAll(SEARCH_PLACEHOLDER, encodeURIComponent(query)));
  const selected = searchEngines.find(entry => entry.id === engine) ?? searchEngines[0];
  const url = new URL(selected.url);
  url.searchParams.set(selected.parameter, query);
  return url;
}
