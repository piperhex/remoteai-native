import { Text, View } from 'react-native';
import type { AttemptSource } from '../../vendor/shared/remote-chat/connectionAttempts';
import { connectionEndpointRows } from '../../vendor/shared/remote-chat/connectionEndpoints';
import { publicEndpointRows } from '../../vendor/shared/remote-chat/publicEndpoints';
import { useDirectTransportLabel } from '../../vendor/shared/remote-chat/useConnectionAttempts';
import { displayText, t } from '../i18n';
import { ConnectionPathBadge } from './ConnectionPathBadge';
import { useHealthStyles as useCss } from './connectionHealthStyles';
import type { ChatState } from './types';

export function ChatConnectionAddresses({ state, attempts }: { state: ChatState; attempts?: AttemptSource }) {
  const css = useCss();
  const current = connectionEndpointRows(state.mode, state.directEndpoints);
  const transport = useDirectTransportLabel(current.length ? attempts : undefined);
  return <>
    {current.length > 0 && <View style={css.addresses}>
      <View style={css.addressHeading}>
        <Text style={css.label}>{t('client.chatReliability.currentP2pConnection')}</Text>
        {transport && <ConnectionPathBadge path="direct" label={transport} />}
      </View>
      {current.map(row => <View key={row.id} style={css.addressRow}>
        <Text style={css.label}>{displayText(row.label)}</Text>
        {row.address ? <Text selectable style={css.address}>{row.address}</Text>
          : <Text style={css.detail}>{t("client.chatReliability.currentlyUnavailable")}</Text>}
      </View>)}
      <Text style={css.detail}>{t("client.chatReliability.showsPublicAddressesForTheCurrentConnectionWhenConfirmedOtherwise")}</Text>
    </View>}
    <View style={css.addresses}>
      {publicEndpointRows(state.publicEndpoints).map(row => <View key={row.id} style={css.addressRow}>
        <Text style={css.label}>{displayText(row.label)}</Text>
        {row.addresses.length ? row.addresses.map(address =>
          <Text key={address} selectable style={css.address}>{address}</Text>)
          : <Text style={css.detail}>{t("client.chatReliability.notDetectedYet")}</Text>}
      </View>)}
      <Text style={css.detail}>{t("client.chatReliability.publicAddressesDetectedDuringThisConnection")}</Text>
    </View>
  </>;
}
