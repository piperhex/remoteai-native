import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { LoungeController } from '../../vendor/shared/lounge/controller';
import type { LoungeMessage } from '../../vendor/shared/lounge/types';
import { t } from '../i18n';
import { LoungeGroupReaderList } from './LoungeGroupReaderList';
import { useLoungeStyles } from './styles';
import { useLoungeColor } from './theme';

const READ_COLOR = '#237804';
const STATUS_HIT_SLOP = 8;

export function LoungeGroupReadStatus({ message, controller }: {
  message: LoungeMessage; controller: LoungeController;
}) {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const styles = useLoungeStyles();
  const color = useLoungeColor();
  const [open, setOpen] = useState(false);
  const trigger = useRef<View>(null);
  const overlay = useId();
  const allowed = state.policy.moderator && state.user?.id === message.sender.id && !message.recipient;
  const current = state.messages.find(item =>
    item.id === message.id && item.sender.id === message.sender.id) ?? message;
  const readers = current.delivery?.readers ?? [];
  useEffect(() => { if (!allowed) setOpen(false); }, [allowed]);
  useEffect(() => {
    controller.setGroupReadOverlay(overlay, open && allowed);
    return () => controller.setGroupReadOverlay(overlay, false);
  }, [controller, overlay, open, allowed]);
  if (!allowed || !message.groupReceipt) return null;
  const label = t('client.lounge.groupReadCount', { count: readers.length });
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={label} hitSlop={STATUS_HIT_SLOP}
      accessibilityState={{ expanded: open }} onPress={() => setOpen(true)}>
      <Text style={[styles.messageTime, readers.length > 0 && { color: color(READ_COLOR, 'accent') }]}>{label}</Text>
    </Pressable>
    {open && <LoungeGroupReaderList anchor={trigger} readers={readers} close={() => setOpen(false)} />}
  </>;
}
