import { uiText } from '../localization/uiText';

const errorKeys = [
  'invalidRequest', 'storageFailed', 'cliRequired', 'loginFailed', 'loginExpired', 'stateMismatch',
  'signInRequired', 'busy', 'networkFailed', 'keychainFailed', 'credentialsChanged', 'authOverride',
] as const;

export function officialAccountError(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  const key = errorKeys.find(key => code === `client.officialAccounts.${key}`);
  return key ? uiText(`client.officialAccounts.${key}`) : uiText('client.officialAccounts.loginFailed');
}
