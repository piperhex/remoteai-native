/** Only identifiers travel to the host. Prompts, credentials and raw replies stay there. */
export interface SourceId {
  kind: 'official' | 'provider';
  id: string;
}

export interface Target extends SourceId { model: string }
export interface Source extends Target { name: string; models: string[] }

export type Request =
  | { action: 'list' }
  | { action: 'start'; runId: string; target: Target }
  | { action: 'status' | 'cancel'; runId: string };

export interface FingerprintTransport { request<T>(request: Request): Promise<T> }

const failures = [
  'unavailable', 'unsupported', 'busy', 'expired', 'connection', 'credentials', 'quota',
  'invalidReply', 'reference', 'insufficient', 'notModel', 'interrupted', 'disconnected',
] as const;

export type Failure = typeof failures[number];

export interface Sample { count: number; expectedCount: number; failure: Failure | null }
export interface Candidate {
  model: string;
  name: string;
  family: string;
  score: number;
  probability: number | null;
}

export interface Progress {
  phase: 'running' | 'cancelling' | 'cancelled' | 'complete' | 'failed';
  samples: Sample[];
  analysis: { referenceDate: string; usedSamples: number; candidates: Candidate[] } | null;
  failure: Failure | null;
}

export interface Result {
  target: Target;
  progress?: Progress;
}

export const SAMPLE_LIMIT = 3;
export const sourceKey = ({ kind, id }: SourceId) => JSON.stringify([kind, id]);
export const resultKey = ({ kind, id, model }: Target) => JSON.stringify([kind, id, model]);

function validSample(sample: Sample) {
  return sample && Number.isSafeInteger(sample.count) && sample.count >= 0
    && Number.isSafeInteger(sample.expectedCount) && sample.expectedCount > 0
    && (sample.failure === null || failures.includes(sample.failure));
}

function validCandidate(item: Candidate) {
  if (!item || typeof item.model !== 'string' || typeof item.name !== 'string'
    || typeof item.family !== 'string' || !Number.isFinite(item.score)) return false;
  const p = item.probability;
  return p === null || (Number.isFinite(p) && p >= 0 && p <= 1);
}

/** Older computers may not implement the operation yet. Never treat a generic acknowledgement as a result. */
export function isProgress(reply: Progress): boolean {
  if (!reply || !Array.isArray(reply.samples) || reply.samples.length > SAMPLE_LIMIT
    || !reply.samples.every(validSample) || (reply.failure !== null && !failures.includes(reply.failure))) return false;
  if (reply.phase === 'complete') {
    const candidates = reply.analysis?.candidates;
    return reply.failure === null && reply.samples.length === SAMPLE_LIMIT
      && reply.samples.every(sample => sample.failure === null && sample.count > 0)
      && Array.isArray(candidates) && candidates.length > 0 && candidates.length <= 5
      && typeof reply.analysis?.referenceDate === 'string' && reply.analysis.usedSamples === SAMPLE_LIMIT
      && candidates.every(validCandidate);
  }
  if (reply.analysis !== null) return false;
  if (reply.phase === 'failed') return reply.failure !== null;
  return ['running', 'cancelling', 'cancelled'].includes(reply.phase) && reply.failure === null;
}

export function isSourceList(items: Source[]): boolean {
  return Array.isArray(items) && items.every(item => item && (item.kind === 'official' || item.kind === 'provider')
    && typeof item.name === 'string' && typeof item.id === 'string' && typeof item.model === 'string'
    && Array.isArray(item.models) && item.models.includes(item.model)
    && item.models.every((model: string) => typeof model === 'string'))
    && new Set(items.map(sourceKey)).size === items.length;
}

/** The hosted compatibility layer can return Rust variant names. Never display unknown RPC errors. */
export function failureCode(error: unknown): Failure {
  const value = error instanceof Error ? error.message : error;
  if (typeof value !== 'string') return 'disconnected';
  return failures.find(code => code.toLowerCase() === value.toLowerCase()) ?? 'disconnected';
}

export function replaceResult(results: Result[], next: Result) {
  const key = resultKey(next.target);
  const found = results.findIndex(item => resultKey(item.target) === key);
  if (found === -1) return [...results, next];
  return results.map((item, index) => index === found ? next : item);
}
