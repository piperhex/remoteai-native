import type { CompanionPetItem } from './types';

export interface PetReplyTarget { threadId: string; turnId: string }
export interface PetReplyOffer { turnId: string; text: string }
export interface PetReplySource {
  readPetReply(target: PetReplyTarget): Promise<PetReplyOffer | null>;
  sendPetReply(target: PetReplyTarget, text: string): Promise<boolean>;
}
export interface PetReplyView {
  key: string; itemId: string; title: string; text: string; status: 'ready' | 'sending' | 'failed';
}

export function newestReply<T extends CompanionPetItem>(items: readonly T[]) {
  return items.filter(item => item.status === 'completed' && item.completedTurn)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
}
