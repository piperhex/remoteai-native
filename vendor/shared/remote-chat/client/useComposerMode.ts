import { useEffect, useRef, useState } from 'react';

export type ComposerMode = 'plan' | 'goal';

/** Only consume a leading command token, never paths or a slash in the message body. */
export function modeCommand(text: string) {
  const match = /^[/／](plan|goal)(?:\s+|$)/iu.exec(text);
  if (!match) return;
  const mode: ComposerMode = match[1].toLowerCase() === 'plan' ? 'plan' : 'goal';
  return { mode, text: text.slice(match[0].length) };
}

/** Mobile keyboards may insert a newline without a keydown event. */
export function modeOnLineBreak(previous: string, next: string) {
  if (!next.endsWith('\n') || next !== previous + '\n') return;
  const command = modeCommand(previous);
  return command && !command.text ? command.mode : undefined;
}

interface ModeOptions {
  threadId: string | null;
  sending: boolean;
  running: boolean;
  enabled: boolean;
  planSupported: boolean;
  report: (key: 'client.composer.planUnavailable' | 'client.shared.waitForTheCurrentTaskToFinish') => void;
  consume: () => void;
}

/** Draft modes are exclusive. Plan stays active for follow-ups until the user exits. */
export function useComposerMode({ threadId, sending, running, enabled, planSupported, report, consume }: ModeOptions) {
  const [draftMode, setMode] = useState<ComposerMode>();
  const mode = enabled ? draftMode : undefined;
  const previous = useRef(threadId);
  useEffect(() => {
    const creating = previous.current === null && sending;
    if (!enabled || (previous.current !== threadId && !creating)) setMode(undefined);
    previous.current = threadId;
  }, [threadId, sending, enabled]);
  const prepare = (text: string) => {
    const command = enabled ? modeCommand(text) : undefined;
    const selected = command?.mode ?? mode;
    if (selected === 'plan' && !planSupported) {
      report('client.composer.planUnavailable');
      return;
    }
    if (command) {
      setMode(command.mode);
      if (!command.text) { consume(); return; }
    }
    if (selected && running) {
      report('client.shared.waitForTheCurrentTaskToFinish');
      return;
    }
    return { text: command?.text ?? text, mode: selected,
      planMode: enabled && planSupported ? selected === 'plan' : undefined };
  };

  const handleLineBreak = (before: string, after: string) => {
    if (!enabled || !modeOnLineBreak(before, after)) return false;
    prepare(before);
    return true;
  };

  return {
    prepare, handleLineBreak,
    current: mode, goal: mode === 'goal', plan: mode === 'plan',
    enter: (next: ComposerMode) => setMode(next),
    restore: (draft: { planMode?: boolean }) => setMode(draft.planMode ? 'plan' : undefined),
    exit: () => setMode(undefined),
    accepted: () => setMode(current => current === 'goal' ? undefined : current),
  };
}
