import { PROJECT_PREFIX } from '../remote-chat/projectComputer';
import type { CliState } from './controller';
import { activeClaudeSession, hubTarget } from './hubSession';
import type { CliMode } from './types';

/** A third computer grants either read-only or read/write project tools at creation. */
export function grantedModes(modes: CliMode[], mode?: string, project?: string) {
  if (!project?.startsWith(PROJECT_PREFIX)) return modes;
  return modes.filter(option => (mode === 'plan') === (option.id === 'plan'));
}

export function modeOptions(state: CliState) {
  const modes = state.catalog?.modes ?? [];
  if (state.engine !== 'claude' || !hubTarget(state)) return modes;
  return grantedModes(modes, state.selected?.currentMode ?? state.mode, state.selected?.cwd);
}

export function canChangeMode(state: CliState) {
  if (state.busy || state.catalog?.status !== 'ready' || state.engine === 'codex') return false;
  if (!hubTarget(state)) return !!state.catalog.modes.length;
  return !!state.runtime.claude?.sessionModeV1 && !state.loading && !!activeClaudeSession(state)
    && modeOptions(state).some(option => option.id !== state.mode);
}
