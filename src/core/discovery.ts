import fs from 'node:fs/promises';
import path from 'node:path';
import type { EnvironmentContext } from './env';
import {
  inspectPathLink,
  normalizeComparePath,
  pathExists,
  safeReadJson,
  safeReadText,
} from './env';
import type { AdapterRegistry } from './adapters/registry';
import { parseFrontmatterDocument, parseRuleTrigger } from './frontmatter';
import {
  formatRuleModelDecisionInjection,
  formatSkillMetadataInjection,
  measurePayload,
  zeroMeasurement,
} from './tokenizer';
import { readVaultManifest } from './vault';
import { evaluateGeminiExtensionEnabled } from './gemini-enablement';
import type {
  AppId,
  AppTokenSummary,
  EnvironmentDiagnostic,
  EnvironmentSnapshot,
  InstructionItem,
  McpCachedTool,
  McpServerItem,
  McpTransport,
  PlatformId,
  PluginOrExtensionItem,
  ScopeTier,
  ScopeTokenSummary,
  SkillItem,
  SkillScopeId,
  TokenMeasurement,
} from './types';

const ANTIGRAVITY_RULE_MAX_BYTES = 24 * 1024;
const ANTIGRAVITY_RULES_TOKEN_BUDGET = 20_000;

interface AntigravityConfigJson {
  plugins?: Record<string, { enabled?: boolean; installedFrom?: { version?: string } }>;
  userSettings?: Record<string, unknown>;
}

interface GeminiSettingsJson {
  skills?: { enabled?: boolean; disabled?: string[] };
  mcp?: { allowed?: string[]; excluded?: string[] };
  mcpServers?: Record<string, Record<string, unknown>>;
  context?: { fileName?: string | string[] };
  [key: string]: unknown;
}

interface ExtensionEnablementJson {
  [extName: string]: {
    overrides?: string[];
  };
}

function redactMcpEntry(entry: Record<string, unknown>): {
  redacted: Record<string, unknown>;
  envKeys: string[];
  headerKeys: string[];
} {
  const envObj =
    entry.env && typeof entry.env === 'object' && !Array.isArray(entry.env)
      ? (entry.env as Record<string, unknown>)
      : {};
  const headersObj =
    entry.headers && typeof entry.headers === 'object' && !Array.isArray(entry.headers)
      ? (entry.headers as Record<string, unknown>)
      : {};

  const envKeys = Object.keys(envObj);
  const headerKeys = Object.keys(headersObj);

  const redacted: Record<string, unknown> = { ...entry };
  if (envKeys.length > 0) {
    redacted.env = Object.fromEntries(envKeys.map((k) => [k, '••••••••']));
  }
  if (headerKeys.length > 0) {
    redacted.headers = Object.fromEntries(headerKeys.map((k) => [k, '••••••••']));
  }
  return { redacted, envKeys, headerKeys };
}

function detectTransport(
  entry: Record<string, unknown>,
  ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide',
): { transport: McpTransport; command?: string; args?: string[]; url?: string; cwd?: string } {
  const command = typeof entry.command === 'string' ? entry.command : undefined;
  const args = Array.isArray(entry.args)
    ? entry.args.filter((a): a is string => typeof a === 'string')
    : undefined;
  const cwd = typeof entry.cwd === 'string' ? entry.cwd : undefined;

  if (command) {
    return { transport: 'stdio', command, args, cwd };
  }
  if (ecosystem === 'gemini') {
    if (typeof entry.httpUrl === 'string') {
      return { transport: 'http', url: entry.httpUrl };
    }
    if (typeof entry.url === 'string') {
      return { transport: 'sse', url: entry.url };
    }
  } else {
    const httpUrl =
      typeof entry.serverUrl === 'string'
        ? entry.serverUrl
        : typeof entry.url === 'string'
          ? entry.url
          : undefined;
    if (httpUrl) {
      return { transport: 'http', url: httpUrl };
    }
  }
  return { transport: 'unknown' };
}

function resolveGeminiContextFileNames(settings: GeminiSettingsJson): string[] {
  const raw = settings.context?.fileName;
  if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
  if (Array.isArray(raw)) {
    const clean = raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (clean.length > 0) return clean;
  }
  return ['GEMINI.md'];
}

function isGeminiExtensionEnabled(
  extName: string,
  enablement: ExtensionEnablementJson | null,
  homeDir: string,
): boolean {
  return evaluateGeminiExtensionEnabled(extName, enablement, homeDir);
}

function resolveGeminiSystemMdPath(
  rawEnv: string | undefined,
  homeDir: string,
): string | undefined {
  const trimmed = rawEnv?.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === '0' || lower === 'false' || lower === '1' || lower === 'true') {
    return undefined;
  }
  if (trimmed === '~') return path.resolve(homeDir);
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.resolve(path.join(homeDir, trimmed.slice(2)));
  }
  return path.resolve(trimmed);
}

async function scanSkillsDirectory(
  dirPath: string,
  platform: PlatformId,
  meta: {
    scopeId: SkillScopeId;
    scopeTier: ScopeTier;
    scopeLabel: string;
    writable: boolean;
    movable: boolean;
    discoveredByApps: AppId[];
    ownerName?: string;
    ownerKind?: 'plugin' | 'extension';
    parentDisabledApps?: AppId[];
  },
): Promise<{ skills: SkillItem[]; linkInfo: Awaited<ReturnType<typeof inspectPathLink>> }> {
  const linkInfo = await inspectPathLink(dirPath, platform);
  if (!linkInfo.exists) return { skills: [], linkInfo };

  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return { skills: [], linkInfo };
  }

  const skills: SkillItem[] = [];
  for (const entry of entries) {
    const childDir = path.join(dirPath, entry.name);
    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      try {
        isDir = (await fs.stat(childDir)).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (!isDir) continue;

    const skillFile = path.join(childDir, 'SKILL.md');
    const content = await safeReadText(skillFile);
    if (content === null) continue;

    const parsed = parseFrontmatterDocument(content);
    const name =
      typeof parsed.frontmatter.name === 'string' && parsed.frontmatter.name.trim()
        ? parsed.frontmatter.name.trim()
        : entry.name;
    const description =
      typeof parsed.frontmatter.description === 'string'
        ? parsed.frontmatter.description.trim()
        : '';

    const warnings: string[] = [];
    if (parsed.parseError) warnings.push(parsed.parseError);
    if (!description && meta.scopeTier !== 'builtin') {
      warnings.push('Missing frontmatter description; models may not know when to trigger this skill.');
    }
    if (linkInfo.isSymlinkOrJunction) {
      warnings.push(
        `Parent directory is a symlink/junction pointing to ${linkInfo.resolvedTarget ?? 'another path'}. Moving is disabled for safety.`,
      );
    }

    const isBuiltin = meta.scopeTier === 'builtin';
    const alwaysInjectedTokens = isBuiltin
      ? zeroMeasurement('always-injected', [skillFile])
      : measurePayload(
          formatSkillMetadataInjection(name, skillFile, description),
          'always-injected',
          [skillFile],
        );
    const onDemandTokens = measurePayload(content, 'on-demand', [skillFile]);

    const skillLink = await inspectPathLink(childDir, platform);

    skills.push({
      id: `${meta.scopeId}:${meta.ownerName ? `${meta.ownerName}:` : ''}${entry.name}`,
      name,
      folderName: entry.name,
      description,
      scopeId: meta.scopeId,
      scopeTier: meta.scopeTier,
      scopeLabel: meta.scopeLabel,
      filePath: skillFile,
      dirPath: childDir,
      content,
      frontmatter: parsed.frontmatter,
      body: parsed.body,
      writable: meta.writable && !linkInfo.isSymlinkOrJunction && !skillLink.isSymlinkOrJunction,
      movable: meta.movable && !linkInfo.isSymlinkOrJunction && !skillLink.isSymlinkOrJunction,
      activeInApps: [],
      discoveredByApps: [...meta.discoveredByApps],
      shadowedInApps: {},
      globallyDisabled: false,
      disabledInApps: meta.parentDisabledApps ? [...meta.parentDisabledApps] : [],
      ownerName: meta.ownerName,
      ownerKind: meta.ownerKind,
      linkInfo: skillLink.isSymlinkOrJunction ? skillLink : linkInfo,
      alwaysInjectedTokens,
      onDemandTokens,
      warnings,
    });
  }

  return { skills, linkInfo };
}

async function scanMcpCacheDir(
  cacheDir: string,
): Promise<Map<string, { tools: McpCachedTool[]; measurement: TokenMeasurement }>> {
  const result = new Map<string, { tools: McpCachedTool[]; measurement: TokenMeasurement }>();
  if (!(await pathExists(cacheDir))) return result;

  let serverDirs;
  try {
    serverDirs = await fs.readdir(cacheDir, { withFileTypes: true });
  } catch {
    return result;
  }

  for (const sDir of serverDirs) {
    if (!sDir.isDirectory()) continue;
    const serverPath = path.join(cacheDir, sDir.name);
    let toolFiles;
    try {
      toolFiles = await fs.readdir(serverPath, { withFileTypes: true });
    } catch {
      continue;
    }

    const tools: McpCachedTool[] = [];
    const payloads: string[] = [];
    const sourcePaths: string[] = [];

    for (const tf of toolFiles) {
      if (!tf.isFile() || !tf.name.endsWith('.json')) continue;
      const toolPath = path.join(serverPath, tf.name);
      const raw = await safeReadText(toolPath);
      if (raw === null) continue;
      let toolName = tf.name.replace(/\.json$/i, '');
      let desc = '';
      try {
        const parsed = JSON.parse(raw) as { name?: string; description?: string };
        if (typeof parsed.name === 'string') toolName = parsed.name;
        if (typeof parsed.description === 'string') desc = parsed.description;
      } catch {
        // still measure raw file
      }
      const m = measurePayload(raw, 'cached-schema', [toolPath]);
      tools.push({
        name: toolName,
        description: desc,
        filePath: toolPath,
        tokens: m.tokens,
        bytes: m.bytes,
      });
      payloads.push(raw);
      sourcePaths.push(toolPath);
    }

    tools.sort((a, b) => a.name.localeCompare(b.name));
    const combinedMeasurement = measurePayload(
      payloads.join('\n'),
      'cached-schema',
      sourcePaths,
    );
    result.set(sDir.name, { tools, measurement: combinedMeasurement });
  }

  return result;
}

export async function discoverEnvironment(
  ctx: EnvironmentContext,
  registry: AdapterRegistry,
): Promise<EnvironmentSnapshot> {
  const adapters = registry.all();
  const tools = await Promise.all(adapters.map((a) => a.detectStatus(ctx)));
  const diagnostics: EnvironmentDiagnostic[] = [];

  const allAppIds: AppId[] = adapters.map((a) => a.id);
  const appsByMcpEcosystem = (
    ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide',
  ): AppId[] => adapters.filter((a) => a.supportsMcpEcosystem(ecosystem)).map((a) => a.id);

  const antigravityApps = appsByMcpEcosystem('antigravity');
  const geminiApps = appsByMcpEcosystem('gemini');
  const legacyIdeMcpApps = appsByMcpEcosystem('legacy-antigravity-ide');

  const appsForSkillScope = (scopeId: SkillScopeId): AppId[] =>
    adapters.filter((a) => a.getSkillScopePrecedence().includes(scopeId)).map((a) => a.id);

  const instructionApps = tools.filter((t) => t.capabilities.instructions).map((t) => t.id);
  const antigravityInstructionApps = instructionApps.filter((id) => antigravityApps.includes(id));
  const geminiInstructionApps = instructionApps.filter((id) => geminiApps.includes(id));
  const antigravityRuleApps = tools
    .filter((t) => t.capabilities.rules && antigravityApps.includes(t.id))
    .map((t) => t.id);

  // 1. Read core config JSONs
  const agyConfigRes = await safeReadJson<AntigravityConfigJson>(
    ctx.paths.antigravityConfigJsonPath,
  );
  const agyConfig: AntigravityConfigJson = agyConfigRes.ok ? agyConfigRes.data : {};
  if (!agyConfigRes.ok && !agyConfigRes.missing) {
    diagnostics.push({
      id: 'parse-agy-config',
      severity: 'error',
      title: 'Invalid Antigravity config.json',
      detail: agyConfigRes.error,
      affectedApps: [...antigravityApps],
      relatedPath: ctx.paths.antigravityConfigJsonPath,
    });
  }

  const geminiSettingsRes = await safeReadJson<GeminiSettingsJson>(ctx.paths.geminiSettingsPath);
  const geminiSettings: GeminiSettingsJson = geminiSettingsRes.ok ? geminiSettingsRes.data : {};
  if (!geminiSettingsRes.ok && !geminiSettingsRes.missing) {
    diagnostics.push({
      id: 'parse-gemini-settings',
      severity: 'error',
      title: 'Invalid Gemini settings.json',
      detail: geminiSettingsRes.error,
      affectedApps: [...geminiApps],
      relatedPath: ctx.paths.geminiSettingsPath,
    });
  }

  const geminiExtEnablementRes = await safeReadJson<ExtensionEnablementJson>(
    ctx.paths.geminiExtensionEnablementPath,
  );
  const geminiExtEnablement = geminiExtEnablementRes.ok ? geminiExtEnablementRes.data : null;

  const geminiDisabledSkills = new Set(
    Array.isArray(geminiSettings.skills?.disabled)
      ? geminiSettings.skills!.disabled.filter((s): s is string => typeof s === 'string')
      : [],
  );
  const geminiExcludedMcps = new Set(
    Array.isArray(geminiSettings.mcp?.excluded)
      ? geminiSettings.mcp!.excluded
          .filter((s): s is string => typeof s === 'string')
          .map((s) => s.toLowerCase().trim())
      : [],
  );
  const geminiAllowedMcps: Set<string> | null = Array.isArray(geminiSettings.mcp?.allowed)
    ? new Set(
        geminiSettings.mcp!.allowed
          .filter((s): s is string => typeof s === 'string')
          .map((s) => s.toLowerCase().trim()),
      )
    : null;
  const geminiContextFileNames = resolveGeminiContextFileNames(geminiSettings);

  // 2. Discover Plugins & Extensions
  const pluginsAndExtensions: PluginOrExtensionItem[] = [];
  const allSkills: SkillItem[] = [];
  const allInstructions: InstructionItem[] = [];
  const allMcpServers: McpServerItem[] = [];

  // 2a. Antigravity plugins
  if (await pathExists(ctx.paths.antigravityPluginsDir)) {
    const pDirs = await fs
      .readdir(ctx.paths.antigravityPluginsDir, { withFileTypes: true })
      .catch(() => []);
    for (const d of pDirs) {
      if (!d.isDirectory()) continue;
      const pluginPath = path.join(ctx.paths.antigravityPluginsDir, d.name);
      const cfgEntry = agyConfig.plugins?.[d.name];
      const enabled = cfgEntry?.enabled !== false;

      let version = cfgEntry?.installedFrom?.version;
      const pluginManifestPath = path.join(pluginPath, 'plugin.json');
      const pManifest = await safeReadJson<{ version?: string }>(pluginManifestPath);
      if (pManifest.ok && pManifest.data.version) {
        version = pManifest.data.version;
      }

      const pluginSkillsDir = path.join(pluginPath, 'skills');
      const pluginSkillApps = appsForSkillScope('plugin-antigravity');
      const { skills: pSkills } = await scanSkillsDirectory(pluginSkillsDir, ctx.platform, {
        scopeId: 'plugin-antigravity',
        scopeTier: 'shared',
        scopeLabel: `Antigravity Plugin (${d.name})`,
        writable: true,
        movable: false,
        discoveredByApps: pluginSkillApps,
        ownerName: d.name,
        ownerKind: 'plugin',
        parentDisabledApps: enabled ? [] : pluginSkillApps,
      });
      allSkills.push(...pSkills);

      // Plugin rules
      const pluginRulesDir = path.join(pluginPath, 'rules');
      const pluginContextFiles: string[] = [];
      if (await pathExists(pluginRulesDir)) {
        const ruleFiles = await fs
          .readdir(pluginRulesDir, { withFileTypes: true })
          .catch(() => []);
        for (const rf of ruleFiles) {
          if (!rf.isFile() || !rf.name.endsWith('.md')) continue;
          const rfPath = path.join(pluginRulesDir, rf.name);
          const content = (await safeReadText(rfPath)) ?? '';
          const parsed = parseFrontmatterDocument(content);
          const { trigger, globPattern, description } = parseRuleTrigger(parsed.frontmatter);
          const isAlways = trigger === 'always_on';
          const isModelDecision = trigger === 'model_decision';
          const alwaysTokens = isAlways
            ? measurePayload(content, 'always-injected', [rfPath])
            : isModelDecision
              ? measurePayload(
                  formatRuleModelDecisionInjection(rf.name, rfPath, description ?? ''),
                  'always-injected',
                  [rfPath],
                )
              : zeroMeasurement('always-injected', [rfPath]);
          const onDemandTokens = isAlways
            ? zeroMeasurement('on-demand', [rfPath])
            : measurePayload(content, 'on-demand', [rfPath]);
          pluginContextFiles.push(rfPath);
          allInstructions.push({
            id: `plugin-rule:${d.name}:${rf.name}`,
            title: `${d.name}/${rf.name}`,
            kind: 'rule',
            scopeTier: 'shared',
            scopeLabel: `Antigravity Plugin (${d.name})`,
            filePath: rfPath,
            exists: true,
            writable: true,
            enabled,
            trigger,
            globPattern,
            description,
            content,
            frontmatter: parsed.frontmatter,
            body: parsed.body,
            activeInApps: enabled ? [...antigravityRuleApps] : [],
            discoveredByApps: [...antigravityRuleApps],
            ownerName: d.name,
            alwaysInjectedTokens: alwaysTokens,
            onDemandTokens,
            warnings: parsed.parseError ? [parsed.parseError] : [],
          });
        }
      }

      // Plugin MCP servers
      const pluginMcpNames: string[] = [];
      for (const mcpFile of ['mcp_config.json', 'mcp.json']) {
        const mcpPath = path.join(pluginPath, mcpFile);
        const mcpRes = await safeReadJson<{ mcpServers?: Record<string, Record<string, unknown>> }>(
          mcpPath,
        );
        if (mcpRes.ok && mcpRes.data.mcpServers) {
          for (const [sName, sDef] of Object.entries(mcpRes.data.mcpServers)) {
            if (!sDef || typeof sDef !== 'object') continue;
            pluginMcpNames.push(sName);
            const entryDisabled = sDef.disabled === true;
            const serverEnabled = enabled && !entryDisabled;
            const { redacted, envKeys, headerKeys } = redactMcpEntry(sDef);
            const transportInfo = detectTransport(sDef, 'antigravity');
            allMcpServers.push({
              id: `plugin-mcp:${d.name}:${sName}`,
              name: `${d.name}_${sName}`,
              ecosystem: 'antigravity',
              scopeTier: 'shared',
              scopeLabel: `Antigravity Plugin (${d.name})`,
              configPath: mcpPath,
              writable: false,
              enabled: serverEnabled,
              disabledReason: !enabled
                ? `Parent plugin "${d.name}" is disabled.`
                : entryDisabled
                  ? 'Disabled via "disabled": true in plugin MCP config.'
                  : undefined,
              ...transportInfo,
              envKeys,
              headerKeys,
              rawConfig: redacted,
              activeInApps: serverEnabled ? [...antigravityApps] : [],
              discoveredByApps: [...antigravityApps],
              ownerName: d.name,
              cachedToolsByApp: {},
              cachedSchemaTokensByApp: {},
              warnings: [],
            });
          }
        }
      }

      pluginsAndExtensions.push({
        id: `agy-plugin:${d.name}`,
        name: d.name,
        ecosystem: 'antigravity-plugin',
        enabled,
        version,
        path: pluginPath,
        configPath: ctx.paths.antigravityConfigJsonPath,
        skillsCount: pSkills.length,
        mcpServers: pluginMcpNames,
        contextFiles: pluginContextFiles,
      });
    }
  }

  // 2b. Gemini CLI extensions
  if (await pathExists(ctx.paths.geminiExtensionsDir)) {
    const extDirs = await fs
      .readdir(ctx.paths.geminiExtensionsDir, { withFileTypes: true })
      .catch(() => []);
    for (const d of extDirs) {
      if (!d.isDirectory()) continue;
      const extPath = path.join(ctx.paths.geminiExtensionsDir, d.name);
      const manifestPath = path.join(extPath, 'gemini-extension.json');
      const manifestRes = await safeReadJson<{
        name?: string;
        version?: string;
        contextFileName?: string;
        mcpServers?: Record<string, Record<string, unknown>>;
      }>(manifestPath);
      if (!manifestRes.ok) continue;

      const extName = manifestRes.data.name || d.name;
      const enabled = isGeminiExtensionEnabled(extName, geminiExtEnablement, ctx.homeDir);

      // Extension skills
      const extSkillApps = appsForSkillScope('extension-gemini');
      const { skills: extSkills } = await scanSkillsDirectory(
        path.join(extPath, 'skills'),
        ctx.platform,
        {
          scopeId: 'extension-gemini',
          scopeTier: 'app-specific',
          scopeLabel: `Gemini Extension (${extName})`,
          writable: true,
          movable: false,
          discoveredByApps: extSkillApps,
          ownerName: extName,
          ownerKind: 'extension',
          parentDisabledApps: enabled ? [] : extSkillApps,
        },
      );
      allSkills.push(...extSkills);

      // Extension context file
      const ctxFileName = manifestRes.data.contextFileName || 'GEMINI.md';
      const ctxFilePath = path.join(extPath, ctxFileName);
      const extContextFiles: string[] = [];
      if (await pathExists(ctxFilePath)) {
        const content = (await safeReadText(ctxFilePath)) ?? '';
        extContextFiles.push(ctxFilePath);
        allInstructions.push({
          id: `gemini-ext-ctx:${extName}:${ctxFileName}`,
          title: `${extName} / ${ctxFileName}`,
          kind: 'extension-context',
          scopeTier: 'app-specific',
          scopeLabel: `Gemini Extension (${extName})`,
          filePath: ctxFilePath,
          exists: true,
          writable: true,
          enabled,
          trigger: 'always_on',
          content,
          activeInApps: enabled ? [...geminiInstructionApps] : [],
          discoveredByApps: [...geminiInstructionApps],
          ownerName: extName,
          alwaysInjectedTokens: measurePayload(content, 'always-injected', [ctxFilePath]),
          onDemandTokens: zeroMeasurement('on-demand', [ctxFilePath]),
          warnings: [],
        });
      }

      // Extension MCP servers
      const extMcpNames: string[] = [];
      if (manifestRes.data.mcpServers && typeof manifestRes.data.mcpServers === 'object') {
        for (const [sName, sDef] of Object.entries(manifestRes.data.mcpServers)) {
          if (!sDef || typeof sDef !== 'object') continue;
          extMcpNames.push(sName);
          const lowerName = sName.toLowerCase().trim();
          const excluded = geminiExcludedMcps.has(lowerName) || geminiExcludedMcps.has('*');
          const notAllowed = geminiAllowedMcps !== null && !geminiAllowedMcps.has(lowerName);
          const serverEnabled = enabled && !excluded && !notAllowed;
          const { redacted, envKeys, headerKeys } = redactMcpEntry(sDef);
          const transportInfo = detectTransport(sDef, 'gemini');
          allMcpServers.push({
            id: `gemini-ext-mcp:${extName}:${sName}`,
            name: sName,
            ecosystem: 'gemini',
            scopeTier: 'app-specific',
            scopeLabel: `Gemini Extension (${extName})`,
            configPath: manifestPath,
            writable: false,
            enabled: serverEnabled,
            disabledReason: !enabled
              ? `Parent extension "${extName}" is disabled.`
              : excluded
                ? 'Excluded via ~/.gemini/settings.json mcp.excluded'
                : notAllowed
                  ? 'Not included in ~/.gemini/settings.json mcp.allowed allowlist'
                  : undefined,
            ...transportInfo,
            envKeys,
            headerKeys,
            rawConfig: redacted,
            activeInApps: serverEnabled ? [...geminiApps] : [],
            discoveredByApps: [...geminiApps],
            ownerName: extName,
            cachedToolsByApp: {},
            cachedSchemaTokensByApp: {},
            warnings: [],
          });
        }
      }

      pluginsAndExtensions.push({
        id: `gemini-ext:${extName}`,
        name: extName,
        ecosystem: 'gemini-extension',
        enabled,
        version: manifestRes.data.version,
        path: extPath,
        configPath: ctx.paths.geminiExtensionEnablementPath,
        skillsCount: extSkills.length,
        mcpServers: extMcpNames,
        contextFiles: extContextFiles,
      });
    }
  }

  // 3. Standard Skill Scopes
  const standardScopes: Array<{
    dirPath: string;
    scopeId: SkillScopeId;
    scopeTier: ScopeTier;
    scopeLabel: string;
    writable: boolean;
    movable: boolean;
    discoveredByApps: AppId[];
  }> = [
    {
      dirPath: ctx.paths.agentsSkillsDir,
      scopeId: 'global-agents',
      scopeTier: 'global',
      scopeLabel: 'Global (~/.agents/skills)',
      writable: true,
      movable: true,
      discoveredByApps: appsForSkillScope('global-agents'),
    },
    {
      dirPath: ctx.paths.antigravitySkillsDir,
      scopeId: 'shared-antigravity',
      scopeTier: 'shared',
      scopeLabel: 'Antigravity Shared (~/.gemini/config/skills)',
      writable: true,
      movable: true,
      discoveredByApps: appsForSkillScope('shared-antigravity'),
    },
    {
      dirPath: ctx.paths.geminiSkillsDir,
      scopeId: 'shared-gemini-cli',
      scopeTier: 'shared',
      scopeLabel: 'Gemini + Antigravity CLI TUI (~/.gemini/skills)',
      writable: true,
      movable: true,
      discoveredByApps: appsForSkillScope('shared-gemini-cli'),
    },
    {
      dirPath: ctx.paths.antigravityCliSkillsDir,
      scopeId: 'app-antigravity-cli',
      scopeTier: 'app-specific',
      scopeLabel: 'Antigravity CLI TUI Only (~/.gemini/antigravity-cli/skills)',
      writable: true,
      movable: true,
      discoveredByApps: appsForSkillScope('app-antigravity-cli'),
    },
    {
      dirPath: ctx.paths.antigravityAppLegacySkillsDir,
      scopeId: 'legacy-antigravity',
      scopeTier: 'legacy',
      scopeLabel: 'Legacy Antigravity IDE (~/.gemini/antigravity/skills)',
      writable: false,
      movable: false,
      discoveredByApps: appsForSkillScope('legacy-antigravity'),
    },
  ];

  for (const sc of standardScopes) {
    const { skills, linkInfo } = await scanSkillsDirectory(sc.dirPath, ctx.platform, sc);
    if (sc.scopeId === 'legacy-antigravity' && linkInfo.isSymlinkOrJunction) {
      diagnostics.push({
        id: 'legacy-skills-junction',
        severity: 'info',
        title: 'Legacy ~/.gemini/antigravity/skills is a symlink/junction',
        detail: `Points to ${linkInfo.resolvedTarget ?? 'another folder'}. Skills here are legacy IDE fallbacks and are NOT loaded by Antigravity CLI or Gemini CLI.`,
        affectedApps: appsForSkillScope('legacy-antigravity'),
        relatedPath: sc.dirPath,
      });
    }
    if (sc.scopeId === 'app-antigravity-cli' && skills.length > 0) {
      diagnostics.push({
        id: 'cli-skills-remote-control-caveat',
        severity: 'info',
        title: 'Antigravity CLI-only skills are interactive TUI only',
        detail: `${skills.length} skill(s) in ~/.gemini/antigravity-cli/skills/ load in interactive CLI TUI sessions, but NOT under \`agy remote-control serve\` or Antigravity App/IDE. Move to ~/.gemini/config/skills/ or ~/.agents/skills/ to share them.`,
        affectedApps: appsForSkillScope('app-antigravity-cli'),
        relatedPath: sc.dirPath,
      });
    }
    allSkills.push(...skills);
  }

  // 3b. Built-in skills (read-only awareness; 0 always-injected tokens)
  const seenBuiltinDirs = new Set<string>();
  for (const adapter of adapters) {
    const bDir = adapter.getBuiltinSkillsDir(ctx);
    if (!bDir) continue;
    const key = normalizeComparePath(bDir, ctx.platform);
    if (seenBuiltinDirs.has(key)) continue;
    seenBuiltinDirs.add(key);
    const matchingApps = adapters
      .filter((a) => {
        const d = a.getBuiltinSkillsDir(ctx);
        return d && normalizeComparePath(d, ctx.platform) === key;
      })
      .map((a) => a.id);
    const { skills: bSkills } = await scanSkillsDirectory(bDir, ctx.platform, {
      scopeId: 'builtin',
      scopeTier: 'builtin',
      scopeLabel: `Built-in (${path.basename(path.dirname(path.dirname(bDir)))})`,
      writable: false,
      movable: false,
      discoveredByApps: matchingApps,
    });
    allSkills.push(...bSkills);
  }

  // 3c. Disabled Skills Vault (quarantined skills)
  const vault = await readVaultManifest(ctx);
  for (const vEntry of vault.skills) {
    const skillFile = path.join(vEntry.vaultDirPath, 'SKILL.md');
    const content = await safeReadText(skillFile);
    if (content === null) continue;
    const parsed = parseFrontmatterDocument(content);
    const description =
      typeof parsed.frontmatter.description === 'string'
        ? parsed.frontmatter.description.trim()
        : '';

    allSkills.push({
      id: `vault:${vEntry.vaultId}`,
      name: vEntry.name,
      folderName: vEntry.folderName,
      description,
      scopeId: vEntry.originalScopeId,
      scopeTier:
        vEntry.originalScopeId === 'global-agents'
          ? 'global'
          : vEntry.originalScopeId === 'app-antigravity-cli'
            ? 'app-specific'
            : 'shared',
      scopeLabel: `Disabled Vault (from ${vEntry.originalScopeId})`,
      filePath: skillFile,
      dirPath: vEntry.vaultDirPath,
      content,
      frontmatter: parsed.frontmatter,
      body: parsed.body,
      writable: true,
      movable: false,
      activeInApps: [],
      discoveredByApps: [],
      shadowedInApps: {},
      globallyDisabled: true,
      disabledInApps: [...allAppIds],
      originalScopeId: vEntry.originalScopeId,
      originalDirPath: vEntry.originalDirPath,
      alwaysInjectedTokens: zeroMeasurement('always-injected', [skillFile]),
      onDemandTokens: measurePayload(content, 'on-demand', [skillFile]),
      warnings: [],
    });
  }

  // 3d. Apply Gemini native `skills.disabled` and resolve per-app skill precedence / shadowing
  const nativeGeminiDisableApps = tools
    .filter((t) => t.capabilities.nativeSkillDisable && geminiApps.includes(t.id))
    .map((t) => t.id);
  for (const skill of allSkills) {
    if (skill.globallyDisabled) continue;
    if (!geminiDisabledSkills.has(skill.name)) continue;
    for (const gemApp of nativeGeminiDisableApps) {
      if (skill.discoveredByApps.includes(gemApp) && !skill.disabledInApps.includes(gemApp)) {
        skill.disabledInApps.push(gemApp);
      }
    }
  }

  for (const adapter of adapters) {
    const precedence = adapter.getSkillScopePrecedence();
    const rankOf = (scopeId: SkillScopeId): number => {
      const idx = precedence.indexOf(scopeId);
      return idx === -1 ? 999 : idx;
    };

    const candidates = allSkills.filter(
      (s) =>
        !s.globallyDisabled &&
        s.scopeTier !== 'builtin' &&
        s.discoveredByApps.includes(adapter.id) &&
        !s.disabledInApps.includes(adapter.id),
    );

    const byName = new Map<string, SkillItem[]>();
    for (const c of candidates) {
      const list = byName.get(c.name) ?? [];
      list.push(c);
      byName.set(c.name, list);
    }

    for (const [skillName, group] of byName.entries()) {
      group.sort((a, b) => rankOf(a.scopeId) - rankOf(b.scopeId));
      const winner = group[0]!;
      if (!winner.activeInApps.includes(adapter.id)) {
        winner.activeInApps.push(adapter.id);
      }
      for (let i = 1; i < group.length; i++) {
        const loser = group[i]!;
        loser.shadowedInApps[adapter.id] = {
          winningPath: winner.filePath,
          winningScopeLabel: winner.scopeLabel,
        };
        diagnostics.push({
          id: `shadow:${adapter.id}:${skillName}:${loser.scopeId}`,
          severity: 'warning',
          title: `Skill "${skillName}" shadowed in ${adapter.shortName}`,
          detail: `${winner.scopeLabel} takes precedence over ${loser.scopeLabel} for ${adapter.shortName}.`,
          affectedApps: [adapter.id],
          relatedPath: loser.filePath,
        });
      }
    }
  }

  // 4. Discover Global & Shared Instruction Files and Antigravity Rules
  const geminiLoadsGeminiMd = geminiContextFileNames.some(
    (f) => f.toLowerCase() === 'gemini.md',
  );
  const geminiLoadsAgentsMd = geminiContextFileNames.some(
    (f) => f.toLowerCase() === 'agents.md',
  );

  const globalGeminiMdApps = geminiLoadsGeminiMd
    ? [...instructionApps]
    : instructionApps.filter((id) => !geminiApps.includes(id));
  const globalAgentsMdApps = geminiLoadsAgentsMd
    ? Array.from(new Set([...antigravityInstructionApps, ...geminiInstructionApps]))
    : [...antigravityInstructionApps];

  const canonicalInstructions: Array<{
    id: string;
    title: string;
    filePath: string;
    scopeTier: ScopeTier;
    scopeLabel: string;
    discoveredByApps: AppId[];
  }> = [
    {
      id: 'ctx:global-gemini-md',
      title: 'GEMINI.md (Global)',
      filePath: ctx.paths.geminiGlobalMdPath,
      scopeTier: geminiLoadsGeminiMd ? 'global' : 'shared',
      scopeLabel: geminiLoadsGeminiMd
        ? 'Global (~/.gemini/GEMINI.md)'
        : 'Antigravity Shared (~/.gemini/GEMINI.md — excluded from Gemini context.fileName)',
      discoveredByApps: globalGeminiMdApps,
    },
    {
      id: 'ctx:gemini-agents-md',
      title: 'AGENTS.md (~/.gemini/)',
      filePath: ctx.paths.geminiAgentsMdPath,
      scopeTier: geminiLoadsAgentsMd ? 'global' : 'shared',
      scopeLabel: geminiLoadsAgentsMd
        ? 'Global (~/.gemini/AGENTS.md — enabled in Gemini settings)'
        : 'Antigravity Shared (~/.gemini/AGENTS.md)',
      discoveredByApps: globalAgentsMdApps,
    },
    {
      id: 'ctx:agy-config-agents-md',
      title: 'AGENTS.md (~/.gemini/config/)',
      filePath: ctx.paths.antigravityConfigAgentsMdPath,
      scopeTier: 'shared',
      scopeLabel: 'Antigravity Shared (~/.gemini/config/AGENTS.md)',
      discoveredByApps: [...antigravityInstructionApps],
    },
    {
      id: 'ctx:agy-config-gemini-md',
      title: 'GEMINI.md (~/.gemini/config/)',
      filePath: ctx.paths.antigravityConfigGeminiMdPath,
      scopeTier: 'shared',
      scopeLabel: 'Antigravity Shared (~/.gemini/config/GEMINI.md)',
      discoveredByApps: [...antigravityInstructionApps],
    },
  ];

  // Include any additional custom context.fileName entries configured in Gemini settings.json
  for (const customFile of geminiContextFileNames) {
    const lower = customFile.toLowerCase();
    if (lower === 'gemini.md' || lower === 'agents.md') continue;
    const baseName = path.basename(customFile);
    if (!baseName || baseName !== customFile) continue;
    canonicalInstructions.push({
      id: `ctx:gemini-custom:${baseName}`,
      title: `${baseName} (Gemini Custom Context)`,
      filePath: path.join(ctx.paths.geminiDir, baseName),
      scopeTier: 'app-specific',
      scopeLabel: `Gemini Custom Context (~/.gemini/${baseName})`,
      discoveredByApps: [...geminiInstructionApps],
    });
  }

  for (const ci of canonicalInstructions) {
    const exists = await pathExists(ci.filePath);
    const content = exists ? ((await safeReadText(ci.filePath)) ?? '') : '';
    const warnings: string[] = [];
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > ANTIGRAVITY_RULE_MAX_BYTES) {
      warnings.push(
        `Exceeds Antigravity's 24 KB per-file cap (${(bytes / 1024).toFixed(1)} KB); content may be truncated.`,
      );
    }
    if (
      ci.id === 'ctx:gemini-agents-md' &&
      exists &&
      !geminiLoadsAgentsMd &&
      content.trim().length > 0 &&
      geminiInstructionApps.length > 0
    ) {
      warnings.push(
        'Gemini CLI ignores ~/.gemini/AGENTS.md by default unless "AGENTS.md" is added to settings.json context.fileName.',
      );
      diagnostics.push({
        id: 'agents-md-not-loaded-by-gemini',
        severity: 'info',
        title: '~/.gemini/AGENTS.md is not loaded by Gemini CLI',
        detail:
          'Gemini CLI defaults to GEMINI.md only. Enable AGENTS.md in Instructions settings to share it with Gemini CLI.',
        affectedApps: [...geminiInstructionApps],
        relatedPath: ci.filePath,
      });
    }

    allInstructions.push({
      id: ci.id,
      title: ci.title,
      kind: 'context-file',
      scopeTier: ci.scopeTier,
      scopeLabel: ci.scopeLabel,
      filePath: ci.filePath,
      exists,
      writable: true,
      enabled: exists,
      trigger: 'always_on',
      content,
      activeInApps: exists && content.length > 0 ? [...ci.discoveredByApps] : [],
      discoveredByApps: [...ci.discoveredByApps],
      alwaysInjectedTokens: exists
        ? measurePayload(content, 'always-injected', [ci.filePath])
        : zeroMeasurement('always-injected', [ci.filePath]),
      onDemandTokens: zeroMeasurement('on-demand', [ci.filePath]),
      warnings,
    });
  }

  // 4b. Antigravity Rules (~/.gemini/config/rules/*.md)
  if (await pathExists(ctx.paths.antigravityRulesDir)) {
    const ruleEntries = await fs
      .readdir(ctx.paths.antigravityRulesDir, { withFileTypes: true })
      .catch(() => []);
    for (const re of ruleEntries) {
      if (!re.isFile() || !re.name.endsWith('.md')) continue;
      const rfPath = path.join(ctx.paths.antigravityRulesDir, re.name);
      const content = (await safeReadText(rfPath)) ?? '';
      const parsed = parseFrontmatterDocument(content);
      const { trigger, globPattern, description } = parseRuleTrigger(parsed.frontmatter);
      const bytes = Buffer.byteLength(content, 'utf8');
      const warnings: string[] = [];
      if (parsed.parseError) warnings.push(parsed.parseError);
      if (bytes > ANTIGRAVITY_RULE_MAX_BYTES) {
        warnings.push(
          `Exceeds Antigravity's 24 KB per-file cap (${(bytes / 1024).toFixed(1)} KB).`,
        );
      }

      const isAlways = trigger === 'always_on';
      const isModelDecision = trigger === 'model_decision';
      const alwaysTokens = isAlways
        ? measurePayload(content, 'always-injected', [rfPath])
        : isModelDecision
          ? measurePayload(
              formatRuleModelDecisionInjection(re.name, rfPath, description ?? ''),
              'always-injected',
              [rfPath],
            )
          : zeroMeasurement('always-injected', [rfPath]);
      const onDemandTokens = isAlways
        ? zeroMeasurement('on-demand', [rfPath])
        : measurePayload(content, 'on-demand', [rfPath]);

      allInstructions.push({
        id: `agy-rule:${re.name}`,
        title: re.name,
        kind: 'rule',
        scopeTier: 'shared',
        scopeLabel: 'Antigravity Rules (~/.gemini/config/rules/)',
        filePath: rfPath,
        exists: true,
        writable: true,
        enabled: true,
        trigger,
        globPattern,
        description,
        content,
        frontmatter: parsed.frontmatter,
        body: parsed.body,
        activeInApps: [...antigravityRuleApps],
        discoveredByApps: [...antigravityRuleApps],
        alwaysInjectedTokens: alwaysTokens,
        onDemandTokens,
        warnings,
      });
    }
  }

  // 4c. GEMINI_SYSTEM_MD env var check (matches Gemini CLI resolvePathFromEnv: ignores 0/false/1/true switches & expands ~/)
  const geminiSystemMdEnv = ctx.env.GEMINI_SYSTEM_MD?.trim() || undefined;
  const resolvedEnvPath = resolveGeminiSystemMdPath(geminiSystemMdEnv, ctx.homeDir);
  if (resolvedEnvPath) {
    const exists = await pathExists(resolvedEnvPath);
    const content = exists ? ((await safeReadText(resolvedEnvPath)) ?? '') : '';
    allInstructions.push({
      id: 'env:gemini-system-md',
      title: 'GEMINI_SYSTEM_MD (Env Override)',
      kind: 'env-override',
      scopeTier: 'app-specific',
      scopeLabel: 'Gemini CLI Env Override (GEMINI_SYSTEM_MD)',
      filePath: resolvedEnvPath,
      exists,
      writable: false,
      enabled: exists,
      trigger: 'always_on',
      content,
      activeInApps: exists ? [...geminiInstructionApps] : [],
      discoveredByApps: [...geminiInstructionApps],
      alwaysInjectedTokens: exists
        ? measurePayload(content, 'always-injected', [resolvedEnvPath])
        : zeroMeasurement('always-injected', [resolvedEnvPath]),
      onDemandTokens: zeroMeasurement('on-demand', [resolvedEnvPath]),
      warnings: exists
        ? ['Replaces Gemini CLI built-in system prompt completely across all sessions.']
        : [`GEMINI_SYSTEM_MD points to missing file: ${resolvedEnvPath}`],
    });
  }

  // 5. Discover MCP Servers
  // 5a. Antigravity shared mcp_config.json
  const agyMcpRes = await safeReadJson<{
    mcpServers?: Record<string, Record<string, unknown>>;
    disabledMcpServers?: Record<string, Record<string, unknown>>;
  }>(ctx.paths.antigravityMcpConfigPath);
  if (!agyMcpRes.ok && !agyMcpRes.missing) {
    diagnostics.push({
      id: 'parse-agy-mcp',
      severity: 'error',
      title: 'Invalid Antigravity mcp_config.json',
      detail: agyMcpRes.error,
      affectedApps: [...antigravityApps],
      relatedPath: ctx.paths.antigravityMcpConfigPath,
    });
  }
  if (agyMcpRes.ok) {
    const seenAgyNames = new Set<string>();
    const enabledMap = agyMcpRes.data.mcpServers ?? {};
    for (const [name, def] of Object.entries(enabledMap)) {
      if (!def || typeof def !== 'object') continue;
      seenAgyNames.add(name);
      const isDisabledFlag = def.disabled === true;
      const { redacted, envKeys, headerKeys } = redactMcpEntry(def);
      const transportInfo = detectTransport(def, 'antigravity');
      allMcpServers.push({
        id: `agy-mcp:${name}`,
        name,
        ecosystem: 'antigravity',
        scopeTier: 'shared',
        scopeLabel: 'Antigravity Shared (~/.gemini/config/mcp_config.json)',
        configPath: ctx.paths.antigravityMcpConfigPath,
        writable: true,
        enabled: !isDisabledFlag,
        disabledReason: isDisabledFlag
          ? 'Disabled via "disabled": true inside ~/.gemini/config/mcp_config.json'
          : undefined,
        ...transportInfo,
        envKeys,
        headerKeys,
        rawConfig: redacted,
        activeInApps: isDisabledFlag ? [] : [...antigravityApps],
        discoveredByApps: [...antigravityApps],
        cachedToolsByApp: {},
        cachedSchemaTokensByApp: {},
        warnings: [],
      });
    }

    const disabledMap = agyMcpRes.data.disabledMcpServers ?? {};
    for (const [name, def] of Object.entries(disabledMap)) {
      if (!def || typeof def !== 'object' || seenAgyNames.has(name)) continue;
      const { redacted, envKeys, headerKeys } = redactMcpEntry(def);
      const transportInfo = detectTransport(def, 'antigravity');
      allMcpServers.push({
        id: `agy-mcp-disabled:${name}`,
        name,
        ecosystem: 'antigravity',
        scopeTier: 'shared',
        scopeLabel: 'Antigravity Shared (~/.gemini/config/mcp_config.json)',
        configPath: ctx.paths.antigravityMcpConfigPath,
        writable: true,
        enabled: false,
        disabledReason: 'In disabledMcpServers inside ~/.gemini/config/mcp_config.json',
        ...transportInfo,
        envKeys,
        headerKeys,
        rawConfig: redacted,
        activeInApps: [],
        discoveredByApps: [...antigravityApps],
        cachedToolsByApp: {},
        cachedSchemaTokensByApp: {},
        warnings: [],
      });
    }
  }

  // 5b. Gemini settings.json mcpServers
  if (geminiSettings.mcpServers && typeof geminiSettings.mcpServers === 'object') {
    for (const [name, def] of Object.entries(geminiSettings.mcpServers)) {
      if (!def || typeof def !== 'object') continue;
      const lowerName = name.toLowerCase().trim();
      const excluded = geminiExcludedMcps.has(lowerName) || geminiExcludedMcps.has('*');
      const notAllowed = geminiAllowedMcps !== null && !geminiAllowedMcps.has(lowerName);
      const serverEnabled = !excluded && !notAllowed;
      const { redacted, envKeys, headerKeys } = redactMcpEntry(def);
      const transportInfo = detectTransport(def, 'gemini');
      allMcpServers.push({
        id: `gemini-mcp:${name}`,
        name,
        ecosystem: 'gemini',
        scopeTier: 'app-specific',
        scopeLabel: 'Gemini (~/.gemini/settings.json)',
        configPath: ctx.paths.geminiSettingsPath,
        writable: true,
        enabled: serverEnabled,
        disabledReason: excluded
          ? 'Excluded via ~/.gemini/settings.json mcp.excluded'
          : notAllowed
            ? 'Not included in ~/.gemini/settings.json mcp.allowed allowlist'
            : undefined,
        ...transportInfo,
        envKeys,
        headerKeys,
        rawConfig: redacted,
        activeInApps: serverEnabled ? [...geminiApps] : [],
        discoveredByApps: [...geminiApps],
        cachedToolsByApp: {},
        cachedSchemaTokensByApp: {},
        warnings: [],
      });
    }
  }

  // 5c. Legacy stale antigravity-ide/mcp_config.json detection
  const legacyIdeMcpRes = await safeReadJson<{
    mcpServers?: Record<string, Record<string, unknown>>;
  }>(ctx.paths.antigravityIdeLegacyMcpPath);
  if (legacyIdeMcpRes.ok && legacyIdeMcpRes.data.mcpServers) {
    const legacyCount = Object.keys(legacyIdeMcpRes.data.mcpServers).length;
    if (legacyCount > 0) {
      diagnostics.push({
        id: 'stale-legacy-ide-mcp',
        severity: 'warning',
        title: 'Stale legacy Antigravity IDE MCP config detected',
        detail: `${ctx.paths.antigravityIdeLegacyMcpPath} defines ${legacyCount} server(s), but Antigravity IDE v2.9+ ignores this file and reads ~/.gemini/config/mcp_config.json instead.`,
        affectedApps: adapters.some((a) => a.id === 'antigravity-ide')
          ? ['antigravity-ide']
          : [...antigravityApps],
        relatedPath: ctx.paths.antigravityIdeLegacyMcpPath,
      });
      for (const [name, def] of Object.entries(legacyIdeMcpRes.data.mcpServers)) {
        if (!def || typeof def !== 'object') continue;
        const { redacted, envKeys, headerKeys } = redactMcpEntry(def);
        const transportInfo = detectTransport(def, 'legacy-antigravity-ide');
        allMcpServers.push({
          id: `legacy-ide-mcp:${name}`,
          name,
          ecosystem: 'legacy-antigravity-ide',
          scopeTier: 'legacy',
          scopeLabel: 'Stale Legacy IDE (~/.gemini/antigravity-ide/mcp_config.json)',
          configPath: ctx.paths.antigravityIdeLegacyMcpPath,
          writable: false,
          enabled: false,
          disabledReason: 'Legacy pre-migration file ignored by Antigravity IDE v2.9+.',
          ...transportInfo,
          envKeys,
          headerKeys,
          rawConfig: redacted,
          activeInApps: [],
          discoveredByApps: [...legacyIdeMcpApps],
          cachedToolsByApp: {},
          cachedSchemaTokensByApp: {},
          warnings: ['Not loaded by Antigravity IDE v2.9+.'],
        });
      }
    }
  }

  // 5d. Attach cached MCP tool schemas per app via registered adapters' getMcpCacheDir(ctx)
  const mcpCacheByDirKey = new Map<
    string,
    Map<string, { tools: McpCachedTool[]; measurement: TokenMeasurement }>
  >();
  const adapterMcpCaches = new Map<
    AppId,
    Map<string, { tools: McpCachedTool[]; measurement: TokenMeasurement }>
  >();

  for (const adapter of adapters) {
    const cacheDir = adapter.getMcpCacheDir(ctx);
    if (!cacheDir) continue;
    const dirKey = normalizeComparePath(cacheDir, ctx.platform);
    let cacheMap = mcpCacheByDirKey.get(dirKey);
    if (!cacheMap) {
      cacheMap = await scanMcpCacheDir(cacheDir);
      mcpCacheByDirKey.set(dirKey, cacheMap);
    }
    adapterMcpCaches.set(adapter.id, cacheMap);
  }

  for (const server of allMcpServers) {
    for (const adapter of adapters) {
      if (!adapter.supportsMcpEcosystem(server.ecosystem)) continue;
      const cacheMap = adapterMcpCaches.get(adapter.id);
      const hit = cacheMap?.get(server.name);
      if (hit) {
        server.cachedToolsByApp[adapter.id] = hit.tools;
        server.cachedSchemaTokensByApp[adapter.id] = hit.measurement;
      }
    }
  }

  // 6. Compute Accurate, Deduplicated Per-App and Scope Token Summaries
  const tokenSummaryByApp: AppTokenSummary[] = [];

  for (const tool of tools) {
    const appId = tool.id;
    let instructionsTokens = 0;
    let rulesTokens = 0;
    let skillsMetaTokens = 0;
    let extContextTokens = 0;
    let skillsBodyTokens = 0;
    let conditionalRulesTokens = 0;
    let mcpCachedTokens = 0;
    let activeSkillsCount = 0;
    let activeInstructionsCount = 0;
    let activeMcpServersCount = 0;
    let antigravityRulesUsed = 0;

    const items: AppTokenSummary['items'] = [];

    for (const skill of allSkills) {
      if (!skill.activeInApps.includes(appId)) continue;
      activeSkillsCount++;
      skillsMetaTokens += skill.alwaysInjectedTokens.tokens;
      skillsBodyTokens += skill.onDemandTokens.tokens;
      items.push({
        id: skill.id,
        category: 'skill',
        label: skill.name,
        scopeTier: skill.scopeTier,
        scopeLabel: skill.scopeLabel,
        alwaysTokens: skill.alwaysInjectedTokens.tokens,
        onDemandTokens: skill.onDemandTokens.tokens,
        measurement: skill.alwaysInjectedTokens,
        onDemandMeasurement: skill.onDemandTokens,
      });
    }

    for (const inst of allInstructions) {
      if (!inst.activeInApps.includes(appId)) continue;
      activeInstructionsCount++;
      const aTok = inst.alwaysInjectedTokens.tokens;
      const oTok = inst.onDemandTokens.tokens;

      if (inst.kind === 'rule') {
        rulesTokens += aTok;
        conditionalRulesTokens += oTok;
        if (antigravityRuleApps.includes(appId)) {
          antigravityRulesUsed += aTok;
        }
      } else if (inst.kind === 'extension-context') {
        extContextTokens += aTok;
      } else {
        instructionsTokens += aTok;
        if (antigravityRuleApps.includes(appId)) {
          antigravityRulesUsed += aTok;
        }
      }

      items.push({
        id: inst.id,
        category: inst.kind === 'rule' ? 'rule' : 'instruction',
        label: inst.title,
        scopeTier: inst.scopeTier,
        scopeLabel: inst.scopeLabel,
        alwaysTokens: aTok,
        onDemandTokens: oTok,
        measurement: aTok > 0 ? inst.alwaysInjectedTokens : inst.onDemandTokens,
        onDemandMeasurement: oTok > 0 ? inst.onDemandTokens : undefined,
      });
    }

    for (const server of allMcpServers) {
      if (!server.activeInApps.includes(appId)) continue;
      activeMcpServersCount++;
      const cacheMeasure = server.cachedSchemaTokensByApp[appId];
      if (cacheMeasure && cacheMeasure.tokens > 0) {
        mcpCachedTokens += cacheMeasure.tokens;
        items.push({
          id: `${server.id}:${appId}`,
          category: 'mcp-cache',
          label: `MCP ${server.name} (${server.cachedToolsByApp[appId]?.length ?? 0} cached tools)`,
          scopeTier: server.scopeTier,
          scopeLabel: server.scopeLabel,
          alwaysTokens: 0,
          onDemandTokens: cacheMeasure.tokens,
          measurement: cacheMeasure,
        });
      }
    }

    items.sort((a, b) => b.alwaysTokens - a.alwaysTokens || b.onDemandTokens - a.onDemandTokens);

    const isAgy = antigravityRuleApps.includes(appId);
    if (isAgy && antigravityRulesUsed > ANTIGRAVITY_RULES_TOKEN_BUDGET) {
      diagnostics.push({
        id: `agy-rules-budget:${appId}`,
        severity: 'warning',
        title: `Antigravity rules budget exceeded (${antigravityRulesUsed.toLocaleString()} / 20,000 tokens)`,
        detail: `${tool.shortName} exceeds the documented 20,000-token aggregate rules budget.`,
        affectedApps: [appId],
      });
    }

    tokenSummaryByApp.push({
      appId,
      appName: tool.shortName,
      installed: tool.installed,
      alwaysInjectedTokens:
        instructionsTokens + rulesTokens + skillsMetaTokens + extContextTokens,
      alwaysInjectedBreakdown: {
        instructions: instructionsTokens,
        rules: rulesTokens,
        skillsMetadata: skillsMetaTokens,
        extensionContexts: extContextTokens,
      },
      onDemandTokens: skillsBodyTokens + conditionalRulesTokens + mcpCachedTokens,
      onDemandBreakdown: {
        skillsBody: skillsBodyTokens,
        conditionalRules: conditionalRulesTokens,
        mcpCachedSchemas: mcpCachedTokens,
      },
      antigravityRulesBudgetLimit: isAgy ? ANTIGRAVITY_RULES_TOKEN_BUDGET : undefined,
      antigravityRulesUsed: isAgy ? antigravityRulesUsed : undefined,
      activeSkillsCount,
      activeInstructionsCount,
      activeMcpServersCount,
      items,
    });
  }

  // 7. Scope-level token summary (Global vs Shared vs App-Specific)
  const appSpecificAlwaysTokens: Record<string, number> = {};
  const appSpecificOnDemandTokens: Record<string, number> = {};
  for (const adapter of adapters) {
    appSpecificAlwaysTokens[adapter.id] = 0;
    appSpecificOnDemandTokens[adapter.id] = 0;
  }

  const scopeTokenSummary: ScopeTokenSummary = {
    globalAlwaysTokens: 0,
    globalOnDemandTokens: 0,
    sharedAntigravityAlwaysTokens: 0,
    sharedAntigravityOnDemandTokens: 0,
    sharedGeminiCliAlwaysTokens: 0,
    sharedGeminiCliOnDemandTokens: 0,
    appSpecificAlwaysTokens,
    appSpecificOnDemandTokens,
  };

  for (const s of allSkills) {
    if (s.globallyDisabled || s.activeInApps.length === 0) continue;
    if (s.scopeTier === 'global') {
      scopeTokenSummary.globalAlwaysTokens += s.alwaysInjectedTokens.tokens;
      scopeTokenSummary.globalOnDemandTokens += s.onDemandTokens.tokens;
    } else if (s.scopeId === 'shared-gemini-cli') {
      scopeTokenSummary.sharedGeminiCliAlwaysTokens += s.alwaysInjectedTokens.tokens;
      scopeTokenSummary.sharedGeminiCliOnDemandTokens += s.onDemandTokens.tokens;
    } else if (s.scopeTier === 'shared') {
      scopeTokenSummary.sharedAntigravityAlwaysTokens += s.alwaysInjectedTokens.tokens;
      scopeTokenSummary.sharedAntigravityOnDemandTokens += s.onDemandTokens.tokens;
    } else if (s.scopeTier === 'app-specific') {
      for (const app of s.activeInApps) {
        scopeTokenSummary.appSpecificAlwaysTokens[app] =
          (scopeTokenSummary.appSpecificAlwaysTokens[app] ?? 0) + s.alwaysInjectedTokens.tokens;
        scopeTokenSummary.appSpecificOnDemandTokens[app] =
          (scopeTokenSummary.appSpecificOnDemandTokens[app] ?? 0) + s.onDemandTokens.tokens;
      }
    }
  }

  for (const inst of allInstructions) {
    if (!inst.enabled || inst.activeInApps.length === 0) continue;
    if (inst.scopeTier === 'global') {
      scopeTokenSummary.globalAlwaysTokens += inst.alwaysInjectedTokens.tokens;
      scopeTokenSummary.globalOnDemandTokens += inst.onDemandTokens.tokens;
    } else if (inst.scopeTier === 'shared') {
      scopeTokenSummary.sharedAntigravityAlwaysTokens += inst.alwaysInjectedTokens.tokens;
      scopeTokenSummary.sharedAntigravityOnDemandTokens += inst.onDemandTokens.tokens;
    } else if (inst.scopeTier === 'app-specific') {
      for (const app of inst.activeInApps) {
        scopeTokenSummary.appSpecificAlwaysTokens[app] =
          (scopeTokenSummary.appSpecificAlwaysTokens[app] ?? 0) + inst.alwaysInjectedTokens.tokens;
        scopeTokenSummary.appSpecificOnDemandTokens[app] =
          (scopeTokenSummary.appSpecificOnDemandTokens[app] ?? 0) + inst.onDemandTokens.tokens;
      }
    }
  }

  // Sort collections deterministically
  allSkills.sort((a, b) => a.name.localeCompare(b.name) || a.scopeLabel.localeCompare(b.scopeLabel));
  allMcpServers.sort((a, b) => a.name.localeCompare(b.name) || a.ecosystem.localeCompare(b.ecosystem));

  return {
    scannedAt: new Date().toISOString(),
    platform: ctx.platform,
    homeDir: ctx.homeDir,
    tools,
    skills: allSkills,
    instructions: allInstructions,
    mcpServers: allMcpServers,
    pluginsAndExtensions,
    tokenSummaryByApp,
    scopeTokenSummary,
    geminiContextFileNames,
    geminiSystemMdEnv,
    diagnostics,
    writableSkillScopes: [
      {
        scopeId: 'global-agents',
        label: 'Global (~/.agents/skills)',
        scopeTier: 'global',
        dirPath: ctx.paths.agentsSkillsDir,
        targetApps: appsForSkillScope('global-agents'),
      },
      {
        scopeId: 'shared-antigravity',
        label: 'Antigravity Shared (~/.gemini/config/skills)',
        scopeTier: 'shared',
        dirPath: ctx.paths.antigravitySkillsDir,
        targetApps: appsForSkillScope('shared-antigravity'),
      },
      {
        scopeId: 'shared-gemini-cli',
        label: 'Gemini + Antigravity CLI (~/.gemini/skills)',
        scopeTier: 'shared',
        dirPath: ctx.paths.geminiSkillsDir,
        targetApps: appsForSkillScope('shared-gemini-cli'),
      },
      {
        scopeId: 'app-antigravity-cli',
        label: 'Antigravity CLI TUI Only (~/.gemini/antigravity-cli/skills)',
        scopeTier: 'app-specific',
        dirPath: ctx.paths.antigravityCliSkillsDir,
        targetApps: appsForSkillScope('app-antigravity-cli'),
      },
    ],
  };
}
