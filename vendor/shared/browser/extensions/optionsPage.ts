import type { BrowserClient } from '../automation';

/** An options tab stays on the computer where the extension is installed. */
export interface ExtensionOptionsPage {
  id: string;
  name: string;
  icon?: string;
  optionsUrl: string;
  client: BrowserClient;
}

type OptionsOwner = { id: string; optionsUrl?: string };

export function ownsOptionsLocation(page: OptionsOwner | undefined, value: string) {
  if (!page?.optionsUrl || !value.startsWith('chrome-extension://')) return false;
  try {
    const url = new URL(value);
    return url.host === page.id && !url.username && !url.password;
  } catch { return false; }
}

/** External requests enter through the manifest's document. That page can then route within its extension. */
export function matchesOptionsPage(page: OptionsOwner | undefined, value: string) {
  if (!page?.optionsUrl || !ownsOptionsLocation(page, value)) return false;
  try {
    const declared = new URL(page.optionsUrl), target = new URL(value);
    declared.hash = '';
    target.hash = '';
    return target.href === declared.href;
  } catch { return false; }
}
