import { subscribeClientUpdate } from '../realtime/topicStore';

export type ReleaseTopic = 'desktop' | 'native';

/** The initial check verifies the current package. Only a changed tag warrants another check. */
export function onReleaseChange(topic: ReleaseTopic, check: () => void) {
  let previous: string | null | undefined;
  return subscribeClientUpdate('releases', data => {
    const tag = (data as Partial<Record<ReleaseTopic, unknown>> | null)?.[topic];
    if (tag === null) { previous ??= null; return; }
    if (typeof tag !== 'string' || !/^v?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(tag) || tag.length > 128) return;
    const version = tag.replace(/^v/, '');
    const changed = previous !== undefined && previous !== version;
    previous = version;
    if (changed) check();
  });
}
