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
export function imageInputUnavailable(error?: RequestError) {
  return [error?.message, error?.additionalDetails].some(value =>
    typeof value === 'string' && /\bclient\.imageGeneration\.inputUnavailable\b/.test(value));
}

export function proxyRequestInterrupted(error?: RequestError) {
  return [error?.message, error?.additionalDetails].some(value =>
    typeof value === 'string' && /\bclient\.proxyWebSocket\.interrupted\b/.test(value));
}

/** Keep the diagnostic text readable without rendering upstream content as HTML. */
export function requestErrorDetails(error: RequestError): string {
  if (proxyRequestInterrupted(error)) return uiText("client.proxyWebSocket.interrupted");
  if (imageInputUnavailable(error)) return uiText("client.imageGeneration.inputUnavailable");
  return [...new Set([error.message, error.additionalDetails]
    .filter((part): part is string => typeof part === "string" && Boolean(part.trim()))
    .map((part) => redactCredentials(part.trim())))].join("\n\n");
}
