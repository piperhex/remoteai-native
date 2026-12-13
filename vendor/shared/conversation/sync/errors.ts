const errorMessages = new Map([
  ['CONVERSATION_SYNC_CHANGED', 'client.conversationSync.changed'],
  ['CONVERSATION_SYNC_INCOMPATIBLE',
    'client.errorsConversations.theConversationDataFormatsOfTheTwoFoldersAreIncompatible'],
] as const);

function errorCode(error: unknown): string | undefined {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
}

export function syncErrorMessage(error: unknown) {
  const code = errorCode(error);
  for (const [protocol, message] of errorMessages) {
    if (code === protocol || code === message) return message;
  }
  return 'client.conversationSync.failed';
}

export function canRetrySync(error: unknown) {
  const code = errorCode(error);
  return code !== 'CONVERSATION_SYNC_INVALID' && syncErrorMessage(error) === 'client.conversationSync.failed';
}
