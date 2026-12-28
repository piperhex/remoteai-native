import { isBrowserFileInput } from '../file-preview/resourceAddress';
import { uiText } from '../localization/uiText';
import type { MarketText } from '../provider-market/i18n';

export function BrowserAddressError({ address, t }: { address: string; t: MarketText }) {
  return <div className="pm-browser-command-error" role="alert">
    <span>{isBrowserFileInput(address)
      ? uiText('client.errorsCodexGui.invalidFilePathChooseTheFileAgain') : t('market.browserInvalidUrl')}</span>
  </div>;
}
