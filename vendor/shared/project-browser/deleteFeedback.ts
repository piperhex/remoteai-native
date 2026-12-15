import { remoteErrorText } from '../localization/errors';
import { displayText } from '../localization/messages';

const fallback = 'client.projectBrowser.unableToCompleteTheActionCheckThatTheFileExists';
const locked = 'client.projectBrowser.deleteLocked';
const denied = 'client.projectBrowser.deleteDenied';
const partial = 'client.projectBrowser.deletePartial';

function details(error: string) {
  if (error === locked || error === denied) return { key: error, removed: 0 };
  if (error === partial) return { key: partial, removed: undefined };
  if (!error.startsWith('{')) return;
  try {
    const value: unknown = JSON.parse(error);
    if (!value || typeof value !== 'object' || !('code' in value)) return;
    const params = 'params' in value && value.params && typeof value.params === 'object' ? value.params : {};
    const reason = 'reason' in params ? params.reason : undefined;
    const removed = 'removed' in params ? params.removed : undefined;
    if (value.code === locked || (value.code === fallback && reason === 'locked')) return { key: locked, removed: 0 };
    if (value.code === denied || (value.code === fallback && reason === 'denied')) return { key: denied, removed: 0 };
    if (value.code === partial || (value.code === fallback && reason === 'partial')) {
      return { key: partial, removed: typeof removed === 'number' && Number.isSafeInteger(removed)
        && removed > 0 ? removed : undefined };
    }
  } catch { return; }
}

/** Older language packages have the general error and item count, but no detailed delete messages. */
export function deleteFeedback(error: string) {
  const detail = details(error);
  if (!detail) {
    const message = remoteErrorText(error);
    return { message: message.startsWith('{') || message.startsWith('client.') ? displayText(fallback) : message };
  }
  if (detail.removed === undefined) return { message: displayText(fallback) };
  const message = displayText(detail.key, { removed: detail.removed });
  if (message !== detail.key) return { message };
  return { message: displayText(fallback), completed: displayText('client.projectExplorer.items', {
    count: detail.removed,
  }) };
}
