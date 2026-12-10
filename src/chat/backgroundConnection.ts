import { t } from '../i18n';
import { AppRegistry, DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { subscribeInterfaceLanguage } from "../../vendor/shared/localization/interfaceLanguage";

export const CHAT_SERVICE_STOPPED = 'codexChatConnectionStopped';
export interface ConnectionLabels {
  channel: string; channelDescription: string;
  chatTitle: string; chatText: string; mappingTitle: string; mappingText: string;
}
interface ChatBackgroundModule {
  start: () => Promise<boolean>; stop: () => Promise<void>;
  setMailEnabled?: (title: string) => Promise<boolean>;
  setPortMappingEnabled?: (enabled: boolean) => Promise<boolean>;
  /** Missing in older native builds, which keep their built-in Chinese notification copy. */
  setLabels?: (labels: ConnectionLabels) => void;
}
const native: ChatBackgroundModule | undefined = NativeModules.ChatBackground;
let operation = Promise.resolve();
let chatEnabled = false;
let mailEnabled = false;
const mappingLeases = new Set<symbol>();

export const connectionLabels = (): ConnectionLabels => ({
  channel: t("client.runtimeErrors.chatConnection"), channelDescription: t("client.runtimeErrors.receivesChatRepliesFromYourComputerInTheBackground"),
  chatTitle: t("client.runtimeErrors.remoteAiChat"), chatText: t("client.runtimeErrors.receivingRepliesFromYourComputerInTheBackgroundTapTo"),
  mappingTitle: t("client.runtimeErrors.remoteAiPortMapping"), mappingText: t("client.runtimeErrors.portMappingIsRunningTapToReturnToTheApp"),
});

if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask('CodexChatConnection', () => () => new Promise<void>((resolve) => {
    const subscription = DeviceEventEmitter.addListener(CHAT_SERVICE_STOPPED, () => {
      subscription.remove(); resolve();
    });
  }));
  if (typeof native?.setLabels === 'function') {
    // The notification and its system channel are native, so they follow each interface language change.
    const updateLabels = () => native.setLabels?.(connectionLabels());
    updateLabels();
    subscribeInterfaceLanguage(updateLabels);
  }
}

export function keepChatConnected(enabled: boolean): Promise<void> {
  chatEnabled = enabled;
  const next = operation.then(async () => {
    if (Platform.OS !== 'android') return;
    if (!native) throw new Error(t("client.mobile.installTheLatestAppToUseBackgroundChat"));
    if (enabled) await native.start();
    else if (!mailEnabled && !mappingLeases.size) await native.stop();
  });
  operation = next.catch(() => undefined);
  return next;
}

export function keepMailConnected(enabled: boolean) {
  const next = operation.then(async () => {
    if (!native?.setMailEnabled) return;
    mailEnabled = enabled && await native.setMailEnabled(t('client.mail.title'));
    if (!enabled) {
      await native.setMailEnabled('');
      if (!chatEnabled && !mappingLeases.size) await native.stop();
    }
  });
  operation = next.catch(() => undefined);
  return next;
}

/** Each listener owns one lease; stopping chat or another mapping cannot release it. */
export async function retainPortMappingConnection(): Promise<() => Promise<void>> {
  if (Platform.OS !== 'android') return async () => undefined;
  const lease = Symbol('port-mapping');
  const next = operation.then(async () => {
    if (!native?.setPortMappingEnabled) throw new Error('请更新应用后使用端口映射。');
    if (!mappingLeases.size && !await native.setPortMappingEnabled(true)) {
      throw new Error('请返回应用后重新启动映射。');
    }
    mappingLeases.add(lease);
  });
  operation = next.catch(() => undefined);
  await next;
  return () => {
    const release = operation.then(async () => {
      if (!mappingLeases.delete(lease) || mappingLeases.size) return;
      await native?.setPortMappingEnabled?.(false);
      if (!chatEnabled && !mailEnabled) await native?.stop();
    });
    operation = release.catch(() => console.warn('Could not release mapping background connection.'));
    return operation;
  };
}
