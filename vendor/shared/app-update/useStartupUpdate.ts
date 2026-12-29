import { useCallback, useEffect, useRef, useState } from 'react';
import { onReleaseChange, type ReleaseTopic } from './releaseEvents';

export interface StartupRelease {
  version: string;
}

export interface StartupUpdateOptions<Release extends StartupRelease> {
  releaseTopic?: ReleaseTopic;
  check: () => Promise<Release | null>;
  readIgnoredVersion: () => Promise<string | null>;
  writeIgnoredVersion: (version: string) => Promise<void>;
}

/** Share the launch check across Strict Mode replays. Serialize checks when releases change. */
export function useStartupUpdate<Release extends StartupRelease>(options: StartupUpdateOptions<Release>) {
  const [release, setRelease] = useState<Release | null>(null);
  const request = useRef<Promise<Release | null> | null>(null);
  const ignoring = useRef(false);

  useEffect(() => {
    let active = true;
    const check = () => Promise.all([
      options.check(),
      options.readIgnoredVersion().catch(() => null),
    ]).then(([latest, ignored]) => latest?.version === ignored ? null : latest);
    const show = (pending: Promise<Release | null>) => {
      void pending.then(latest => {
        if (active && pending === request.current) setRelease(latest);
      }).catch(() => { /* Offline checks stay quiet until the next launch or release. */ });
    };
    show(request.current ??= check());
    const stop = options.releaseTopic && onReleaseChange(options.releaseTopic, () => {
      const next = () => active ? check() : null;
      show(request.current = request.current!.then(next, next));
    });
    return () => { active = false; stop?.(); };
  }, [options]);

  const dismiss = useCallback(() => setRelease(null), []);
  const ignoreVersion = useCallback(async () => {
    if (!release || ignoring.current) return;
    ignoring.current = true;
    try {
      await options.writeIgnoredVersion(release.version);
      dismiss();
    } finally {
      ignoring.current = false;
    }
  }, [dismiss, options, release]);

  return { release, dismiss, ignoreVersion };
}
