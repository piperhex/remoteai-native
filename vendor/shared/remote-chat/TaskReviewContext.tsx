import { createContext, useContext, type ReactNode } from 'react';
import type { ChatController } from './client/controller';
import type { ChatState, Turn } from './client/types';
import { PROJECT_PREFIX } from './projectComputer';
import { liveChat } from './connectionHealth';
import type { ReviewClient } from './taskReview';

interface ReviewContext {
  projectComputer: boolean;
  client: ReviewClient; threadId: string; cwd: string; ready: boolean; active: boolean;
  send: (text: string) => Promise<boolean>;
}
const Context = createContext<ReviewContext | null>(null);

export function TaskReviewProvider({ controller, state, active, children, externalProject }: {
  controller: ChatController; state: ChatState; active: boolean; children: ReactNode;
  externalProject?: Pick<ReviewContext, 'threadId' | 'cwd' | 'send'>;
}) {
  // Claude and Gemini own their sessions independently of the selected Codex thread.
  const threadId = externalProject?.threadId ?? state.selected?.id ?? '';
  const send = (text: string) => {
    if (externalProject) return externalProject.send(text);
    if (controller.snapshot().selected?.id !== threadId) return Promise.resolve(false);
    return controller.send({ text, access: controller.snapshot().settings.access });
  };
  const key = externalProject?.cwd ?? state.selected?.cwd ?? '';
  const project = key.startsWith(PROJECT_PREFIX) ? controller.projectClients.forWorkspace(key) : undefined;
  return <Context.Provider value={{ client: project?.tools.review ?? controller.guiTools.review,
    threadId, cwd: project?.cwd ?? key, projectComputer: !!project,
    ready: liveChat(state), active, send }}>{children}</Context.Provider>;
}

export const useTaskReviewContext = () => useContext(Context);

export function useTaskReviewAvailable(status: Turn['status']) {
  const context = useTaskReviewContext();
  return !!context && ['completed', 'failed', 'interrupted'].includes(status);
}
