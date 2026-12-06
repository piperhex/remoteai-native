import { mergeReviewFiles } from '../../vendor/shared/chat/reviewFiles';
import { completedTurnFiles } from '../../vendor/shared/chat/turnPresentation';
import type { Turn } from './types';

export * from '../../vendor/shared/chat/turnPresentation';

export function visibleTurnFiles(turn: Turn) {
  return mergeReviewFiles(completedTurnFiles(turn), turn.workspaceObservation, turn.reviewCwd).summary;
}
