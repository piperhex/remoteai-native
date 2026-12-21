import { Text } from 'react-native';
import type { WorkbookPreview } from '../../vendor/shared/workbooks/recent';
import { maxWorkbookBytes, maxWorkbookMiB } from '../../vendor/shared/workbooks/format';
import { useWorkbookPreview } from '../../vendor/shared/workbooks/useWorkbookPreview';
import { useLibraryStyles } from '../discovery/libraryStyles';
import { t } from '../i18n';
import { NativeEditor } from './NativeEditor';

export function NativeWorkbookPreview(file: WorkbookPreview) {
  const { view, key, failed } = useWorkbookPreview(file);
  const styles = useLibraryStyles();
  if (failed) return <Text accessibilityLiveRegion="polite" style={[styles.caption, { maxWidth: 400 }]}>
    {file.bytes.length > maxWorkbookBytes ? t('client.workbooks.tooLarge', { size: maxWorkbookMiB })
      : t('client.workbooks.previewFailed')}
  </Text>;
  return <NativeEditor key={key} view={view} />;
}
