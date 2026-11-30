import { composerTrigger, type TextSelection } from '../remote-chat/client/skillDraft';

export function composerMenuTrigger(text: string, selection: TextSelection) {
  const command = composerTrigger(text, selection);
  if (command) return { ...command, conversations: false, files: false, ssh: false, computers: false };
  if (selection.start !== selection.end) return null;
  const computer = text.slice(0, selection.start).match(/(?:^|\s)[#＃][@＠]([^\s#@＃＠]*)$/u);
  if (computer) return { start: selection.start - computer[1].length - 2, end: selection.start,
    query: computer[1], skillsOnly: false, conversations: false, files: false, ssh: false, computers: true };
  const ssh = text.slice(0, selection.start).match(/(?:^|\s)#([^\s#]*)$/u);
  if (ssh) return { start: selection.start - ssh[1].length - 1, end: selection.start,
    query: ssh[1], skillsOnly: false, conversations: false, files: false, ssh: true, computers: false };
  const file = text.slice(0, selection.start).match(/(?:^|\s)%([^\s%]*)$/u);
  if (file) return { start: selection.start - file[1].length - 1, end: selection.start,
    query: file[1], skillsOnly: false, conversations: false, files: true, ssh: false, computers: false };
  const match = text.slice(0, selection.start).match(/(?:^|\s)@([^\s@/]*)$/u);
  return match ? { start: selection.start - match[1].length - 1, end: selection.start,
    query: match[1], skillsOnly: true, conversations: true, files: false, ssh: false, computers: false } : null;
}
