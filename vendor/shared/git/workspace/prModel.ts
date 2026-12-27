import type { GitPrCreation, GitPrLine, GitPrSummary, GitPrTarget } from '../../remote-chat/gitExtras/workspace';
import type { Label } from './model';

export function targetOf(pr: GitPrSummary): GitPrTarget {
  return { number: pr.number, oid: pr.headRefOid, url: pr.url,
    base: pr.baseRefName, baseOid: pr.baseRefOid };
}

/** Read flags belong to this exact repository and comparison, not just a PR number or head SHA. */
export function reviewKey(pr: GitPrSummary) {
  return JSON.stringify(targetOf(pr));
}

export function creationSource(target: GitPrCreation) {
  return target.sourceRepo + ':' + target.source;
}

export function lineKey(line: GitPrLine | undefined) {
  return line ? JSON.stringify([line.path, line.side, line.line]) : '';
}

export function stateLabel(state: string): Label {
  switch (state.toUpperCase()) {
    case 'OPEN': return 'opened';
    case 'CLOSED': return 'closed';
    case 'MERGED': return 'merged';
    case 'APPROVED': return 'approved';
    case 'CHANGES_REQUESTED': return 'changesRequested';
    case 'REVIEW_REQUIRED': return 'reviewRequired';
    case 'COMMENTED': return 'comment';
    case 'SUCCESS': return 'passed';
    case 'CONFLICTING': return 'conflicts';
    case 'IN_PROGRESS': return 'running';
    case 'FAILURE':
    case 'CANCELLED':
    case 'ERROR':
    case 'TIMED_OUT': return 'failed';
    default: return 'pending';
  }
}

export interface ReviewRow {
  text: string; line?: GitPrLine; kind: string;
}

/** GitHub review comments refer to old lines for deletions and new lines for additions. */
export function reviewRows(text: string, path: string): ReviewRow[] {
  let old = 0;
  let next = 0;
  let inHunk = false;
  return text.split('\n').map(row => {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (header) {
      old = Number(header[1]); next = Number(header[2]); inHunk = true;
    }
    const kind = row[0] ?? '';
    let line: GitPrLine | undefined;
    if (inHunk && kind === '+') line = { path, side: 'RIGHT', line: next++ };
    if (inHunk && kind === '-') line = { path, side: 'LEFT', line: old++ };
    if (inHunk && kind === ' ') { old++; next++; }
    return { text: row, kind, line };
  });
}
