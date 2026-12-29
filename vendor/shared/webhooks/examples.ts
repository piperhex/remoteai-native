import { t } from '../localization/browserClient';

export const operations = [
  { action: 'message', label: 'client.webhooks.deliver', hint: 'client.webhooks.deliverHint' },
  { action: 'device.list', label: 'client.webhooks.devices', hint: 'client.webhooks.devicesHint' },
  { action: 'project.list', label: 'client.webhooks.projects', hint: 'client.webhooks.projectsHint' },
  { action: 'conversation.create', label: 'client.webhooks.createChat', hint: 'client.webhooks.createHint' },
  { action: 'conversation.list', label: 'client.webhooks.list', hint: 'client.webhooks.listHint' },
  { action: 'conversation.read', label: 'client.webhooks.read', hint: 'client.webhooks.readHint' },
  { action: 'conversation.append', label: 'client.webhooks.append', hint: 'client.webhooks.appendHint' },
  { action: 'conversation.stop', label: 'client.webhooks.stop', hint: 'client.webhooks.stopHint' },
] as const;

export type Operation = typeof operations[number]['action'];
export type ExampleTarget =
  | { routing: 'request' }
  | { routing: 'fixed' | 'legacy'; deviceId: string; deviceName?: string; cwd?: string; requestTargets: boolean };

export function availableOperations(routing: ExampleTarget['routing']) {
  return operations.filter(item => routing !== 'legacy' || item.action !== 'device.list');
}

function parameters(action: Operation) {
  const message = t('client.webhooks.sampleText');
  const title = t('client.webhooks.sampleTitle');
  const threadId = 'THREAD_ID';
  switch (action) {
    case 'message': return { title, message, requestId: 'review-42' };
    case 'conversation.create':
      return { title: t('client.webhooks.sampleChatTitle'), message, requestId: 'start-42' };
    case 'device.list': case 'project.list': case 'conversation.list': return {};
    case 'conversation.read': return { threadId };
    case 'conversation.append': return { threadId, message, requestId: 'followup-42' };
    case 'conversation.stop': return { threadId, turnId: 'TURN_ID' };
  }
}

function requestTarget(action: Operation, target: ExampleTarget) {
  if (target.routing === 'request') return action === 'device.list' ? {} : { deviceId: 'DEVICE_ID' };
  // Previous servers only accept cwd on conversation requests and reject deviceId on device.list.
  const explicit = target.routing === 'fixed' && target.requestTargets;
  const sendDevice = target.routing === 'fixed' && (explicit || action !== 'device.list');
  const sendProject = explicit || action.startsWith('conversation.');
  return {
    deviceId: sendDevice ? target.deviceId : undefined,
    cwd: sendProject && target.cwd ? target.cwd : undefined,
  };
}

function targetComment(target: ExampleTarget, includesId: boolean) {
  if (target.routing === 'request') return [];
  const { deviceName, deviceId, cwd } = target;
  const computer = deviceName && !includesId ? `${deviceName} (${deviceId})` : deviceName || deviceId;
  const parts = [`${t('client.webhooks.target')}  ${computer}`];
  if (cwd) parts.push(`${t('client.webhooks.defaultProject')}  ${cwd}`);
  // User-supplied names and paths must never start another line of shell input.
  return ['# ' + parts.join('  ·  ').replace(/[\p{Cc}\u2028\u2029]/gu, ' ')];
}

/** Include only the selected target and public endpoint. Never accept the one-time key. */
export function requestExample(address: string, action: Operation, target: ExampleTarget) {
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const destination = requestTarget(action, target);
  const body = { action, ...destination, ...parameters(action) };
  // Windows curl can transcode command-line arguments. A quoted heredoc keeps the JSON in UTF-8.
  const command = [
    `curl --fail-with-body -X POST ${quote(address)}`,
    '  -H "Authorization: Bearer $WEBHOOK_KEY"',
    "  -H 'Content-Type: application/json'",
    "  --data-binary @- <<'JSON'",
  ].join(' \\\n');
  return [...targetComment(target, !!destination.deviceId), command, JSON.stringify(body, null, 2), 'JSON'].join('\n');
}

export function allExamples(address: string, target: ExampleTarget) {
  const { routing } = target;
  const guide = [
    `# ${t('client.webhooks.title')} · ${t('client.webhooks.example')}`,
    t('client.webhooks.guideIntro'),
  ];
  if (routing !== 'legacy') {
    guide.push(t(routing === 'request' ? 'client.webhooks.deviceHint' : 'client.webhooks.fixedHint'));
  }
  guide.push(t('client.webhooks.guideTitle'), t('client.webhooks.guideIds'), t('client.webhooks.guideRetry'),
    t('client.webhooks.guideResults'));
  if (routing !== 'legacy') guide.push(t('client.webhooks.guideFailures'));
  const entries = availableOperations(routing);
  const ordered = [...entries.filter(item => item.action === 'device.list'),
    ...entries.filter(item => item.action !== 'device.list')];
  for (const { action, label, hint } of ordered) {
    guide.push(`## ${t(label)} · ${action}`, t(hint),
      ['```bash', requestExample(address, action, target), '```'].join('\n'));
  }
  return guide.join('\n\n');
}
