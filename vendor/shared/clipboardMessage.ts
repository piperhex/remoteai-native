import { message } from 'antd';
import { uiText } from './localization/uiText';

export function reportCopyFailure() {
  void message.error({ content: uiText('client.chat.copyFailedSelectTheTextAndCopyItManually'),
    style: { maxWidth: 400, marginInline: 'auto' } });
}
