export interface MailServerSettings {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

export const mailServerPorts: Record<'imap' | 'smtp', readonly number[]> = { imap: [993, 143], smtp: [465, 587] };
export const DEFAULT_MAIL_SERVERS: MailServerSettings = {
  imapHost: '', imapPort: mailServerPorts.imap[0], smtpHost: '', smtpPort: mailServerPorts.smtp[0],
};
export function formatMailServerPort(port: number) {
  const implicitTls = port === mailServerPorts.imap[0] || port === mailServerPorts.smtp[0];
  return port + (implicitTls ? ' · TLS' : ' · STARTTLS');
}

// The server resolves and verifies public destinations on every connection.
const hostname = /^[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+$/u;
export function isValidMailServers(servers: MailServerSettings) {
  return hostname.test(servers.imapHost.trim()) && mailServerPorts.imap.includes(servers.imapPort)
    && hostname.test(servers.smtpHost.trim()) && mailServerPorts.smtp.includes(servers.smtpPort);
}
