import type { AutomaticSetupStatus } from './types';

export type ComputerUseProgress =
  | { phase: 'preparing' | 'verifying' | 'installing' | 'configuring' }
  | { phase: 'downloading'; downloaded: number; total?: number };

export interface ComputerUseSetup {
  computerUseSetup?: AutomaticSetupStatus;
  computerUseProgress?: ComputerUseProgress;
}

// Older hosts only send the status. Never carry a previous attempt's bytes
// into a new setup, a terminal event or a disconnected session.
export function computerUseSetupState({ computerUseSetup, computerUseProgress }: ComputerUseSetup = {}) {
  return { computerUseSetup, computerUseProgress: computerUseSetup === 'installing' ? computerUseProgress : undefined };
}

// Reserve the last part of the bar for verification, extraction and registration.
// Only the host's ready event can complete the installation.
const phasePercent = { preparing: 0, downloading: 5, verifying: 85, installing: 90, configuring: 97 };

export function computerUsePercent(progress: ComputerUseProgress): number {
  const start = phasePercent[progress.phase] ?? phasePercent.preparing;
  if (progress.phase !== 'downloading') return start;
  const { downloaded, total } = progress;
  if (!total || total <= 0 || !Number.isFinite(total) || !Number.isFinite(downloaded)) return start;
  const fraction = Math.min(1, Math.max(0, downloaded / total));
  return start + Math.floor((phasePercent.verifying - start) * fraction);
}
