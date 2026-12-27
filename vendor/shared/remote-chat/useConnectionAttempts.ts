import { useState, useSyncExternalStore } from 'react';
import type { MessageTranslator } from '../localization/messages';
import {
  ATTEMPTS_PER_PATH, type AttemptSource, type ConnectionAttempt, type DirectPathStatus,
} from './connectionAttempts';

const PATHS = ['all', 'relay', 'direct'] as const;
const names = { relay: 'Relay', direct: 'P2P' };
const transports = { rtc: 'WebRTC', mesh: 'EasyTier', websocket: 'WebSocket' };
const pathNames = { ...transports, both: `${transports.rtc} / ${transports.mesh}` };
const noAttempts: readonly ConnectionAttempt[] = [];
const noPaths: readonly DirectPathStatus[] = [];
const emptyPaths = () => noPaths;
const empty: AttemptSource = {
  subscribe: () => () => {}, snapshot: () => noAttempts, directTransport: () => undefined,
};

export function useDirectTransportLabel(source: AttemptSource = empty) {
  const transport = useSyncExternalStore(source.subscribe, source.directTransport, source.directTransport);
  return transport && transports[transport];
}

// The chat header needs to rerender only when the number of connected paths changes.
export function useDirectCount(source: AttemptSource = empty) {
  const read = () => {
    const paths = source.directPaths?.();
    return paths?.length ? `${paths.filter(path => path.state === 'connected').length}/${paths.length}` : '';
  };
  return useSyncExternalStore(source.subscribe, read, read);
}

export function useDirectPaths(t: MessageTranslator, source: AttemptSource = empty) {
  const read = source.directPaths ?? emptyPaths;
  const paths = useSyncExternalStore(source.subscribe, read, read);
  return paths.map(path => ({
    ...path,
    name: path.transport && pathNames[path.transport],
    label: `P2P ${path.id}`,
    status: path.state === 'connecting' ? t('client.conversation.connecting')
      : t(`client.connectionAttempts.${path.state}`),
    latency: path.state === 'connected' && path.rttMs !== undefined ? `${path.rttMs} ms` : undefined,
  }));
}

function timestamp(at: number) {
  const time = new Date(at);
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()].map(n => String(n).padStart(2, '0'));
  return `${clock.join(':')}.${String(time.getMilliseconds()).padStart(3, '0')}`;
}

export function attemptHeading(t: MessageTranslator) {
  return {
    title: t('client.connectionAttempts.title'),
    subtitle: t('client.connectionAttempts.retention', { limit: ATTEMPTS_PER_PATH }),
  };
}

/** Subscribe only while reading the log. Changes should never rerender the conversation itself. */
export function useConnectionAttempts(t: MessageTranslator, source: AttemptSource = empty) {
  const [filter, setFilter] = useState<typeof PATHS[number]>('all');
  const entries = useSyncExternalStore(source.subscribe, source.snapshot, source.snapshot);
  const filters = PATHS.map(path => ({
    path, label: path === 'all' ? t('client.connectionAttempts.all') : names[path],
  }));
  const rows = entries.filter(entry => filter === 'all' || entry.path === filter).map(entry => ({
    id: entry.id,
    path: entry.path,
    name: entry.transport ? `${names[entry.path]} · ${transports[entry.transport]}` : names[entry.path],
    time: timestamp(entry.at),
    message: t(`client.connectionAttempts.${entry.kind}`, entry.values),
    addresses: entry.addresses.map(({ label, value }) => ({
      label: t(`client.connectionAttempts.${label}`), value,
    })),
  }));
  return { filter, setFilter, filters, rows };
}
