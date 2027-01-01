import type { ProjectBlame, ProjectBlameCommit } from './protocol';

const SECONDS_PER_DAY = 86_400;
const RECENCY_HALF_LIFE_DAYS = 120;
const OLDEST_OPACITY = 0.08;
const RECENCY_OPACITY_RANGE = 0.4;

/** Use absolute age so the same commit has the same shade across files. */
export function blameRecencyOpacity(time: number, now: number): number {
  if (!Number.isFinite(time)) return OLDEST_OPACITY;
  const ageDays = Math.max(0, now - time) / SECONDS_PER_DAY;
  return OLDEST_OPACITY + RECENCY_OPACITY_RANGE * 2 ** (-ageDays / RECENCY_HALF_LIFE_DAYS);
}

export function blameCommitAt(blame: Pick<ProjectBlame, 'commits' | 'ranges'>, line: number | null) {
  if (line === null) return undefined;
  let low = 0, high = blame.ranges.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (blame.ranges[middle].start <= line) low = middle + 1;
    else high = middle;
  }
  const range = blame.ranges[low - 1];
  return range && line < range.start + range.count && range.commit !== null
    ? blame.commits[range.commit] : undefined;
}

/** Format the author's wall clock, including dates near midnight in other time zones. */
export function commitDateTime(commit: ProjectBlameCommit) {
  const zone = /^([+-])(\d{2})(\d{2})$/.exec(commit.timezone);
  const offset = zone ? (Number(zone[2]) * 60 + Number(zone[3])) * (zone[1] === '-' ? -1 : 1) : 0;
  const date = new Date((commit.time + offset * 60) * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 16).replace('T', ' ') : '';
}
