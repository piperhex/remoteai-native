import { CHAT_PROTOCOL_VERSION } from '../handshake';

/** A valid chat host with no optional capabilities enabled. */
export const basicChatHandshake = { protocolVersion: CHAT_PROTOCOL_VERSION, approvals: [] };
