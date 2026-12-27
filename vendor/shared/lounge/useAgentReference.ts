import { useState } from 'react';
import { useDiscoveryReference } from '../chat/DiscoveryReferences';
import { REFERENCE_HOURS } from '../conversation/discoveryDocument';
import { displayText as t } from '../localization/messages';
import { loungeReference, LOUNGE_CONTEXT_LIMIT } from './agentReference';
import type { LoungeController } from './controller';
import { accountName } from './names';
import { quoteMessage } from './reply';
import type { LoungeMessage } from './types';

export interface AgentReferenceDialogProps {
  controller: LoungeController;
  message: LoungeMessage;
  close(): void;
}

function localTime(sentAt: string) {
  const date = new Date(sentAt);
  const padded = (value: number) => String(value).padStart(2, '0');
  const day = [date.getFullYear(), padded(date.getMonth() + 1), padded(date.getDate())].join('-');
  return day + ' ' + padded(date.getHours()) + '-' + padded(date.getMinutes());
}

export function useAgentReference({ controller, message, close }: AgentReferenceDialogProps) {
  const [allowSend, setAllowSend] = useState(false);
  const peer = message.sender.id === controller.snapshot().user?.id ? message.recipient : message.sender;
  const direct = message.recipient && peer;
  const target = direct
    ? t('client.lounge.directWith', { account: accountName(direct) }) : t('client.lounge.groupChat');
  const quote = quoteMessage(message);
  const preview = quote.text.replace(/\s+/g, ' ').trim()
    || t('client.lounge.quotedImages', { count: quote.imageCount });
  const access = t('client.lounge.agentAccess', { count: LOUNGE_CONTEXT_LIMIT, hours: REFERENCE_HOURS });
  const reference = useDiscoveryReference('lounge', async (selected: LoungeMessage, signal) => {
    const result = await loungeReference(controller, selected, allowSend, signal);
    if (!result) return;
    const person = direct || selected.sender;
    const name = (person.nickname || person.account).replace(/[/\\]/g, '_');
    const chat = direct ? t('client.lounge.privateChats') : t('client.lounge.groupChat');
    const title = t(allowSend ? 'client.lounge.agentSendName' : 'client.lounge.agentReadName',
      { chat, name, time: localTime(selected.sentAt) });
    return { ...result, name: title + '.json' };
  });
  const add = () => {
    if (reference.busy) return;
    reference.actions(message)[0]?.run();
    close();
  };
  return { target, sender: accountName(message.sender), preview, access, allowSend, setAllowSend, add,
    busy: reference.busy };
}
