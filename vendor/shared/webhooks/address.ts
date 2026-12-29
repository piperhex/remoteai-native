import { publicHost } from '../remote-chat/publicEndpoints';

// The connection diagnostics also accept documentation and transition networks.
// A webhook address must not advertise those ranges to an external sender.
const reservedV4 = ['192.0.0.', '192.0.2.', '192.31.196.', '192.52.193.', '192.175.48.',
  '192.88.99.', '198.51.100.', '203.0.113.'];

function publicIPv6(ip: string) {
  if (!publicHost(ip) || ip.startsWith('2002:') || ip.startsWith('2620:4f:8000:')) return false;
  const [first, second] = ip.split(':');
  const group = parseInt(second || '0', 16);
  if (first === '2001') return group >= 0x200 && group !== 0xdb8;
  return first !== '3fff' || group >= 0x1000;
}

// These checks are local. Reachability and DNS depend on the sender's network.
function publicEndpoint(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '');
  if (host.startsWith('[')) return publicIPv6(host.slice(1, -1));
  if (/^[\d.]+$/.test(host)) {
    return publicHost(host) && host !== '168.63.129.16' && !reservedV4.some(prefix => host.startsWith(prefix));
  }
  const labels = host.split('.');
  return labels.length > 1 && host.length <= 253 && /^[a-z]/.test(labels.at(-1) ?? '') &&
    labels.every(label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(label)) &&
    !/(?:^|\.)(?:localhost|local|lan|internal|home\.arpa|localdomain|invalid)$/.test(host);
}

/** Public delivery and authenticated management can use different gateways. */
export function publicWebhookBase(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https:\/\/[^/]/i.test(value) || /[?#\\\x00-\x1f]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port === '0' || !publicEndpoint(url.hostname)) return;
    for (const segment of value.split('/').slice(3)) {
      const part = decodeURIComponent(segment);
      if (part === '.' || part === '..' || /[/\\\x00-\x1f\x7f-\x9f]/.test(part)) return;
    }
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch { return; }
}
