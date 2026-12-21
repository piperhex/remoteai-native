export type PunchProtocol = 'all' | 'tcp' | 'udp';
export type AddressFamily = 'all' | 'ipv4' | 'ipv6';
export type PunchMethod = 'webRtc' | 'easyTier';

export interface AddressRule {
  excluded: boolean;
  protocol: PunchProtocol;
}

/** Preferences belong to the PC running the chat transport, never to an account. */
export interface P2pSettings extends Record<PunchMethod, boolean> {
  protocol: PunchProtocol;
  family: AddressFamily;
  addresses: Record<string, AddressRule>;
}

export interface LocalCandidate {
  ip: string;
  interfaces: string[];
  iceOnly: boolean;
}

export type Transport = Exclude<PunchProtocol, 'all'>;
export interface ExitMapping {
  ip: string;
  source: string;
  protocol: Transport;
}

export interface MappingReport {
  status: 'complete' | 'partial' | 'failed' | 'disabled';
  mappings: ExitMapping[];
}

export interface CandidateAddress {
  ip: string;
  local?: LocalCandidate;
  routes: Map<string, Set<Transport>>;
}

export interface P2pSnapshot {
  settings: P2pSettings;
  candidates: LocalCandidate[] | null;
}

export type P2pChange =
  | { kind: 'method'; method: PunchMethod; enabled: boolean }
  | { kind: 'family'; family: AddressFamily }
  | { kind: 'protocol'; protocol: PunchProtocol }
  | { kind: 'address'; ip: string; protocol: PunchProtocol }
  | { kind: 'exclude'; ip: string; excluded: boolean }
  | { kind: 'forget'; ip: string }
  | { kind: 'reset' };

export interface P2pClient {
  read(): Promise<P2pSnapshot>;
  mappings(): Promise<MappingReport>;
  change(change: P2pChange): Promise<P2pSettings>;
}

/** Local snapshot taken before pairing. Negotiated framing stays independent of local path selection. */
export type DirectPaths = Record<PunchMethod, boolean>;

export function allowsFamily(family: AddressFamily | undefined, ipv6: boolean) {
  return !family || family === 'all' || family === (ipv6 ? 'ipv6' : 'ipv4');
}

export function effectiveProtocols(settings: P2pSettings, candidate: LocalCandidate | CandidateAddress) {
  if (!allowsFamily(settings.family, candidate.ip.includes(':'))) return undefined;
  const rule = settings.addresses[candidate.ip];
  const allowed = (protocol: PunchProtocol) => !rule?.excluded
    && (settings.protocol === 'all' || settings.protocol === protocol)
    && (!rule || rule.protocol === 'all' || rule.protocol === protocol);
  const local = 'routes' in candidate ? candidate.local : candidate;
  const observed = (transport: Transport) => 'routes' in candidate
    && [...candidate.routes.values()].some(protocols => protocols.has(transport));
  const direct = local && !local.iceOnly;
  const tcp = allowed('tcp') && settings.easyTier && (direct || observed('tcp'));
  const udp = allowed('udp') && ((settings.webRtc && local)
    || ((settings.webRtc || settings.easyTier) && (direct || observed('udp'))));
  if (tcp && udp) return 'all';
  if (tcp) return 'tcp';
  if (udp) return 'udp';
  return undefined;
}

/** IP rules are shared when an address is both directly assigned and observed by a server. */
export function candidateAddresses(locals: LocalCandidate[] | null, mappings: ExitMapping[]) {
  const addresses = new Map<string, CandidateAddress>();
  function entry(ip: string) {
    const item: CandidateAddress = addresses.get(ip) ?? { ip, routes: new Map() };
    addresses.set(ip, item);
    return item;
  }
  // Keep exits at the top, even on computers with dozens of virtual adapters.
  for (const mapping of mappings) {
    if (typeof mapping?.ip !== 'string' || typeof mapping.source !== 'string') continue;
    const ip = candidateIp(mapping.ip);
    const source = candidateIp(mapping.source);
    if (!ip || !source || !['tcp', 'udp'].includes(mapping.protocol)) continue;
    const { routes } = entry(ip);
    const protocols = routes.get(source) ?? new Set<Transport>();
    protocols.add(mapping.protocol);
    routes.set(source, protocols);
  }
  for (const local of locals ?? []) entry(local.ip).local = local;
  return addresses;
}

/** Parse literals only. This is never a dial target and must not resolve host names. */
export function candidateIp(input: string): string | undefined {
  const value = input.trim();
  if (!value || value.length > 45) return undefined;
  if (value.includes(':')) {
    if (!/^[\da-f:.]+$/i.test(value)) return undefined;
    try {
      const ip = new URL(`http://[${value}]/`).hostname.slice(1, -1);
      if (ip === '::' || ip === '::1' || ip.startsWith('ff') || ip.startsWith('::ffff:')) return undefined;
      return ip;
    } catch { return undefined; }
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return undefined;
  const parts = value.split('.').map(Number);
  if (parts.join('.') !== value || parts.some(part => part > 255)
    || parts[0] === 0 || parts[0] === 127 || parts[0] >= 224) return undefined;
  return value;
}
