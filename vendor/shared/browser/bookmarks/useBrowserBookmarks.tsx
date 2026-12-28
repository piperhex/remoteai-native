import { useMenuSelection, type BrowserReferenceActions } from '../references/menuSelection';
import { IncognitoIcon } from '../IncognitoIcon';
import { randomUUID } from '../../crypto/randomUUID';
import { useContext, useState, type ReactNode } from 'react';
import { Button, Modal, Popover, Switch, theme } from 'antd';
import { isTauri } from '@tauri-apps/api/core';
import { BookMarked, Link, Quote, PencilLine, Check, ChevronRight, Cloud, PanelTop, RotateCw, Settings, Star } from 'lucide-react';
import type { BrowserTab } from '../../provider-market/browserState';
import type { MarketText } from '../../provider-market/i18n';
import { bookmarkUrl, pageBookmark, type Bookmark } from './model';
import { useBookmarks } from './context';
import { BookmarkBar } from './BookmarkBar';
import { BookmarkEditor } from './BookmarkEditor';
import { BookmarkSettingsSubmenu } from './BookmarkSettingsSubmenu';
import { bookmarkStatusKeys } from './status';
import { BookmarkDrawer } from './BookmarkDrawer';
import { useCompactBrowser } from './useCompactBrowser';
import { useCurrentBookmark } from './useCurrentBookmark';
import { useBookmarkDrag } from './useBookmarkDrag';
import { BrowserSettingsAction, BrowserSettingsPanel, BrowserSystemSettingsContext } from '../BrowserSettings';
import './bookmarks.css';


export function useBrowserBookmarks(options: {
  owner?: Document;
  newIncognitoTab?: () => void;
  tab?: BrowserTab; t: MarketText; navigate: (url: string) => void; newTab: (url: string) => void;
  reference?: BrowserReferenceActions;
  annotation?: { enabled: boolean; open: () => void };
  reload?: () => void; newFolderLabel: string; openManager: () => void;
  settingsContent?: (dismiss: () => void) => ReactNode;
}) {
  const { tab, t } = options;
  const systemSettings = useContext(BrowserSystemSettingsContext);
  const narrow = useCompactBrowser();
  const compact = narrow && !isTauri();
  const { token } = theme.useToken();
  const { entries, showBar, status, store } = useBookmarks();
  const showBookmarks = showBar && !(compact && tab?.localFiles?.has(tab.url));
  const selection = useMenuSelection();
  const [settings, setSettings] = useState(false);
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [editor, setEditor] = useState<{ entry: Bookmark; creatingInFolder?: boolean }>();
  const [deleting, setDeleting] = useState<Bookmark>();
  const drag = useBookmarkDrag(store, 'x', options.owner);
  const address = tab && bookmarkUrl(tab.url);
  const saved = address && entries.find(entry => entry.kind === 'link' && entry.url === address);
  const current = useCurrentBookmark({ url: tab?.url ?? '', title: tab?.title ?? '', newId: () => randomUUID() });
  const create = (kind: Bookmark['kind'], prefill = false, folder?: Bookmark) => {
    const id = randomUUID();
    const page = prefill && tab ? pageBookmark(tab, () => id) : undefined;
    setMenu(false);
    setEditor({ creatingInFolder: !!folder, entry: { id, kind, title: page?.title ?? '', url: page?.url ?? '',
      parentId: folder?.id ?? '', position: Math.max(-1, ...entries.map(entry => entry.position)) + 1 } });
  };
  const visit = (entry: Bookmark, newTab = false) => {
    setMenu(false); setSettings(false); setDrawer(false);
    if (newTab || !tab) options.newTab(entry.url); else options.navigate(entry.url);
  };
  const manage = () => { setMenu(false); setSettings(false); options.openManager(); };
  const showAll = () => { setSettings(false); setDrawer(true); };
  const edit = (entry: Bookmark) => { setMenu(false); setEditor({ entry }); };
  const remove = (entry: Bookmark) => { setMenu(false); setDeleting(entry); };
  return {
    showAll, create, edit,
    dragging: drag.dragging,
    tabDragHandlers: drag.tabHandlers,
    overlayOpen: settings || menu || drawer || !!editor || !!deleting || drag.dragging,
    star: <button type="button" aria-label={t(saved ? 'market.bookmarkEdit' : 'market.bookmarkAdd')}
      title={t(saved ? 'market.bookmarkEdit' : 'market.bookmarkAdd')} disabled={!address} aria-pressed={!!saved}
      className="browser-bookmark-star" onClick={() => saved ? edit(saved) : create('link', true)}>
      <Star size={17} fill={saved ? 'currentColor' : 'none'} /></button>,
    settings: <Popover trigger="click" placement="bottomRight" open={settings} destroyOnHidden onOpenChange={value => {
      selection.open(value ? options.reference : undefined); setSettings(value);
    }}
      align={{ ...(systemSettings && { offset: [0, 0] }), overflow: { adjustX: true, adjustY: true, shiftY: true } }}
      overlayClassName={`browser-bookmark-settings-popup${compact ? ' browser-mobile-settings-popup' : ''}`}
      zIndex={1700} arrow={false}
      styles={{ body: { padding: 6, borderRadius: 12, border: `1px solid ${token.colorBorderSecondary}` } }}
      content={<BrowserSettingsPanel footer={<>
        <Cloud size="1.2em" /><div style={{ fontSize: token.fontSizeSM }}>
          <span role="status">{t(bookmarkStatusKeys[status])}</span>
          {(status === 'offline' || status === 'storage-error') && <Button size="small" onClick={store.refresh}>
            {t('market.retry')}</Button>}
        </div>
      </>}>
        {options.reload && <BrowserSettingsAction icon={RotateCw} disabled={!tab?.url} onClick={() => {
          setSettings(false); options.reload?.();
        }}>{t('market.browserReload')}</BrowserSettingsAction>}
        {options.reload && options.annotation && selection.quote && <BrowserSettingsAction icon={Quote} onClick={() => {
          setSettings(false); selection.quote?.();
        }}>{t('market.browserQuoteSelection')}</BrowserSettingsAction>}
        {options.reload && options.annotation && <BrowserSettingsAction icon={Link} disabled={!options.reference} onClick={() => {
          setSettings(false); options.reference?.page();
        }}>{t('market.browserReferencePage')}</BrowserSettingsAction>}
        {options.annotation && <BrowserSettingsAction icon={PencilLine} disabled={!options.annotation.enabled}
          onClick={() => { setSettings(false); options.annotation?.open(); }}>
          {t('market.browserAnnotateAndReference')}</BrowserSettingsAction>}
        {options.newIncognitoTab && <BrowserSettingsAction icon={IncognitoIcon} onClick={() => {
          setSettings(false); options.newIncognitoTab?.();
        }}>{t('market.browserNewIncognitoTab')}</BrowserSettingsAction>}
        <BrowserSettingsAction disabled={!current.available || current.saved} pressed={current.saved}
          icon={current.saved ? Check : Star} onClick={current.add}>
          {t('market.bookmarkAdd')}</BrowserSettingsAction>
        {current.invalid && <span role="alert">{t('market.bookmarkInvalid')}</span>}
        {options.settingsContent?.(() => setSettings(false))}
        {systemSettings?.(() => setSettings(false))}
        <div className="browser-settings-divider" />
        <div className="browser-settings-row"><PanelTop size="1.25em" />
          <span className="browser-settings-label">{t('market.bookmarkShowBar')}</span>
          <Switch size="small" checked={showBar} aria-label={t('market.bookmarkShowBar')} onChange={store.setShowBar} />
        </div>
        {compact ? <BrowserSettingsAction icon={BookMarked} onClick={showAll}
          trailing={<ChevronRight size="1.1em" />}>{t('market.bookmarkAll')}</BrowserSettingsAction>
          : <BookmarkSettingsSubmenu entries={entries} t={t} visit={visit} manage={manage} />}
      </BrowserSettingsPanel>}>
      <button type="button" aria-label={t('market.browserSettings')} title={t('market.browserSettings')}>
        <Settings size={17} /></button>
    </Popover>,
    bar: showBookmarks && <BookmarkBar entries={entries} t={t} visit={visit} edit={edit} remove={remove}
      manage={manage} menuChanged={setMenu} drag={drag} newFolderLabel={options.newFolderLabel}
      newFolder={folder => create('folder', false, folder)} addPage={folder => create('link', true, folder)} />,
    overlays: <>{drawer &&
      <BookmarkDrawer t={t} close={() => setDrawer(false)} visit={visit} add={() => create('link', true)} />}
      {deleting && <Modal open className="browser-chrome" width={400} zIndex={1850} title={t('market.bookmarkDelete')}
        okText={t('market.bookmarkDelete')} cancelText={t('market.cancel')} okButtonProps={{ danger: true }}
        onCancel={() => setDeleting(undefined)} onOk={() => { store.remove(deleting.id); setDeleting(undefined); }}>
        <p>{t('market.bookmarkDeleteConfirm')}</p>
        <span style={{ overflowWrap: 'anywhere', color: token.colorTextSecondary }}>{deleting.title}</span>
      </Modal>}
      {editor && <BookmarkEditor key={editor.entry.id} {...editor} t={t} close={() => setEditor(undefined)} />}</>,
  };
}
