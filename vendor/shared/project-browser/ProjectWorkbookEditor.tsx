import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  useSyncExternalStore } from 'react';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { displayText as t } from '../localization/messages';
import { BrowserEditor } from '../workbooks/BrowserEditor';
import type { ProjectWorkbook } from './workbookSession';

export const ProjectWorkbookHost = createContext<{ loadScript?: () => Promise<string>; fontScale?: number }>({});

export function ProjectWorkbookEditor({ session, name, save, disabled, active }: {
  session: ProjectWorkbook; name: string; save: () => void; disabled: boolean; active: boolean;
}) {
  const { loadScript, fontScale } = useContext(ProjectWorkbookHost);
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  const element = useRef<HTMLDivElement>(null);
  const [mobile, setMobile] = useState(!!loadScript);
  const [source, setSource] = useState<string>();
  const [failed, setFailed] = useState<ProjectWorkbook>();
  const latest = useRef(save);
  latest.current = save;
  const view = useMemo(() => session.view(name, () => latest.current(), () => setFailed(session)), [session, name]);
  useLayoutEffect(() => view.enable(!disabled), [disabled, view]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setMobile(!!loadScript || entry.contentRect.width <= 600);
    });
    if (element.current) observer.observe(element.current);
    return () => observer.disconnect();
  }, [loadScript, failed]);
  useEffect(() => {
    if (!loadScript) return;
    let disposed = false;
    void loadScript().then(script => { if (!disposed) setSource(script); })
      .catch(() => { if (!disposed) view.library.editorUnavailable(); });
    return () => { disposed = true; };
  }, [loadScript, view]);
  // The file tab owns the translated error and its reload button.
  if (failed === session) return null;
  return <div className="pf-workbook" ref={element}>
    {loadScript && !source ? <div className="pf-feedback" role="status">{t('client.workbooks.opening')}</div>
      : <BrowserEditor view={{ ...view, language, active }} mobile={mobile} source={source} fontScale={fontScale} />}
  </div>;
}
