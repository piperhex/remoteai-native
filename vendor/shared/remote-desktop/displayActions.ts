import type { MutableRefObject } from 'react';
import type { DisplayController } from './windowSession';

export interface DisplayAction {
  allowed: boolean;
  receiver: MutableRefObject<DisplayController | undefined>;
  updating: MutableRefObject<boolean>;
  saving: (value: boolean) => void;
  status: (value: string) => void;
  release: () => void;
  message: string;
  run: (receiver: DisplayController) => Promise<unknown>;
}

/** One display transaction owns input release and UI feedback until its receiver changes. */
export async function changeDesktopDisplay(action: DisplayAction) {
  const current = action.receiver.current;
  if (!action.allowed || !current || action.updating.current) return;
  action.updating.current = true; action.saving(true); action.release(); action.status(action.message);
  try {
    await action.run(current);
    if (action.receiver.current === current) action.status('');
  } catch (error) {
    if (action.receiver.current === current) {
      action.status(displaySettingsError(error));
    }
  } finally { action.updating.current = false; action.saving(false); }
}

export function displaySettingsError(error: unknown) {
  if (typeof error === 'string') return error;
  return error instanceof Error ? error.message : 'client.remoteDesktop.unableToSaveDisplaySettingsPleaseTryAgain';
}
