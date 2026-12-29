import type { AntigravityAccount } from '../antigravityAccounts';

/** Public metadata for the same device login in desktop, Web and phone screenshots. */
export const sample: AntigravityAccount = {
  id: `antigravity_${'a'.repeat(32)}`, email: 'antigravity@example.test', plan: 'g1-pro-tier',
  usage: { models: [{ name: 'gemini-3.1-pro-high', remainingPercent: 60, resetsAt: '2026-12-06T08:00:00Z' }],
    windows: [
      { name: 'Gemini', window: '5h', remainingPercent: 80, resetsAt: '2026-12-02T11:00:00Z' },
      { name: 'Claude and GPT models', window: '5h', remainingPercent: 45, resetsAt: '2026-12-02T12:00:00Z' },
      { name: 'Gemini', window: 'weekly', remainingPercent: 60, resetsAt: '2026-12-06T08:00:00Z' },
      { name: 'Claude and GPT models', window: 'weekly', remainingPercent: 0, resetsAt: '2026-12-07T18:00:00Z' },
    ], credits: [{ kind: 'GOOGLE_ONE_AI', amount: 125 }] },
  models: ['gemini-3.1-pro-high', 'gemini-3.1-pro-low', 'gemini-3.1-pro-medium',
    'gemini-helium-low', 'gemini-helium-medium', 'gemini-helium-high', 'gemini-helium-xhigh',
    'claude-opus-5-5-low', 'claude-opus-5-5-medium', 'claude-opus-5-5-high', 'claude-opus-5-5-max',
    'claude-sonnet-4-5'], updatedAt: '2026-12-01T00:00:00Z',
};

const catalog = ['gemini-3.1-pro', 'gemini-helium', 'claude-opus-5-5', 'claude-sonnet-4-5'];
export function sampleProvider(account: AntigravityAccount) {
  return {
    id: account.id, kind: 'custom', name: 'Antigravity · ' + account.email, group: '',
    baseUrl: 'https://antigravity.example.test', model: catalog[0], models: catalog,
    modelReasoningEfforts: { 'gemini-3.1-pro': ['low', 'medium', 'high'],
      'gemini-helium': ['low', 'medium', 'high', 'xhigh'], 'claude-opus-5-5': ['low', 'medium', 'high', 'max'] },
    modelContextWindows: {}, modelApiFormats: {}, imageInputModels: catalog,
    modelSelectionControlledByCodex: true, apiFormat: 'geminiGenerateContent',
    hasApiKey: false, supportsDirectSwitch: false, active: false,
  };
}
