import type { CliState } from './controller';
import type { AgentSession, CliSession, CliTransport, ExternalEngine, ThreadLink } from './types';
import type { Thread } from '../conversation/types';
import type { SendInput } from '../remote-chat/client/types';
import { cliPickerModels, cliRequestEffort } from './modelSelection';
import { modelSelectionError } from '../conversation/modelSelection';
import { MAX_ATTACHMENTS } from '../conversation/attachmentTypes';
import { validateUploadedFiles } from '../remote-chat/composerAttachments';
import { validateChatImages } from '../remote-chat/attachments';
import { canQueue, canSendExternal, hubLink, hubSource, hubTarget, switchBlocked } from './hubSession';
import { externalPrompt } from './filePrompt';
import { projectKey, projectLocation, projectRelative, PROJECT_PREFIX } from '../remote-chat/projectComputer';
import { handoffContext } from './handoff';
import { timelineTurns } from './threadTimeline';
import { activeSession, externalEngines, rootSession, sessionKey, switchEngine, validThreadLinks } from './threadLinks';

export interface CodexDispatch {
  thread?: Thread | null;
  hasOlder?: boolean;
  create: (cwd: string) => Promise<Thread>;
  claimDraft?: (id: string) => void;
  selected?: () => string | undefined;
  send: (input: SendInput, handoff?: string) => Promise<boolean>;
}
export interface HubDispatch {
  state: CliState; transport: CliTransport; host: CodexDispatch;
  createMessageId: () => string;
  current: () => boolean;
  attach: (link: ThreadLink | undefined, created?: CliSession) => void;
}

function externalSelection(state: CliState, engine: ExternalEngine) {
  if (!canSendExternal(state)) throw new Error('client.cliGui.busy');
  const models = state.catalog!.models;
  const error = modelSelectionError(cliPickerModels(models), state);
  if (error) throw new Error(error);
  const chosen = models.find(entry => entry.id === state.model);
  if (!chosen) throw new Error('client.cliGui.accountUnavailable');
  return { engine, model: chosen.id, effort: cliRequestEffort(chosen, state.effort) || undefined };
}

async function connectTarget(dispatch: HubDispatch, target: AgentSession, created?: CliSession) {
  const { state, transport, host } = dispatch;
  const source = hubSource(state);
  const previous = hubLink(state);
  if (!source || source.engine === target.engine) return previous;
  if (!dispatch.current()) throw new Error('client.cliGui.busy');
  const link = await transport.request<ThreadLink>({ action: 'switchThread', engine: switchEngine(source, target),
    source, target, revision: previous?.segments.length ?? 0,
    ...(source.engine === 'codex' && { codexTurnId: host.thread?.turns?.at(-1)?.id }) });
  if (!validThreadLinks([link])
    || sessionKey(rootSession(link)) !== sessionKey(previous ? rootSession(previous) : source)
    || sessionKey(activeSession(link)) !== sessionKey(target) || link.sessions[source.engine] !== source.id
    || link.segments.length !== (previous?.segments.length ?? 1) + 1) throw new Error('client.cliGui.historyFailed');
  dispatch.attach(link, created);
  return link;
}

function historyContext({ state, host }: HubDispatch) {
  const { history, companion, engine } = state;
  const codex = host.thread;
  const link = hubLink(state);
  const source = hubSource(state);
  if (!source) return undefined;
  if (!link && source.engine !== 'codex' && source.engine !== engine
    && (history?.session.id !== source.id || history.session.engine !== source.engine)) {
    throw new Error('client.cliGui.historyFailed');
  }
  if (hubTarget(state, 'codex')?.id !== codex?.id || (link && externalEngines.some(engine =>
    link.sessions[engine] && ![history, companion].some(page => page?.session.engine === engine
      && page.session.id === link.sessions[engine])))) throw new Error('client.cliGui.historyFailed');
  return handoffContext(timelineTurns({ codex, history, companion, link }), engine,
    Boolean(host.hasOlder || history?.hasOlder || companion?.hasOlder));
}

/** Resolve a backing session lazily, only on Send. Never route a provider-specific ID to another adapter. */
export async function dispatchMessage(dispatch: HubDispatch, input: SendInput) {
  const { state, host, transport } = dispatch;
  const { engine, cwd, mode } = state;
  const project = projectLocation(cwd);
  if (cwd.startsWith(PROJECT_PREFIX) && (!project || engine !== 'claude')) {
    throw new Error('client.cliGui.projectUnsupported');
  }
  const source = hubSource(state);
  const target = hubTarget(state);
  if (source && source.engine !== engine && switchBlocked(state)) return false;
  const enqueue = canQueue(state) && (state.selected?.status === 'running' || !!state.history?.queue?.length);
  const context = enqueue ? undefined : historyContext(dispatch);
  if (engine === 'codex') {
    const thread = target ?? await host.create(cwd);
    const selected = () => dispatch.current() && (!host.selected || host.selected() === thread.id);
    if (!selected()) return false;
    await connectTarget(dispatch, { engine, id: thread.id });
    return selected() && host.send(input, context);
  }
  if (input.goalMode) throw new Error('client.cliGui.unsupportedContent');
  const files = [...(input.attachments ?? []), ...(input.skills ?? []).map(({ name, path }) =>
    ({ kind: 'file' as const, name, path }))];
  const runtime = state.runtime[engine];
  if (files.length > MAX_ATTACHMENTS || files.some(item => item.kind !== 'file' && item.kind !== 'folder'
    && !(item.kind === 'conversation' && runtime?.conversationReferencesV1))) {
    throw new Error('client.cliGui.unsupportedContent');
  }
  if (project && files.length && !runtime?.fileAttachmentsV1) throw new Error('client.cliGui.unsupportedContent');
  const attachments = runtime?.fileAttachmentsV1 ? files.map(item => {
    if (!project || item.kind === 'conversation') return item;
    if (!item.path || 'data' in item && item.data !== undefined) throw new Error('client.cliGui.unsupportedContent');
    const path = item.path.startsWith(PROJECT_PREFIX) ? item.path : projectKey(project.deviceId, item.path);
    projectRelative(project, path);
    return { ...item, path };
  }) : [];
  validateUploadedFiles(attachments);
  const text = attachments.length ? input.text : externalPrompt(input.text, files);
  const images = input.images ?? [];
  if (!text.trim() && !images.length && !attachments.length) return false;
  validateChatImages(images, 'relay');
  const selection = externalSelection(state, engine);
  const created = target ? undefined : await transport.request<CliSession>({ ...selection, action: 'create',
    cwd, ...(source && { backing: true }), ...(mode ? { mode } : {}) });
  if (created && (created.engine !== engine || !created.id)) throw new Error('client.cliGui.invalidRequest');
  const id = target?.id ?? created!.id;
  const link = await connectTarget(dispatch, { engine, id }, created);
  if (!source && created) dispatch.attach(undefined, created);
  if (source && (!dispatch.current() || host.selected && host.selected() !== host.thread?.id)) return false;
  await transport.request({ ...selection, action: 'send', id, text, messageId: dispatch.createMessageId(),
    ...(context && { context }), ...(enqueue && { enqueue }), ...(link && { revision: link.segments.length }),
    ...(attachments.length && { attachments }), ...(images.length && { images }) });
  return true;
}
