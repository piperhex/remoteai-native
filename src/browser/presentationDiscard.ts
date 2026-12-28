import { Alert } from 'react-native';
import { t } from '../i18n';
import type { NativeBrowserResource } from './browserTabs';

export function setPresentationDirty(resource: NativeBrowserResource, dirty: boolean) {
  if (!dirty) { delete resource.beforeDiscard; return; }
  resource.beforeDiscard = proceed => Alert.alert(resource.title, t('client.presentations.discardHint'), [
    { text: t('client.projectExplorer.cancel'), style: 'cancel' },
    { text: t('client.presentations.discardAction'), style: 'destructive', onPress: proceed },
  ]);
}
