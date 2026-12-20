import type { ChatComputer } from '../remote-chat/devices';
import type { CliTransport } from './types';

/** Keep every history query and newly created backing session on the selected phone, even after engine changes. */
export function phoneTransport(transport: CliTransport, deviceId: string,
  current: () => ChatComputer | undefined): CliTransport {
  return { ...transport, phoneId: deviceId, async request(request) {
    const phone = current();
    if (phone?.deviceId !== deviceId) throw new Error('client.phoneChat.changed');
    const sendingQueue = request.action === 'queue'
      && (request.command === 'queueSendNow' || request.command === 'queueFlush');
    if (!phone.online && (request.action === 'send' || request.action === 'create' || sendingQueue)) {
      throw new Error('client.phoneChat.offline');
    }
    if (!['list', 'syncList', 'create', 'send'].includes(request.action)) return transport.request(request);
    return transport.request({ ...request, phone: { deviceId, name: phone.name } });
  } };
}
