import { uiText } from "../localization/uiText";
export interface RequestError {
  message: string;
  additionalDetails?: string | null;
  retryAtMs?: number;
  occurredAtMs?: number;
  eventId?: string;
  codexErrorInfo?: unknown;
}

export const MODEL_CAPACITY_MESSAGE = "Selected model is at capacity. Please try a different model.";

export function isModelCapacityError(error?: RequestError | null): boolean {
  // Older hosts only supplied a deadline for an upstream model-capacity response.
  return (!!error?.retryAtMs && !error.eventId && !error.occurredAtMs) || error?.codexErrorInfo === "serverOverloaded"
    || [error?.message, error?.additionalDetails].some((text) => typeof text === "string"
      && /\b(?:selected\s+model\s+is\s+at\s+capacity|our servers are currently overloaded)\b/i.test(text));
}

function redactCredentials(text: string): string {
  // Proxy diagnostics can echo request credentials; retain the failure reason, not authentication values.
  return text.replace(/(Bearer\s+)[^\s"',;]+/gi, uiText("client.conversation.1Redacted"))
    .replace(/(["']?(?:api[-_]?key|access_token|refresh_token|token|password)["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi,
      uiText("client.conversation.1Redacted"))
    .replace(/(https?:\/\/)[^/\s:@]+:[^/@\s]+@/gi, uiText("client.conversation.1Redacted.901978"));
}

/** Codex can wrap the proxy code in its HTTP error envelope. */
export function modelUnavailableForAccount(error?: RequestError) {
  return [error?.message, error?.additionalDetails].some(value => typeof value === 'string'
    && /\bclient\.chat\.modelUnavailableForAccount\b|"code"\s*:\s*"model_unavailable_for_account"/.test(value));
}

export function imageInputUnavailable(error?: RequestError) {
  return [error?.message, error?.additionalDetails].some(value =>
    typeof value === 'string' && /\bclient\.imageGeneration\.inputUnavailable\b/.test(value));
}

export function proxyRequestInterrupted(error?: RequestError) {
  return [error?.message, error?.additionalDetails].some(value =>
    typeof value === 'string' && /\bclient\.proxyWebSocket\.interrupted\b/.test(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Only decode the proxy's own error envelope, never a peer's raw close text. */
function interruptionReason(text?: string | null) {
  if (typeof text !== 'string') return;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return;
  try {
    const envelope: unknown = JSON.parse(text.slice(start, end + 1));
    if (!isRecord(envelope) || !isRecord(envelope.error)) return;
    const { error } = envelope;
    if (error.code !== 'upstream_disconnected' || error.message !== 'client.proxyWebSocket.interrupted') return;
    return interruptionKey(error.proxy_reason);
  } catch {
    // Older clients persisted a plain message or a truncated error.
    return;
  }
}

function interruptionKey(reason: unknown) {
  switch (reason) {
    case 'service_restart': return 'client.proxyWebSocket.serviceRestart';
    case 'try_later': return 'client.proxyWebSocket.tryLater';
    case 'timeout': return 'client.proxyWebSocket.timeout';
    case 'invalid_reply': return 'client.proxyWebSocket.invalidReply';
    case 'connection_closed': return 'client.proxyWebSocket.connectionClosed';
  }
}

/** Keep the diagnostic text readable without rendering upstream content as HTML. */
export function requestErrorDetails(error: RequestError): string {
  if (proxyRequestInterrupted(error)) {
    const reason = interruptionReason(error.message) ?? interruptionReason(error.additionalDetails);
    return uiText(reason ?? 'client.proxyWebSocket.unknownReason');
  }
  if (modelUnavailableForAccount(error)) return uiText("client.chat.modelUnavailableForAccount");
  if (imageInputUnavailable(error)) return uiText("client.imageGeneration.inputUnavailable");
  return [...new Set([error.message, error.additionalDetails]
    .filter((part): part is string => typeof part === "string" && Boolean(part.trim()))
    .map((part) => redactCredentials(part.trim())))].join("\n\n");
}
