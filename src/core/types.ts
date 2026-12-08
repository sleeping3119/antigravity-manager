export type PlatformId = 'win32' | 'darwin' | 'linux';

export type KnownAppId =
  | 'antigravity-app'
  | 'antigravity-ide'
  | 'antigravity-cli'
  | 'gemini';

export type AppId = KnownAppId | (string & {});

export type ScopeTier = 'global' | 'shared' | 'app-specific' | 'legacy' | 'builtin';

export type SkillScopeId =
  | 'global-agents'            // ~/.agents/skills
  | 'shared-antigravity'       // ~/.gemini/config/skills
  | 'shared-gemini-cli'        // ~/.gemini/skills
  | 'app-antigravity-cli'      // ~/.gemini/antigravity-cli/skills
  | 'plugin-antigravity'       // ~/.gemini/config/plugins/<plugin>/skills
  | 'extension-gemini'         // ~/.gemini/extensions/<ext>/skills
  | 'legacy-antigravity'       // ~/.gemini/antigravity/skills (often junction -> antigravity-ide/skills)
  | 'legacy-antigravity-ide'   // ~/.gemini/antigravity-ide/plugins/*/skills
  | 'builtin';

export type RuleTrigger = 'always_on' | 'model_decision' | 'glob' | 'manual' | 'unknown';

export type McpTransport = 'stdio' | 'http' | 'sse' | 'unknown';

export interface TokenMeasurement {
  tokens: number;
  bytes: number;
  chars: number;
  lines: number;
  sha256: string;
  tokenizer: 'o200k_base';
  basis: 'always-injected' | 'on-demand' | 'cached-schema' | 'metadata-only';
  payloadPreview: string;
  exactPayload: string;
  sourcePaths: string[];
}

export interface PathLinkInfo {
  exists: boolean;
  isSymlinkOrJunction: boolean;
  resolvedTarget?: string;
}

export interface ToolStatus {
  id: AppId;
  name: string;
  shortName: string;
  vendor: string;
  installed: boolean;
  version?: string;
  binaryPath?: string;
  appDataDir: string;
  appDataDirExists: boolean;
  notes: string[];
  capabilities: {
    skills: boolean;
    nativeSkillDisable: boolean;
    mcp: boolean;
    mcpSchemaCache: boolean;
    instructions: boolean;
    rules: boolean;
    pluginsOrExtensions: boolean;
  };
}

export interface SkillItem {
  id: string;
  name: string;
  folderName: string;
  description: string;
  scopeId: SkillScopeId;
  scopeTier: ScopeTier;
  scopeLabel: string;
  filePath: string;
  dirPath: string;
  content: string;
  frontmatter: Record<string, unknown>;
  body: string;
  writable: boolean;
  movable: boolean;
  /** Apps that actively load this skill (enabled and not shadowed). */
  activeInApps: AppId[];
  /** Apps that discover this directory by rule (before disable/shadowing). */
  discoveredByApps: AppId[];
  /** Apps where this skill is shadowed by a higher-precedence skill with the same name. */
  shadowedInApps: Partial<Record<AppId, { winningPath: string; winningScopeLabel: string }>>;
  /** Global disabled state (quarantined in disabled vault). */
  globallyDisabled: boolean;
  /** Per-app disabled state (e.g. Gemini settings.json skills.disabled or plugin disabled). */
  disabledInApps: AppId[];
  /** If quarantined, where it originally lived. */
  originalScopeId?: SkillScopeId;
  originalDirPath?: string;
  /** Parent plugin/extension name if owned by one. */
  ownerName?: string;
  ownerKind?: 'plugin' | 'extension';
  linkInfo?: PathLinkInfo;
  alwaysInjectedTokens: TokenMeasurement;
  onDemandTokens: TokenMeasurement;
  warnings: string[];
}

export interface InstructionItem {
  id: string;
  title: string;
  kind: 'context-file' | 'rule' | 'extension-context' | 'env-override';
  scopeTier: ScopeTier;
  scopeLabel: string;
  filePath: string;
  exists: boolean;
  writable: boolean;
  enabled: boolean;
  trigger: RuleTrigger;
  globPattern?: string;
  description?: string;
  content: string;
  frontmatter?: Record<string, unknown>;
  body?: string;
  activeInApps: AppId[];
  discoveredByApps: AppId[];
  ownerName?: string;
  alwaysInjectedTokens: TokenMeasurement;
  onDemandTokens: TokenMeasurement;
  warnings: string[];
}

export interface McpCachedTool {
  name: string;
  description: string;
  filePath: string;
  tokens: number;
  bytes: number;
}

export interface McpServerItem {
  id: string;
  name: string;
  ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide';
  scopeTier: ScopeTier;
  scopeLabel: string;
  configPath: string;
  writable: boolean;
  enabled: boolean;
  disabledReason?: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  envKeys: string[];
  headerKeys: string[];
  /** Redacted config copy for display; raw values only loaded when editing or copying. */
  rawConfig: Record<string, unknown>;
  activeInApps: AppId[];
  discoveredByApps: AppId[];
  ownerName?: string;
  cachedToolsByApp: Partial<Record<AppId, McpCachedTool[]>>;
  cachedSchemaTokensByApp: Partial<Record<AppId, TokenMeasurement>>;
  warnings: string[];
}

export interface PluginOrExtensionItem {
  id: string;
  name: string;
  ecosystem: 'antigravity-plugin' | 'gemini-extension';
  enabled: boolean;
  version?: string;
  path: string;
  configPath: string;
  skillsCount: number;
  mcpServers: string[];
  contextFiles: string[];
}

export interface AppTokenSummary {
  appId: AppId;
  appName: string;
  installed: boolean;
  alwaysInjectedTokens: number;
  alwaysInjectedBreakdown: {
    instructions: number;
    rules: number;
    skillsMetadata: number;
    extensionContexts: number;
  };
  onDemandTokens: number;
  onDemandBreakdown: {
    skillsBody: number;
    conditionalRules: number;
    mcpCachedSchemas: number;
  };
  antigravityRulesBudgetLimit?: number;
  antigravityRulesUsed?: number;
  activeSkillsCount: number;
  activeInstructionsCount: number;
  activeMcpServersCount: number;
  items: Array<{
    id: string;
    category: 'skill' | 'instruction' | 'rule' | 'mcp-cache';
    label: string;
    scopeTier: ScopeTier;
    scopeLabel: string;
    alwaysTokens: number;
    onDemandTokens: number;
    measurement: TokenMeasurement;
    onDemandMeasurement?: TokenMeasurement;
  }>;
}

export interface ScopeTokenSummary {
  globalAlwaysTokens: number;
  globalOnDemandTokens: number;
  sharedAntigravityAlwaysTokens: number;
  sharedAntigravityOnDemandTokens: number;
  sharedGeminiCliAlwaysTokens: number;
  sharedGeminiCliOnDemandTokens: number;
  appSpecificAlwaysTokens: Record<string, number>;
  appSpecificOnDemandTokens: Record<string, number>;
}

export interface EnvironmentDiagnostic {
  id: string;
  severity: 'info' | 'warning' | 'error';
  title: string;
  detail: string;
  affectedApps: AppId[];
  relatedPath?: string;
}

export interface EnvironmentSnapshot {
  scannedAt: string;
  platform: PlatformId;
  homeDir: string;
  tools: ToolStatus[];
  skills: SkillItem[];
  instructions: InstructionItem[];
  mcpServers: McpServerItem[];
  pluginsAndExtensions: PluginOrExtensionItem[];
  tokenSummaryByApp: AppTokenSummary[];
  scopeTokenSummary: ScopeTokenSummary;
  geminiContextFileNames: string[];
  geminiSystemMdEnv?: string;
  diagnostics: EnvironmentDiagnostic[];
  writableSkillScopes: Array<{
    scopeId: SkillScopeId;
    label: string;
    scopeTier: ScopeTier;
    dirPath: string;
    targetApps: AppId[];
  }>;
}

export interface TransactionFileEntry {
  targetPath: string;
  backupRelPath?: string;
  existedBefore: boolean;
  kind: 'file' | 'directory';
  sha256Before?: string;
  sha256After?: string;
}

export interface TransactionRecord {
  id: string;
  timestamp: string;
  operation: string;
  description: string;
  rolledBack?: boolean;
  rolledBackAt?: string;
  entries: TransactionFileEntry[];
}

export interface MutationResult {
  ok: boolean;
  transactionId?: string;
  message: string;
  warnings?: string[];
}
