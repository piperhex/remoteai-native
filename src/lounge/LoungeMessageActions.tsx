import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { useCanReference } from '../../vendor/shared/chat/DiscoveryReferences';
import type { LoungeController } from '../../vendor/shared/lounge/controller';
import { messageMenuActions } from '../../vendor/shared/lounge/messageMenuActions';
import type { MenuAnchor } from '../../vendor/shared/lounge/messageMenuLayout';
import type { LoungeMessage } from '../../vendor/shared/lounge/types';
import { Modal } from '../components/Modal';
import { LoungeAgentReferenceDialog } from './LoungeAgentReferenceDialog';
import { LoungeMessagePopover, type LoungeActionKey } from './LoungeMessagePopover';

export function LoungeMessageActions({ message, controller, reply, close, direct, block, blocked, profile,
  anchor, history }: {
  controller: LoungeController; history: boolean;
  message: LoungeMessage; reply: (message: LoungeMessage) => void; close: () => void; anchor: MenuAnchor;
  direct?: () => void; block?: () => void; blocked?: boolean; profile?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [error, setError] = useState(false);
  const [copying, setCopying] = useState(false);
  const [referencing, setReferencing] = useState(false);
  const reference = useCanReference('lounge');
  const actions = messageMenuActions({ direct, block, blocked, profile, reference });
  const viewport = { x: 0, y: insets.top, width, height: height - insets.top - insets.bottom };
  const copy = async () => {
    setCopying(true); setError(false);
    try {
      if (message.text) {
        if (!await Clipboard.setStringAsync(message.text)) throw new Error('clipboard-unavailable');
      } else {
        const image = message.images[0]?.split(',')[1];
        if (!image) throw new Error('clipboard-image-unavailable');
        await Clipboard.setImageAsync(image);
      }
      close();
    } catch { setError(true); }
    finally { setCopying(false); }
  };
  const select = (key: LoungeActionKey) => {
    if (key === 'copy') { void copy(); return; }
    if (key === 'reference') { setReferencing(true); return; }
    close();
    if (key === 'direct') direct?.();
    else if (key === 'block') block?.();
    else if (key === 'profile') profile?.();
    else reply(message);
  };
  if (referencing && reference) return <Modal transparent animationType="fade" onRequestClose={close}>
    <LoungeAgentReferenceDialog message={message} controller={controller} close={close} />
  </Modal>;
  return <LoungeMessagePopover viewport={viewport} anchor={anchor} history={history} actions={actions}
    copying={copying} error={error} select={select} close={close} />;
}
