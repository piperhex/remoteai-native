import type { AgentSession, ExternalEngine, GuiEngine, ThreadLink, ThreadSwitch } from './types';

export const externalEngines = ['claude', 'gemini'] as const;
export const sessionKey = (session: AgentSession) =>
  session.engine === 'codex' ? session.id : `cli:${session.engine}:${session.id}`;

export function linkSession(link: ThreadLink, engine: GuiEngine): AgentSession | undefined {
  const id = link.sessions[engine];
  return id ? { engine, id } : undefined;
}

export const rootSession = (link: ThreadLink) => linkSession(link, link.segments[0].engine)!;
export const activeSession = (link: ThreadLink) => linkSession(link, link.segments.at(-1)!.engine)!;
export const sessionLink = (links: ThreadLink[], session?: AgentSession) =>
  session && links.find(link => link.sessions[session.engine] === session.id);

export function switchEngine(source: AgentSession, target: AgentSession): ExternalEngine {
  if (target.engine !== 'codex') return target.engine;
  if (source.engine !== 'codex') return source.engine;
  throw new Error('client.cliGui.invalidRequest');
}

export function validThreadLinks(links: ThreadLink[]) {
  const claimed = new Set<string>();
  return Array.isArray(links) && links.every(link => {
    if (!link?.sessions || !Array.isArray(link.segments) || link.segments.length < 2) return false;
    const previous = new Map<string, number>();
    const seen = new Set<string>();
    for (const [index, step] of link.segments.entries()) {
      if (!step || !['codex', 'claude', 'gemini'].includes(step.engine)
        || step.engine === link.segments[index - 1]?.engine) return false;
      const id = link.sessions[step.engine];
      if (!id || typeof id !== 'string' || id.length > 200 || /[\/\\\x00-\x1f\x7f]/u.test(id)) return false;
      if (!seen.has(step.engine)) {
        const key = step.engine + ':' + id;
        if (claimed.has(key)) return false;
        claimed.add(key);
        seen.add(step.engine);
      }
      if (index === link.segments.length - 1) {
        if (step.through !== undefined) return false;
      } else if (step.engine === 'codex') {
        if (typeof step.through !== 'string' || step.through.length > 200) return false;
      } else {
        if (typeof step.through !== 'number' || !Number.isSafeInteger(step.through)
          || step.through < (previous.get(step.engine) ?? 0)) return false;
        previous.set(step.engine, step.through);
      }
    }
    return seen.size === Object.keys(link.sessions).length;
  });
}

/** Each accepted transition closes one interval. A stale writer cannot append to a newer timeline. */
export function appendSwitch(links: ThreadLink[], request: ThreadSwitch, ordinal?: number): ThreadLink {
  const { source, target, revision } = request;
  if (source.engine === target.engine) throw new Error('client.cliGui.invalidRequest');
  const previous = sessionLink(links, source);
  if ((previous?.segments.length ?? 0) !== revision || (previous && activeSession(previous).engine !== source.engine)) {
    throw new Error('client.cliGui.busy');
  }
  const existing = previous?.sessions[target.engine];
  if ((existing && existing !== target.id) || (!existing && sessionLink(links, target))) {
    throw new Error('client.cliGui.invalidRequest');
  }
  const through = source.engine === 'codex' ? request.codexTurnId ?? '' : ordinal;
  if (through === undefined) throw new Error('client.cliGui.historyFailed');
  return {
    sessions: { ...previous?.sessions, [source.engine]: source.id, [target.engine]: target.id },
    segments: [...previous?.segments.slice(0, -1) ?? [], { engine: source.engine, through }, { engine: target.engine }],
  };
}

export function replaceLink(links: ThreadLink[], next: ThreadLink) {
  const root = rootSession(next);
  return [...links.filter(link => link.sessions[root.engine] !== root.id), next];
}
