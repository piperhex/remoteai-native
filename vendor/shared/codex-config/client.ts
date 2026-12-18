export type ConfigValue = string | number | boolean | ConfigValue[] | { [key: string]: ConfigValue };
export type ConfigValues = Record<string, ConfigValue>;

export interface CodexConfigDiagnostic {
  message: string;
  line: number | null;
  column: number | null;
}

export interface CodexConfigDocument {
  content: string;
  revision: string;
  values: ConfigValues | null;
  error: CodexConfigDiagnostic | null;
}

export interface ConfigPatch {
  path: string[];
  value: ConfigValue | null;
  expectedRevision: string;
}

/** A client is bound to one computer and one Codex home for the lifetime of its editor. */
export interface CodexConfigClient {
  read: () => Promise<CodexConfigDocument>;
  models: () => Promise<string[]>;
  validate: (content: string) => Promise<CodexConfigDiagnostic | null>;
  save: (content: string, expectedRevision: string) => Promise<CodexConfigDocument>;
  patch: (request: ConfigPatch) => Promise<CodexConfigDocument>;
}
