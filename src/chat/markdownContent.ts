import { t } from '../i18n';
import { messageSections, type ReviewComment } from '../../vendor/shared/conversation/messageDirectives';
import { parseFileReference } from '../../vendor/shared/chat/fileReference';
import { parseMarkdown, type MarkdownNode } from './markdownTree';

export type MarkdownContent = { type: 'block'; node: MarkdownNode } | { type: 'review'; comment: ReviewComment };

/** Share desktop directive parsing so fenced examples and partial streamed comments remain Markdown. */
export function markdownContent(text: string, user = false, fileCitations = true): MarkdownContent[] {
  if (user) return parseMarkdown(text, true).map(node => ({ type: 'block', node }));
  return messageSections(text).flatMap<MarkdownContent>((section) => section.type === 'review'
    ? [section] : parseMarkdown(section.text, false, { fileCitations }).map(node => ({ type: 'block', node })));
}

export function reviewLocation(comment: ReviewComment) {
  const location = comment.start ? `${comment.file}:${comment.start}` : comment.file;
  const end = comment.end && comment.start && comment.end > comment.start ? `–${comment.end}` : '';
  return { reference: parseFileReference(location),
    label: `${comment.file}${comment.start ? t("client.mobile.lines", { value1: comment.start, value2: end }) : ''}` };
}
