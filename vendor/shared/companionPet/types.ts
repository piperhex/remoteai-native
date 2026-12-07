import type { Language } from '../localization/language';
import type { PetUsageState } from './usePetUsage';

export type CompanionPetStatus = 'waiting' | 'error' | 'completed' | 'running';
export type CompanionPetPose = CompanionPetStatus | 'idle';

export interface CompanionPetItem {
  id: string;
  title: string;
  status: CompanionPetStatus;
  updatedAt?: number;
  completedTurn?: string;
  replyOnly?: boolean;
}

type PetLabel = 'title' | 'enabled' | 'import' | 'importFolder' | 'importHint' | 'importError' | 'storageError'
  | 'appearance' | 'dragon' | 'whale' | 'claude' | 'imported' | 'useDefault' | 'idle' | CompanionPetStatus
  | 'tasks' | 'close' | 'open'
  | 'loading' | 'pendingCount' | 'size' | 'preview' | 'previewState' | 'autoPreview'
  | 'poseIdle' | 'poseRunning' | 'poseWaiting' | 'poseCompleted' | 'poseError' | 'usageTitle' | 'usageEnabled'
  | 'dataDetails';

type UsageLabel = 'providers.table.balance' | 'providers.table.todayTokens' | 'providers.table.totalTokens'
  | 'providers.balance.unlimited' | 'providers.balance.notConfigured' | 'providers.balance.unavailable'
  | 'providers.balance.failed' | 'settings.quotaDisplay.short'
  | 'settings.quotaDisplay.stale';

export type CompanionPetTranslate = (
  key: `companionPet.${PetLabel}` | UsageLabel | 'settings.sections.shortcuts.title'
    | `settings.shortcuts.${'unassigned' | 'clear' | 'hint' | 'error.invalid'}`,
  values?: Record<string, string | number>,
) => string;

export interface CompanionPetProps {
  items: readonly CompanionPetItem[];
  onOpen: (item: CompanionPetItem) => void;
  t: CompanionPetTranslate;
  floatingWindow?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onStartDrag?: () => void;
  usage?: PetUsageState;
  usageSource?: import('./usage').PetUsageSource;
  usageSourceName?: string;
  language?: Language;
  formatUsageAmount?: (value: number, unit: string) => string;
  reply?: import('./reply').PetReplyView;
  onReply?: (key: string) => void;
  initialPanel?: 'usage';
}
