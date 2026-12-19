import { CONNECTION_ERRORS } from './connectionErrors';
import type { GuiEvent } from './client/types';

// The protocol version is independent of the app release and optional capability flags.
export const CHAT_PROTOCOL_VERSION = 1;
export const chatHandshake = {
  protocolVersion: CHAT_PROTOCOL_VERSION, directorySyncV1: true, projectDirectoryV1: true,
};

export function validateChatHandshake(body: unknown): asserts body is {
  protocolVersion: typeof CHAT_PROTOCOL_VERSION;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('protocolVersion' in body)
    || body.protocolVersion !== CHAT_PROTOCOL_VERSION) throw new Error(CONNECTION_ERRORS.incompatible);
}

export function chatApprovals(response: unknown): GuiEvent[] {
  validateChatHandshake(response);
  if (!('approvals' in response) || !Array.isArray(response.approvals)) throw new Error(CONNECTION_ERRORS.invalid);
  return response.approvals as GuiEvent[];
}
