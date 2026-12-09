import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { formatMailServerPort, mailServerPorts, type MailServerSettings } from '../../vendor/shared/mailbox/client';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { MailField } from './Controls';
import { useMailStyles } from './styles';

type ServerType = keyof typeof mailServerPorts;
const HOST_FIELD_WIDTH = 184;
const PORT_FIELD_WIDTH = 162;
interface ServerFieldsProps {
  settings: MailServerSettings;
  change: (next: MailServerSettings) => void;
  disabled: boolean;
}

function PortField({ type, value, choose, disabled }: {
  type: ServerType; value: number; choose: (port: number) => void; disabled: boolean;
}) {
  const styles = useMailStyles();
  const layout = useServerStyles();
  const [open, setOpen] = useState(false);
  const label = t(type === 'imap' ? 'client.mail.imapPort' : 'client.mail.smtpPort');
  const display = formatMailServerPort(value);
  return <View style={styles.field}><Text style={styles.label}>{label}</Text>
    <Pressable accessibilityRole="combobox" accessibilityLabel={label + ', ' + display}
      accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={() => setOpen(true)}
      style={({ pressed }) => [layout.select, pressed && styles.pressed]}>
      <Text style={styles.text}>{display}</Text>
      <Ionicons name="chevron-down" size={15} color={styles.thumb.color} />
    </Pressable>
    {open && <BottomSheet visible title={label} onClose={() => setOpen(false)} fullWidthContent>
      {mailServerPorts[type].map(port => <Pressable key={port} accessibilityRole="radio"
        accessibilityState={{ selected: port === value }} accessibilityLabel={formatMailServerPort(port)}
        onPress={() => { choose(port); setOpen(false); }} style={({ pressed }) =>
          [styles.option, port === value && styles.selected, pressed && styles.pressed]}>
        <Text style={[styles.text, styles.optionMain]}>{formatMailServerPort(port)}</Text>
        {port === value && <Ionicons name="checkmark-circle" size={19} color={styles.accent.color} />}
      </Pressable>)}
    </BottomSheet>}
  </View>;
}

export function MailServerFields({ settings, change, disabled }: ServerFieldsProps) {
  const styles = useMailStyles();
  const layout = useServerStyles();
  const { fontScale } = useWindowDimensions();
  return <>
    {(['imap', 'smtp'] as const).map(type => {
      const host = type === 'imap' ? 'imapHost' : 'smtpHost';
      const port = type === 'imap' ? 'imapPort' : 'smtpPort';
      return <View key={type} style={layout.row}>
        <View style={[layout.host, { flexBasis: HOST_FIELD_WIDTH * fontScale }]}>
          <MailField label={t(type === 'imap' ? 'client.mail.imapHost' : 'client.mail.smtpHost')} value={settings[host]}
            onChangeText={value => change({ ...settings, [host]: value })} editable={!disabled}
            keyboardType="url" autoCorrect={false} autoComplete="off" />
        </View>
        <View style={[layout.port, { flexBasis: PORT_FIELD_WIDTH * fontScale }]}>
          <PortField type={type} disabled={disabled} value={settings[port]}
            choose={value => change({ ...settings, [port]: value })} />
        </View>
      </View>;
    })}
    <Text style={styles.caption}>{t('client.mail.customServerHelp')}</Text>
  </>;
}

const useServerStyles = createThemedStyles(color => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 },
  host: { flexGrow: 4, flexShrink: 1, minWidth: 0 },
  port: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  select: { minHeight: 46, paddingVertical: 5, paddingHorizontal: 8, borderWidth: 1, borderRadius: 10,
    borderColor: color('#dce6e0', 'border'), flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 4 },
}));
