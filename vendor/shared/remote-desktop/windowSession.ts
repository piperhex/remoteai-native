import type { DesktopDisplaySession, DisplaySession } from './displaySession';
import type { ReceiverOptions } from './receiver';
import type { DesktopInput, DesktopSettings } from './protocol';

export type DisplayController = Pick<DesktopDisplaySession, 'start' | 'stop' | 'settings' | 'displayId'
  | 'preferredSettings' | 'security' | 'privacy' | 'resolution' | 'clipboard' | 'input' | 'inputFocus'
  | 'frameRendered' | 'mute' | 'setBackground'> & {
    watchSecurity?: (unavailable: () => void) => () => void;
    watchInputFocus?: DesktopDisplaySession['watchInputFocus'];
  };

export interface WindowCapture {
  owner: DesktopDisplaySession;
  entry: DisplaySession;
  close: () => void;
  initiallyMuted: boolean;
}

/** The popup operates the existing display receiver, even when a different tab is selected in its owner. */
export function windowSession({ owner, entry, close, initiallyMuted }: WindowCapture, events: ReceiverOptions)
  : DisplayController {
  const { receiver } = entry;
  const binding = { events, close, muted: initiallyMuted };
  return {
    get displayId() { return entry.displays.displayId; },
    get preferredSettings() { return entry.settings; },
    get clipboard() { return receiver.clipboard; },
    async start() {
      if (receiver.closed || entry.failure) { close(); return; }
      const foreground = owner.attachWindow(entry, binding);
      events.displays?.(entry.displays);
      events.capabilities?.(entry.capabilities);
      events.stream(entry.stream);
      events.status(entry.status);
      events.audio?.(entry.audio);
      if (entry.stats) events.stats(entry.stats);
      if (entry.connected) events.connected?.();
      await foreground;
    },
    async stop() {
      if (entry.external === binding) await owner.releaseWindow(entry);
    },
    async setBackground() { /* Detached displays keep their requested frame rate. */ },
    settings: (next: DesktopSettings) => owner.windowSettings(entry, next),
    privacy: enabled => owner.privacy(enabled, entry),
    resolution: size => receiver.resolution(size),
    security: change => owner.security(change, entry),
    watchSecurity: unavailable => owner.watchSecurity(unavailable, entry),
    input: (input: DesktopInput) => receiver.input(input),
    inputFocus: () => receiver.inputFocus(),
    watchInputFocus: (receive, unavailable) => receiver.watchInputFocus(receive, unavailable),
    frameRendered: stream => receiver.frameRendered(stream),
    mute(value) { binding.muted = value; if (entry.external === binding) receiver.mute(value); },
  };
}
