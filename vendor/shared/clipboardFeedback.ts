import { copyText as writeClipboardText } from './clipboard';
import { t } from './localization/browserClient';
import { Toast } from 'antd-mobile';

export async function copyText(label: string, value: string, { successToast = true } = {}): Promise<boolean> {
  try {
    await writeClipboardText(value);
    if (successToast) Toast.show({ icon: 'success', content: t("client.app.copied", { value1: label }) });
    return true;
  } catch {
    Toast.show({ icon: 'fail', content: t("client.app.couldNotCopyPleaseTryAgain") });
    return false;
  }
}
