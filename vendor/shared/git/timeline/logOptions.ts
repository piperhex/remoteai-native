export const LOG_OPTIONS_KEY = 'remoteai.git.log.view.v1';
const defaults = {
  compactRefs: true, tagNames: false, longEdges: false, commitTimestamp: false, refsLeft: false,
  authorColumn: true, dateColumn: true, hashColumn: true,
  myCommits: true, mergeCommits: true, currentBranch: true, notPicked: false,
};
export type LogOptions = typeof defaults;
export type LogOption = keyof LogOptions;

/** Only known switches may cross the native document bridge or enter preference storage. */
export function logOptions(value?: unknown): LogOptions {
  const options = { ...defaults };
  if (!value || typeof value !== 'object') return options;
  const fields = value as Record<string, unknown>;
  for (const key of Object.keys(defaults) as LogOption[]) {
    if (typeof fields[key] === 'boolean') options[key] = fields[key];
  }
  return options;
}
