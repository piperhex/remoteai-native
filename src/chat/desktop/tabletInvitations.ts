import { object, type RpcRequest } from '../../../vendor/shared/remote-chat/protocol';
import {
  TABLET_RECEIVER, sameTabletMode, tabletCapabilities, tabletMode, tabletPolicies,
  type TabletCapabilities, type TabletMode, type TabletStream,
} from '../../../vendor/shared/remote-desktop/tablet';

export type DisplaySession = { stream: TabletStream; mode: TabletMode; toolsVisible?: boolean };
type Current = DisplaySession & { peer: string };
type Receiver = {
  deviceId: string;
  available: () => boolean;
  capabilities: () => Promise<TabletCapabilities>;
  display: (session?: DisplaySession) => void;
};

/** Only a coordinator-authorized channel for this installation can deliver an invitation.
 * Inspect is side effect free. The receiver cannot choose a host or create a lease. */
export class TabletInvitations {
  private current?: Current;
  private readonly probes = new Map<string, TabletCapabilities>();

  constructor(private readonly receiver: Receiver) {}

  get occupied() { return !!this.current; }

  async request(peer: string, request: RpcRequest, until: () => number) {
    const body = object(request.body);
    const authorized = () => Number.isSafeInteger(until()) && until() > Date.now();
    if (!authorized() || request.method !== 'request' || body.operation !== TABLET_RECEIVER
      || body.deviceId !== this.receiver.deviceId) throw new Error('denied');
    if (body.action === 'end' || body.action === 'tools') {
      const current = this.current;
      if (!current || peer !== current.peer || body.id !== current.stream.id) throw new Error('ended');
      if (body.action === 'tools') {
        if (typeof body.visible !== 'boolean') throw new Error('invalid');
        const { stream, mode } = current;
        // Keep the same stream object and viewer key so the decoder and held connection survive the change.
        this.receiver.display({ stream, mode, toolsVisible: body.visible });
        return { id: stream.id, toolsVisible: body.visible };
      }
      this.release(peer);
      return;
    }
    if (!this.receiver.available()) throw new Error('notReady');
    if (this.current) throw new Error('busy');
    if (body.action === 'inspect') {
      const info = tabletCapabilities(await this.receiver.capabilities());
      if (!authorized() || !this.receiver.available()) throw new Error('ended');
      if (this.current) throw new Error('busy');
      this.probes.set(peer, info);
      return info;
    }
    const info = this.probes.get(peer);
    if (body.action !== 'display' || !info) throw new Error('invalid');
    const mode = tabletMode(body.mode);
    if (!info.modes.some(candidate => sameTabletMode(mode, candidate))) throw new Error('modeError');
    const stream = body.stream as TabletStream | undefined;
    const offer = stream?.offer;
    if (!stream || !offer || offer.version !== 1 || typeof stream.id !== 'string'
      || (offer.platform !== undefined && offer.platform !== 'windows' && offer.platform !== 'macos')
      || (offer.cursorShape !== undefined && typeof offer.cursorShape !== 'boolean')
      || !/^[a-z0-9-]{1,64}$/i.test(stream.id) || !Number.isSafeInteger(offer.expiresAt)
      || offer.expiresAt <= Date.now() || offer.expiresAt > Math.min(until(), Date.now() + 150_000)
      || ![offer.token, offer.certSha256].every(value => typeof value === 'string' && /^[\w-]{43}$/.test(value))
      || !tabletPolicies.some(policy => policy.key === offer.policy)) throw new Error('invalid');
    this.probes.delete(peer);
    this.current = { peer, stream, mode };
    this.receiver.display({ stream, mode });
    return { id: stream.id, toolsVisible: true };
  }

  release(peer: string) {
    this.probes.delete(peer);
    if (this.current?.peer !== peer) return;
    const previous = this.current;
    this.current = undefined;
    this.receiver.display();
    return previous;
  }

  close() { if (this.current) return this.release(this.current.peer); }
}
