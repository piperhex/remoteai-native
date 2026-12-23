import { Text, View } from 'react-native';
import type { AttemptSource } from '../../vendor/shared/remote-chat/connectionAttempts';
import { connectionEndpointRows } from '../../vendor/shared/remote-chat/connectionEndpoints';
import { publicEndpointRows } from '../../vendor/shared/remote-chat/publicEndpoints';
import {
  useDirectCount, useDirectPaths, useDirectTransportLabel,
} from '../../vendor/shared/remote-chat/useConnectionAttempts';
import { displayText, t } from '../i18n';
import { ConnectionPathBadge } from './ConnectionPathBadge';
import { useHealthStyles as useCss } from './connectionHealthStyles';
import type { ChatState } from './types';

function Addresses({ rows }: { rows: ReturnType<typeof connectionEndpointRows> }) {
  const css = useCss();
  return <>{rows.map(row => <View key={row.id} style={css.addressRow}>
    <Text style={css.label}>{displayText(row.label)}</Text>
    {row.address ? <Text selectable style={css.address}>{row.address}</Text>
      : <Text style={css.detail}>{t('client.chatReliability.currentlyUnavailable')}</Text>}
  </View>)}</>;
}

export function ChatDirectAddresses({ state, attempts }: { state: ChatState; attempts?: AttemptSource }) {
  const css = useCss();
  const current = connectionEndpointRows(state.mode, state.directEndpoints);
  const source = current.length || state.mode === 'relay' ? attempts : undefined;
  const transport = useDirectTransportLabel(source);
  const count = useDirectCount(source);
  const paths = useDirectPaths(t, source);
  if (!current.length && !paths.length) return null;
  return <View style={css.addresses}>
    <View style={css.addressHeading}>
      <Text style={css.label}>{t('client.chatReliability.currentP2pConnection')}</Text>
      {(count || transport) && <ConnectionPathBadge path="direct" label={count || transport!} />}
    </View>
    {paths.length ? paths.map(path => <View key={path.id} style={css.directPath}>
      <View style={css.addressHeading}>
        <Text style={css.label}>{path.label}</Text>
        {path.name && <ConnectionPathBadge path="direct" label={path.name} />}
        <Text style={[css.detail, css.pathState, path.state !== 'connected' && css.pathPending]}>{path.status}</Text>
        {path.latency && <Text style={css.latency}>{path.latency}</Text>}
      </View>
      {path.state === 'connected' && <Addresses rows={connectionEndpointRows('direct', path.endpoints)} />}
    </View>) : <Addresses rows={current} />}
    {current.length > 0 && <Text style={css.detail}>
      {t("client.chatReliability.showsPublicAddressesForTheCurrentConnectionWhenConfirmedOtherwise")}
    </Text>}
  </View>;
}

export function ChatPublicAddresses({ state }: { state: ChatState }) {
  const css = useCss();
  return <View style={css.addresses}>
    {publicEndpointRows(state.publicEndpoints).map(row => <View key={row.id} style={css.addressRow}>
      <Text style={css.label}>{displayText(row.label)}</Text>
      {row.addresses.length ? row.addresses.map(address =>
        <Text key={address} selectable style={css.address}>{address}</Text>)
        : <Text style={css.detail}>{t("client.chatReliability.notDetectedYet")}</Text>}
    </View>)}
    <Text style={css.detail}>{t("client.chatReliability.publicAddressesDetectedDuringThisConnection")}</Text>
  </View>;
}
