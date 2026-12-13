// Absolute bounds protect the in-memory editor, local storage and attachment buffers. The configured
// limits govern new uploads, so lowering them never makes an existing local or cloud document unreadable.
export const MIND_MAP_FIELDS = {
  mindMapRequestMaxKiB: { min: 1, max: 4096, default: 512 },
  mindMapNodeLimit: { min: 1, max: 20000, default: 4000 },
  mindMapAttachmentLimit: { min: 1, max: 1024, default: 256 },
  mindMapAttachmentMaxMiB: { min: 1, max: 64, default: 16 },
} as const;

export type MindMapLimits = { [K in keyof typeof MIND_MAP_FIELDS]: number };
export const DEFAULT_MAP_LIMITS: MindMapLimits = {
  mindMapRequestMaxKiB: MIND_MAP_FIELDS.mindMapRequestMaxKiB.default,
  mindMapNodeLimit: MIND_MAP_FIELDS.mindMapNodeLimit.default,
  mindMapAttachmentLimit: MIND_MAP_FIELDS.mindMapAttachmentLimit.default,
  mindMapAttachmentMaxMiB: MIND_MAP_FIELDS.mindMapAttachmentMaxMiB.default,
};

/** A partial or malformed response must not replace the last working configuration. */
export function parseMapLimits(input: unknown): MindMapLimits | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const result = { ...DEFAULT_MAP_LIMITS };
  for (const key of Object.keys(MIND_MAP_FIELDS) as (keyof MindMapLimits)[]) {
    const value = (input as Record<string, unknown>)[key];
    const { min, max } = MIND_MAP_FIELDS[key];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return;
    result[key] = value;
  }
  return result;
}
