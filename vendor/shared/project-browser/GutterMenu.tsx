import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, GitCommitHorizontal, History, List } from 'lucide-react';
import { interpolate } from '@remoteai/i18n';
import type { BrowserTranslate } from './ProjectTree';
import type { GutterMenuPosition } from './useGutterMenu';
import { focusFirstMenuItem, MENU_MARGIN, moveMenuFocus } from './treeMenuNavigation';

export function GutterMenu({ position, enabled, toggle, close, t, showHistory }: {
  position: GutterMenuPosition; enabled: boolean; toggle: () => void; close: () => void; t: BrowserTranslate;
  showHistory?: (target: 'file' | 'lines' | 'commit') => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState({ left: position.x, top: position.y });
  useLayoutEffect(() => {
    const rect = element.current?.getBoundingClientRect();
    if (rect) setStyle({
      left: Math.max(MENU_MARGIN, Math.min(position.x, innerWidth - rect.width - MENU_MARGIN)),
      top: Math.max(MENU_MARGIN, Math.min(position.y, innerHeight - rect.height - MENU_MARGIN)),
    });
    if (!position.touch) focusFirstMenuItem(element.current);
  }, [position]);
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); close();
    };
    document.addEventListener('keydown', dismiss, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', dismiss, true);
      window.removeEventListener('resize', close);
    };
  }, [close]);
  return <div className="pf-menu-backdrop" onPointerDown={event => {
    if (event.target === event.currentTarget) close();
  }} onContextMenu={event => event.preventDefault()}>
    <div ref={element} className="pf-tree-menu pf-blame-menu" role="menu" style={style}
      aria-label={t(enabled ? 'client.gitBlame.hideAnnotations' : 'client.gitBlame.annotate')}
      onKeyDown={moveMenuFocus}>
      <button type="button" role="menuitemcheckbox" aria-checked={enabled} onClick={toggle}>
        <Check size={16} aria-hidden="true" />
        <span>{t(enabled ? 'client.gitBlame.hideAnnotations' : 'client.gitBlame.annotate')}</span>
      </button>
      {showHistory && <>
        {position.commit && <button type="button" role="menuitem" onClick={() => showHistory('commit')}>
          <GitCommitHorizontal size={16} /><span>{interpolate(t('client.gitTimeline.viewCommit'), {
            hash: position.commit.slice(0, 8),
          })}</span></button>}
        <button type="button" role="menuitem" onClick={() => showHistory('file')}>
          <History size={16} /><span>{t('client.gitTimeline.fileHistory')}</span></button>
        <button type="button" role="menuitem" onClick={() => showHistory('lines')}>
          <List size={16} /><span>{t('client.gitTimeline.lineHistory')}</span></button>
      </>}
    </div>
  </div>;
}
