import type { CodexConfigClient } from '../codex-config/client';
import type { GuiAutoSwitchSettings } from '../conversation/autoSwitchSettings';
import type { ImageSelection, ImageSettings, ImageSettingsApi } from './imageAccounts';
import type { P2pClient } from './p2pSettings';

export type HomeMode = 'copy' | 'fresh' | 'restore';
export interface HomeChange { path: string; mode: HomeMode }
export interface HomeLocations {
  current: string;
  history: { id: string; path: string }[];
  pending: HomeChange | null;
  failed: boolean;
}
export interface HomeClient extends Pick<import('./projectDirectories').ProjectPickerProps, 'load' | 'mutate'> {
  read: () => Promise<HomeLocations>;
  change: (change: HomeChange | null) => Promise<HomeLocations>;
}

export interface SettingsStore<T> {
  read: () => Promise<T>;
  write: (settings: T) => Promise<T>;
}

export type ProxyScope = 'agentHub' | 'local';
export interface ProxyToggleApi {
  read(scope: ProxyScope): Promise<boolean>;
  write(scope: ProxyScope, enabled: boolean): Promise<boolean>;
}

export const DEFAULT_WEBSOCKET_IDLE_MINUTES = 5;

export function validWebSocketIdleMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 60;
}

export interface GuiSettingsUsage {
  usedPercent: number;
  remainingPercent: number;
  resetsAt?: number | null;
  windowMinutes?: number | null;
}

/** Display fields only; credentials and private account metadata stay on the host. */
export interface GuiSettingsAccount {
  id: string;
  email: string;
  expiresAt: string;
  localProxyCompatible: boolean;
  usage: {
    primary?: GuiSettingsUsage | null;
    secondary?: GuiSettingsUsage | null;
    apiExpiresAt?: string | null;
  };
}

export interface GuiSettingsAccounts {
  accounts: GuiSettingsAccount[];
  providers: { id: string; name: string; fallbackModels?: string[] }[];
}

export interface GuiSystemPromptSettings {
  filterEnabled: boolean;
  filterRules: { name?: string; text: string; enabled: boolean }[];
  injectionEnabled: boolean;
  injectionPrompts: { name?: string; text: string; enabled: boolean }[];
}

export interface ModelContextSettings {
  defaults: Record<string, number>;
  overrides: Record<string, number>;
}

export interface ModelContextSnapshot extends ModelContextSettings {
  usingCachedDefaults: boolean;
}

export interface ModelContextSettingsApi {
  read: () => Promise<ModelContextSnapshot>;
  write: (model: string, capacity: number | null) => Promise<ModelContextSettings>;
}

export const GUI_SETTINGS_OPERATIONS = new Set([
  'proxyWebSocketsRead', 'proxyWebSocketsWrite', 'proxyImageReuseRead', 'proxyImageReuseWrite',
  'agentHubWebSocketIdleRead', 'agentHubWebSocketIdleWrite',
  'guiP2pRead', 'guiP2pMappings', 'guiP2pChange',
  'guiHomeRead', 'guiHomeChange', 'guiSettingsAccounts', 'guiAutoSwitchRead', 'guiAutoSwitchWrite',
  'guiImageSettingsRead', 'guiImageAccountWrite', 'guiImageInputAccountWrite', 'guiImageInputModelsRead',
  'guiModelContextRead', 'guiModelContextWrite', 'guiSystemPromptsRead', 'guiSystemPromptsWrite',
  'guiCodexConfigRead', 'guiCodexConfigModels', 'guiCodexConfigValidate', 'guiCodexConfigPatch', 'guiCodexConfigSave',
]);

export function createGuiSettingsClient(request: <T>(body: object) => Promise<T>) {
  return {
    imageReuse: {
      read: scope => request<boolean>({ operation: 'proxyImageReuseRead', scope }),
      write: (scope, enabled) => request<boolean>({ operation: 'proxyImageReuseWrite', scope, enabled }),
    } satisfies ProxyToggleApi,
    webSockets: {
      read: scope => request<boolean>({ operation: 'proxyWebSocketsRead', scope }),
      write: (scope, enabled) => request<boolean>({ operation: 'proxyWebSocketsWrite', scope, enabled }),
    } satisfies ProxyToggleApi,
    webSocketIdleMinutes: {
      read: () => request<number>({ operation: 'agentHubWebSocketIdleRead' }),
      write: (minutes: number) => request<number>({ operation: 'agentHubWebSocketIdleWrite', minutes }),
    } satisfies SettingsStore<number>,
    p2p: {
      read: () => request({ operation: 'guiP2pRead' }),
      mappings: () => request({ operation: 'guiP2pMappings' }),
      change: change => request({ operation: 'guiP2pChange', change }),
    } satisfies P2pClient,
    home: {
      read: () => request<HomeLocations>({ operation: 'guiHomeRead' }),
      change: change => request<HomeLocations>({ operation: 'guiHomeChange', change }),
      load: (directory, includeFiles = false) => request({ operation: 'projectDirectories', directory, includeFiles }),
      mutate: input => request({ operation: 'projectEntryAction', ...input }),
    } satisfies HomeClient,
    accounts: () => request<GuiSettingsAccounts>({ operation: 'guiSettingsAccounts' }),
    images: {
      read: () => request<ImageSettings>({ operation: 'guiImageSettingsRead' }),
      write: selection => request<ImageSelection>({ operation: 'guiImageAccountWrite', selection }),
      writeInput: selection => request<ImageSelection>({ operation: 'guiImageInputAccountWrite', selection }),
      inputModels: id => request<string[]>({ operation: 'guiImageInputModelsRead', id }),
    } satisfies ImageSettingsApi,
    autoSwitch: {
      read: () => request<GuiAutoSwitchSettings>({ operation: 'guiAutoSwitchRead' }),
      write: (settings: GuiAutoSwitchSettings) =>
        request<GuiAutoSwitchSettings>({ operation: 'guiAutoSwitchWrite', settings }),
    },
    context: {
      read: () => request<ModelContextSnapshot>({ operation: 'guiModelContextRead' }),
      write: (model: string, capacity: number | null) =>
        request<ModelContextSettings>({ operation: 'guiModelContextWrite', model, capacity }),
    },
    systemPrompts: {
      read: () => request<GuiSystemPromptSettings>({ operation: 'guiSystemPromptsRead' }),
      write: (settings: GuiSystemPromptSettings) =>
        request<GuiSystemPromptSettings>({ operation: 'guiSystemPromptsWrite', settings }),
    },
    codexConfig: {
      read: () => request({ operation: 'guiCodexConfigRead' }),
      models: () => request({ operation: 'guiCodexConfigModels' }),
      validate: content => request({ operation: 'guiCodexConfigValidate', content }),
      patch: ({ path, value, expectedRevision }) =>
        request({ operation: 'guiCodexConfigPatch', path, value, expectedRevision }),
      save: (content, expectedRevision) => request({ operation: 'guiCodexConfigSave', content, expectedRevision }),
    } satisfies CodexConfigClient,
  };
}

export type GuiSettingsClient = ReturnType<typeof createGuiSettingsClient>;
