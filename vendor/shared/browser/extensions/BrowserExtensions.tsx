import { Alert, Popover } from 'antd';
import { MoreVertical, Pin, PinOff, Puzzle, Settings, X } from 'lucide-react';
import type { MarketText } from '../../provider-market/i18n';
import { ExtensionIcon } from './ExtensionCard';
import { ExtensionPopup } from './ExtensionPopup';
import type { useBrowserExtensionControls } from './useBrowserExtensionControls';
import type { useExtensions } from './useExtensions';
import assistantIcon from './assistant.png';
import './extensions.css';

export function BrowserExtensions({ t, extensions, controls }: {
  t: MarketText; extensions: ReturnType<typeof useExtensions>; controls: ReturnType<typeof useBrowserExtensionControls>;
}) {
  const { open, setOpen, manage, entries, openExtension, showPanel, toolbar, puzzle, popup, closePopup } = controls;
  const content = <div className="browser-extensions-menu">
    <div className="browser-extensions-heading"><strong>{t('market.extensionsTitle')}</strong>
      <button aria-label={t('market.close')} onClick={() => setOpen(false)}><X size="1.25em" /></button></div>
    {extensions.error && <Alert type="error" message={t(extensions.error)} />}
    <div className="browser-extension-list">
      <button className="browser-extension-builtin" onClick={() => showPanel({})}>
        <img className="browser-extension-icon" src={assistantIcon} alt="" />
        <span><span>{t('market.extensionsAssistant')}</span><small>{t('market.extensionsBuiltin')}</small></span></button>
      {entries.map(entry => <div className="browser-extension-row" key={entry.id}>
        <button className="browser-extension-name" onClick={() => openExtension(entry)}>
          <ExtensionIcon icon={entry.icon} /><span><span>{entry.name}</span><small>{t(entry.enabled
          ? 'market.extensionsEnabled' : 'market.extensionsDisabled')}</small></span></button>
        <button disabled={extensions.busy} aria-pressed={entry.pinned}
          aria-label={t(entry.pinned ? 'market.extensionsUnpin' : 'market.extensionsPin') + ': ' + entry.name}
          title={t(entry.pinned ? 'market.extensionsUnpin' : 'market.extensionsPin')}
          onClick={() => void extensions.request({ action: 'pin', id: entry.id, pinned: !entry.pinned })}>
          {entry.pinned ? <Pin size="1.25em" /> : <PinOff size="1.25em" />}</button>
        <button aria-label={t('market.extensionsManage') + ': ' + entry.name} onClick={manage}>
          <MoreVertical size="1.25em" /></button>
      </div>)}
    </div>
    <button className="browser-extensions-manage" onClick={manage}><Settings size="1.25em" />
      {t('market.extensionsManage')}</button>
  </div>;
  return <div ref={toolbar} className="browser-extensions-toolbar">
    <button aria-label={t('market.extensionsAssistant')} title={t('market.extensionsAssistant')}
      onClick={() => showPanel({})}><img className="browser-extension-icon" src={assistantIcon} alt="" /></button>
    {entries.filter(entry => entry.pinned && entry.enabled).map(entry =>
      <button key={entry.id} data-extension-id={entry.id} title={entry.name} aria-label={entry.name}
        aria-haspopup={entry.popup ? 'dialog' : undefined} aria-expanded={entry.popup ? popup?.id === entry.id : undefined}
        onClick={() => openExtension(entry)}>
        <ExtensionIcon icon={entry.icon} /></button>)}
    <Popover trigger="click" placement="bottomRight" open={open} content={content} zIndex={1700}
      overlayClassName="browser-extensions-popover" onOpenChange={value => {
        setOpen(value); if (value) void extensions.request({ action: 'list' });
      }}><button ref={puzzle} className="browser-extensions-trigger"
        aria-label={t('market.extensionsTitle')} title={t('market.extensionsTitle')}
        aria-expanded={open}><Puzzle size="1.25em" /></button></Popover>
    {popup && <ExtensionPopup key={popup.id} popup={popup} t={t} close={closePopup} />}
  </div>;
}
