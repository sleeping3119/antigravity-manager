import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { EnvironmentContext } from './env';
import {
  inspectPathLink,
  isPathInside,
  normalizeComparePath,
  pathExists,
  safeReadJson,
} from './env';
import { serializeFrontmatterDocument, validateSkillMarkdown } from './frontmatter';
import { computeUpdatedExtensionOverrides } from './gemini-enablement';
import { moveDirectorySafe, TransactionManager, writeFileAtomic } from './transactions';
import {
  getVaultMetaPath,
  readLegacyVaultManifest,
  readVaultManifest,
  removeVaultEntryMeta,
  writeVaultEntryMeta,
  writeVaultManifest,
} from './vault';
import type { MutationResult, RuleTrigger, SkillScopeId } from './types';

const SAFE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const REDACTED_SENTINEL = '••••••••';

export interface McpServerUpsertInput {
  name: string;
  transport: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export function resolveWritableSkillScopeDir(
  ctx: EnvironmentContext,
  scopeId: SkillScopeId,
): string {
  switch (scopeId) {
    case 'global-agents':
      return ctx.paths.agentsSkillsDir;
    case 'shared-antigravity':
      return ctx.paths.antigravitySkillsDir;
    case 'shared-gemini-cli':
      return ctx.paths.geminiSkillsDir;
    case 'app-antigravity-cli':
      return ctx.paths.antigravityCliSkillsDir;
    default:
      throw new Error(`Scope "${scopeId}" is not a writable user skill scope.`);
  }
}

function getAllEditableSkillRoots(ctx: EnvironmentContext): string[] {
  return [
    ctx.paths.agentsSkillsDir,
    ctx.paths.antigravitySkillsDir,
    ctx.paths.geminiSkillsDir,
    ctx.paths.antigravityCliSkillsDir,
    ctx.paths.antigravityPluginsDir,
    ctx.paths.geminiExtensionsDir,
    ctx.paths.managerDisabledSkillsDir,
  ];
}

async function assertDirectChildOfAllowedRoots(
  ctx: EnvironmentContext,
  candidatePath: string,
  allowedRoots: string[],
  label: string,
): Promise<string> {
  const resolved = path.resolve(candidatePath);
  const parentNorm = normalizeComparePath(path.dirname(resolved), ctx.platform);
  const matchedRoot = allowedRoots.find(
    (root) => normalizeComparePath(root, ctx.platform) === parentNorm,
  );
  if (!matchedRoot) {
    throw new Error(
      `Refusing to modify ${label}: must be a direct skill directory inside a managed root (${resolved})`,
    );
  }
  const parentLink = await inspectPathLink(matchedRoot, ctx.platform);
  if (parentLink.isSymlinkOrJunction) {
    throw new Error(
      `Refusing to modify ${label} inside symlinked or junctioned root: ${matchedRoot}`,
    );
  }
  return resolved;
}

async function readJsonObjectOrEmpty(
  filePath: string,
): Promise<Record<string, unknown>> {
  const res = await safeReadJson<Record<string, unknown>>(filePath);
  if (res.ok) {
    if (!res.data || typeof res.data !== 'object' || Array.isArray(res.data)) {
      throw new Error(`Expected a JSON object in ${filePath}`);
    }
    return res.data;
  }
  if (res.missing) return {};
  throw new Error(res.error);
}

async function writeJsonSafe(filePath: string, data: Record<string, unknown>): Promise<void> {
  const serialized = JSON.stringify(data, null, 2) + '\n';
  // Verify round-trip parse before writing
  JSON.parse(serialized);
  await writeFileAtomic(filePath, serialized);
}

function validateHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: "${raw}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`MCP server URL must use http:// or https:// (got "${parsed.protocol}")`);
  }
  return trimmed;
}

function mergeRedactedRecord(
  incoming: Record<string, string> | undefined,
  existing: unknown,
): Record<string, string> | undefined {
  if (!incoming || Object.keys(incoming).length === 0) return undefined;
  const prev =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(incoming)) {
    const key = k.trim();
    if (!key) continue;
    if (v === REDACTED_SENTINEL && typeof prev[key] === 'string') {
      out[key] = prev[key] as string;
    } else {
      out[key] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export class EnvironmentOperations {
  constructor(
    private readonly ctx: EnvironmentContext,
    private readonly tx: TransactionManager,
  ) {}

  async moveSkill(
    skillDirPath: string,
    targetScopeId: SkillScopeId,
    options?: { overwrite?: boolean },
  ): Promise<MutationResult> {
    const writableRoots = [
      this.ctx.paths.agentsSkillsDir,
      this.ctx.paths.antigravitySkillsDir,
      this.ctx.paths.geminiSkillsDir,
      this.ctx.paths.antigravityCliSkillsDir,
    ];
    const srcDir = await assertDirectChildOfAllowedRoots(
      this.ctx,
      skillDirPath,
      writableRoots,
      'skill directory',
    );
    if (!(await pathExists(path.join(srcDir, 'SKILL.md')))) {
      throw new Error(`No SKILL.md found in ${srcDir}`);
    }

    const folderName = path.basename(srcDir);
    const targetParent = resolveWritableSkillScopeDir(this.ctx, targetScopeId);
    const targetParentLink = await inspectPathLink(targetParent, this.ctx.platform);
    if (targetParentLink.isSymlinkOrJunction) {
      throw new Error(
        `Refusing to move skill into symlinked or junctioned directory: ${targetParent}`,
      );
    }
    const destDir = path.resolve(path.join(targetParent, folderName));

    if (
      normalizeComparePath(srcDir, this.ctx.platform) ===
      normalizeComparePath(destDir, this.ctx.platform)
    ) {
      return { ok: true, message: `Skill "${folderName}" is already in ${targetScopeId}.` };
    }

    const destExists = await pathExists(destDir);
    if (destExists && !options?.overwrite) {
      throw new Error(
        `A skill folder named "${folderName}" already exists in ${targetParent}. Enable overwrite to replace it.`,
      );
    }

    const { transaction } = await this.tx.run(
      'skill.move',
      `Move skill "${folderName}" to ${targetScopeId}`,
      [
        { path: srcDir, kind: 'directory' },
        { path: destDir, kind: 'directory' },
      ],
      async () => {
        if (destExists) {
          await fs.rm(destDir, { recursive: true, force: true });
        }
        await moveDirectorySafe(srcDir, destDir);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Moved skill "${folderName}" to ${targetScopeId}.`,
    };
  }

  async disableSkillGlobally(
    skillDirPath: string,
    originalScopeId: SkillScopeId,
  ): Promise<MutationResult> {
    const writableRoots = [
      this.ctx.paths.agentsSkillsDir,
      this.ctx.paths.antigravitySkillsDir,
      this.ctx.paths.geminiSkillsDir,
      this.ctx.paths.antigravityCliSkillsDir,
    ];
    const srcDir = await assertDirectChildOfAllowedRoots(
      this.ctx,
      skillDirPath,
      writableRoots,
      'skill directory',
    );
    const skillMd = path.join(srcDir, 'SKILL.md');
    if (!(await pathExists(skillMd))) {
      throw new Error(`No SKILL.md found in ${srcDir}`);
    }

    const raw = await fs.readFile(skillMd, 'utf8');
    const validation = validateSkillMarkdown(raw);
    const folderName = path.basename(srcDir);
    const name =
      typeof validation.parsed.frontmatter.name === 'string' &&
      validation.parsed.frontmatter.name.trim()
        ? validation.parsed.frontmatter.name.trim()
        : folderName;

    const vaultId = `${folderName}-${crypto.randomBytes(4).toString('hex')}`;
    const vaultDir = path.join(this.ctx.paths.managerDisabledSkillsDir, vaultId);
    const metaPath = getVaultMetaPath(this.ctx, vaultId);

    const { transaction } = await this.tx.run(
      'skill.disable-global',
      `Disable skill "${name}" (quarantined from ${originalScopeId})`,
      [
        { path: srcDir, kind: 'directory' },
        { path: vaultDir, kind: 'directory' },
        { path: metaPath, kind: 'file' },
      ],
      async () => {
        await moveDirectorySafe(srcDir, vaultDir);
        await writeVaultEntryMeta(this.ctx, {
          vaultId,
          name,
          folderName,
          originalScopeId,
          originalDirPath: srcDir,
          vaultDirPath: vaultDir,
          disabledAt: new Date().toISOString(),
        });
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Disabled skill "${name}" across all tools (safely moved to disabled vault).`,
    };
  }

  async enableSkillFromVault(vaultId: string): Promise<MutationResult> {
    const manifest = await readVaultManifest(this.ctx);
    const idx = manifest.skills.findIndex((s) => s.vaultId === vaultId);
    if (idx === -1) {
      throw new Error(`Vaulted skill "${vaultId}" not found.`);
    }
    const entry = manifest.skills[idx]!;
    if (!(await pathExists(entry.vaultDirPath))) {
      throw new Error(`Vaulted skill directory missing at ${entry.vaultDirPath}`);
    }
    if (await pathExists(entry.originalDirPath)) {
      throw new Error(
        `Cannot restore "${entry.name}": destination already exists at ${entry.originalDirPath}`,
      );
    }

    const metaPath = getVaultMetaPath(this.ctx, vaultId);
    const hasMetaSidecar = await pathExists(metaPath);
    const legacyManifest = await readLegacyVaultManifest(this.ctx);
    const inLegacyManifest = legacyManifest.skills.some((s) => s.vaultId === vaultId);

    const targets: Array<{ path: string; kind: 'file' | 'directory' }> = [
      { path: entry.vaultDirPath, kind: 'directory' },
      { path: entry.originalDirPath, kind: 'directory' },
    ];
    if (hasMetaSidecar) {
      targets.push({ path: metaPath, kind: 'file' });
    }
    if (inLegacyManifest) {
      targets.push({ path: this.ctx.paths.managerVaultManifestPath, kind: 'file' });
    }

    const { transaction } = await this.tx.run(
      'skill.enable-global',
      `Re-enable skill "${entry.name}" to ${entry.originalScopeId}`,
      targets,
      async () => {
        await moveDirectorySafe(entry.vaultDirPath, entry.originalDirPath);
        if (hasMetaSidecar) {
          await removeVaultEntryMeta(this.ctx, vaultId);
        }
        if (inLegacyManifest) {
          const latestLegacy = await readLegacyVaultManifest(this.ctx);
          latestLegacy.skills = latestLegacy.skills.filter((s) => s.vaultId !== vaultId);
          await writeVaultManifest(this.ctx, latestLegacy);
        }
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Re-enabled skill "${entry.name}" at ${entry.originalDirPath}.`,
    };
  }

  async setGeminiSkillDisabled(skillName: string, disabled: boolean): Promise<MutationResult> {
    const cleanName = skillName.trim();
    if (!cleanName) throw new Error('Skill name is required.');

    const settingsPath = this.ctx.paths.geminiSettingsPath;
    const { transaction } = await this.tx.run(
      disabled ? 'gemini.skill.disable' : 'gemini.skill.enable',
      `${disabled ? 'Disable' : 'Enable'} skill "${cleanName}" in Gemini settings.json`,
      [{ path: settingsPath, kind: 'file' }],
      async () => {
        const settings = await readJsonObjectOrEmpty(settingsPath);
        const skillsObj =
          settings.skills && typeof settings.skills === 'object' && !Array.isArray(settings.skills)
            ? { ...(settings.skills as Record<string, unknown>) }
            : {};
        const prev = Array.isArray(skillsObj.disabled)
          ? skillsObj.disabled.filter((s): s is string => typeof s === 'string')
          : [];
        const set = new Set(prev);
        if (disabled) set.add(cleanName);
        else set.delete(cleanName);

        if (set.size > 0) {
          skillsObj.disabled = Array.from(set).sort();
        } else {
          delete skillsObj.disabled;
        }
        if (Object.keys(skillsObj).length > 0) {
          settings.skills = skillsObj;
        } else {
          delete settings.skills;
        }
        await writeJsonSafe(settingsPath, settings);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `${disabled ? 'Disabled' : 'Enabled'} skill "${cleanName}" for Gemini.`,
    };
  }

  async saveSkillContent(skillFilePath: string, rawMarkdown: string): Promise<MutationResult> {
    const resolved = path.resolve(skillFilePath);
    const allowed = getAllEditableSkillRoots(this.ctx).some((root) =>
      isPathInside(root, resolved, this.ctx.platform),
    );
    if (!allowed) {
      throw new Error(
        `Refusing to modify SKILL.md outside managed configuration directories: ${resolved}`,
      );
    }
    if (path.basename(resolved) !== 'SKILL.md') {
      throw new Error('Only SKILL.md files can be edited via saveSkillContent.');
    }
    const validation = validateSkillMarkdown(rawMarkdown);
    if (!validation.valid) {
      throw new Error(`Invalid SKILL.md: ${validation.errors.join(' ')}`);
    }

    const { transaction } = await this.tx.run(
      'skill.save',
      `Update ${path.basename(path.dirname(resolved))}/SKILL.md`,
      [{ path: resolved, kind: 'file' }],
      async () => {
        await writeFileAtomic(resolved, rawMarkdown);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Saved ${resolved}`,
      warnings: validation.warnings,
    };
  }

  async createSkill(input: {
    targetScopeId: SkillScopeId;
    folderName: string;
    name: string;
    description: string;
    body: string;
  }): Promise<MutationResult> {
    const folder = input.folderName.trim();
    if (!SAFE_NAME_RE.test(folder)) {
      throw new Error(
        'Folder name must start with an alphanumeric character and contain only letters, numbers, ".", "_", or "-".',
      );
    }
    const name = input.name.trim() || folder;
    const description = input.description.trim();
    if (!description) {
      throw new Error('Skill description is required.');
    }

    const parentDir = resolveWritableSkillScopeDir(this.ctx, input.targetScopeId);
    const parentLink = await inspectPathLink(parentDir, this.ctx.platform);
    if (parentLink.isSymlinkOrJunction) {
      throw new Error(
        `Refusing to create skill inside symlinked or junctioned directory: ${parentDir}`,
      );
    }
    const skillDir = path.join(parentDir, folder);
    const skillFile = path.join(skillDir, 'SKILL.md');
    if (await pathExists(skillDir)) {
      throw new Error(`Skill folder already exists at ${skillDir}`);
    }

    const content = serializeFrontmatterDocument(
      { name, description },
      input.body.trim() || `# ${name}\n\nDescribe step-by-step instructions for this skill here.\n`,
    );

    const { transaction } = await this.tx.run(
      'skill.create',
      `Create skill "${name}" in ${input.targetScopeId}`,
      [{ path: skillDir, kind: 'directory' }],
      async () => {
        await writeFileAtomic(skillFile, content);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Created skill "${name}" in ${input.targetScopeId}.`,
    };
  }

  async deleteSkill(skillDirPath: string, vaultId?: string): Promise<MutationResult> {
    const deletableRoots = [
      this.ctx.paths.agentsSkillsDir,
      this.ctx.paths.antigravitySkillsDir,
      this.ctx.paths.geminiSkillsDir,
      this.ctx.paths.antigravityCliSkillsDir,
      this.ctx.paths.managerDisabledSkillsDir,
    ];
    const resolved = await assertDirectChildOfAllowedRoots(
      this.ctx,
      skillDirPath,
      deletableRoots,
      'skill directory',
    );
    const folderName = path.basename(resolved);
    const isInVault =
      normalizeComparePath(path.dirname(resolved), this.ctx.platform) ===
      normalizeComparePath(this.ctx.paths.managerDisabledSkillsDir, this.ctx.platform);
    const effectiveVaultId = vaultId ?? (isInVault ? folderName : undefined);

    const targets: Array<{ path: string; kind: 'file' | 'directory' }> = [
      { path: resolved, kind: 'directory' },
    ];
    let hasMetaSidecar = false;
    let inLegacyManifest = false;
    if (effectiveVaultId) {
      const metaPath = getVaultMetaPath(this.ctx, effectiveVaultId);
      hasMetaSidecar = await pathExists(metaPath);
      if (hasMetaSidecar) {
        targets.push({ path: metaPath, kind: 'file' });
      }
      const legacy = await readLegacyVaultManifest(this.ctx);
      inLegacyManifest = legacy.skills.some((s) => s.vaultId === effectiveVaultId);
      if (inLegacyManifest) {
        targets.push({ path: this.ctx.paths.managerVaultManifestPath, kind: 'file' });
      }
    }

    const { transaction } = await this.tx.run(
      'skill.delete',
      `Delete skill "${folderName}"`,
      targets,
      async () => {
        await fs.rm(resolved, { recursive: true, force: true });
        if (effectiveVaultId && hasMetaSidecar) {
          await removeVaultEntryMeta(this.ctx, effectiveVaultId);
        }
        if (effectiveVaultId && inLegacyManifest) {
          const latestLegacy = await readLegacyVaultManifest(this.ctx);
          latestLegacy.skills = latestLegacy.skills.filter((s) => s.vaultId !== effectiveVaultId);
          await writeVaultManifest(this.ctx, latestLegacy);
        }
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Deleted skill "${folderName}" (backup saved for rollback).`,
    };
  }

  async saveInstructionFile(filePath: string, content: string): Promise<MutationResult> {
    const resolved = path.resolve(filePath);
    const resolvedNorm = normalizeComparePath(resolved, this.ctx.platform);
    const exactAllowed = [
      this.ctx.paths.geminiGlobalMdPath,
      this.ctx.paths.geminiAgentsMdPath,
      this.ctx.paths.antigravityConfigAgentsMdPath,
      this.ctx.paths.antigravityConfigGeminiMdPath,
    ].map((p) => normalizeComparePath(p, this.ctx.platform));

    // Also allow custom Gemini context.fileName files directly inside ~/.gemini/
    const geminiSettingsRes = await safeReadJson<{ context?: { fileName?: string | string[] } }>(
      this.ctx.paths.geminiSettingsPath,
    );
    if (geminiSettingsRes.ok) {
      const rawCtx = geminiSettingsRes.data.context?.fileName;
      const names =
        typeof rawCtx === 'string'
          ? [rawCtx]
          : Array.isArray(rawCtx)
            ? rawCtx.filter((x): x is string => typeof x === 'string')
            : [];
      for (const n of names) {
        const clean = path.basename(n.trim());
        if (clean && clean === n.trim()) {
          exactAllowed.push(
            normalizeComparePath(path.join(this.ctx.paths.geminiDir, clean), this.ctx.platform),
          );
        }
      }
    }

    const isExact = exactAllowed.includes(resolvedNorm);
    const isInsideRulesOrExt =
      resolved.endsWith('.md') &&
      (assertIsInside(this.ctx, resolved, this.ctx.paths.antigravityRulesDir) ||
        assertIsInside(this.ctx, resolved, this.ctx.paths.antigravityPluginsDir) ||
        assertIsInside(this.ctx, resolved, this.ctx.paths.geminiExtensionsDir));

    if (!isExact && !isInsideRulesOrExt) {
      throw new Error(`Refusing to edit unmanaged instruction file: ${resolved}`);
    }

    const warnings: string[] = [];
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > 24 * 1024) {
      warnings.push(
        `File is ${(bytes / 1024).toFixed(1)} KB, exceeding Antigravity's 24 KB per-file cap.`,
      );
    }

    const { transaction } = await this.tx.run(
      'instruction.save',
      `Save instruction file ${path.basename(resolved)}`,
      [{ path: resolved, kind: 'file' }],
      async () => {
        await writeFileAtomic(resolved, content);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Saved ${resolved}`,
      warnings,
    };
  }

  async createAntigravityRule(input: {
    fileName: string;
    trigger: RuleTrigger;
    description?: string;
    globPattern?: string;
    body: string;
  }): Promise<MutationResult> {
    const rawName = input.fileName.trim().replace(/\.md$/i, '');
    if (!SAFE_NAME_RE.test(rawName)) {
      throw new Error('Rule filename must use letters, numbers, ".", "_", or "-".');
    }
    const targetPath = path.join(this.ctx.paths.antigravityRulesDir, `${rawName}.md`);
    if (await pathExists(targetPath)) {
      throw new Error(`Rule "${rawName}.md" already exists.`);
    }

    const fm: Record<string, unknown> = { trigger: input.trigger };
    if (input.description?.trim()) fm.description = input.description.trim();
    if (input.trigger === 'glob' && input.globPattern?.trim()) {
      fm.globs = input.globPattern.trim();
    }
    const content = serializeFrontmatterDocument(
      fm,
      input.body.trim() || `# ${rawName}\n\nRule instructions...\n`,
    );

    const { transaction } = await this.tx.run(
      'rule.create',
      `Create Antigravity rule ${rawName}.md (${input.trigger})`,
      [{ path: targetPath, kind: 'file' }],
      async () => {
        await writeFileAtomic(targetPath, content);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Created rule ${rawName}.md.`,
    };
  }

  async deleteAntigravityRule(filePath: string): Promise<MutationResult> {
    const resolved = path.resolve(filePath);
    if (
      !isPathInside(this.ctx.paths.antigravityRulesDir, resolved, this.ctx.platform) ||
      !resolved.endsWith('.md')
    ) {
      throw new Error(`Refusing to modify Antigravity rule outside rules directory: ${resolved}`);
    }
    const { transaction } = await this.tx.run(
      'rule.delete',
      `Delete Antigravity rule ${path.basename(resolved)}`,
      [{ path: resolved, kind: 'file' }],
      async () => {
        await fs.rm(resolved, { force: true });
      },
    );
    return {
      ok: true,
      transactionId: transaction.id,
      message: `Deleted rule ${path.basename(resolved)}.`,
    };
  }

  async setGeminiLoadAgentsMd(enabled: boolean): Promise<MutationResult> {
    const settingsPath = this.ctx.paths.geminiSettingsPath;
    const { transaction } = await this.tx.run(
      'gemini.context.toggle-agents-md',
      `${enabled ? 'Enable' : 'Disable'} AGENTS.md in Gemini settings.json context.fileName`,
      [{ path: settingsPath, kind: 'file' }],
      async () => {
        const settings = await readJsonObjectOrEmpty(settingsPath);
        const contextObj =
          settings.context &&
          typeof settings.context === 'object' &&
          !Array.isArray(settings.context)
            ? { ...(settings.context as Record<string, unknown>) }
            : {};

        const currentRaw = contextObj.fileName;
        let list: string[];
        if (typeof currentRaw === 'string' && currentRaw.trim()) {
          list = [currentRaw.trim()];
        } else if (Array.isArray(currentRaw)) {
          list = currentRaw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        } else {
          list = ['GEMINI.md'];
        }

        if (!list.some((x) => x.toLowerCase() === 'gemini.md')) {
          list.push('GEMINI.md');
        }

        if (enabled) {
          if (!list.some((x) => x.toLowerCase() === 'agents.md')) {
            list.unshift('AGENTS.md');
          }
          contextObj.fileName = list;
          settings.context = contextObj;
        } else {
          list = list.filter((x) => x.toLowerCase() !== 'agents.md');
          if (list.length === 1 && list[0] === 'GEMINI.md') {
            delete contextObj.fileName;
          } else {
            contextObj.fileName = list;
          }
          if (Object.keys(contextObj).length > 0) {
            settings.context = contextObj;
          } else {
            delete settings.context;
          }
        }
        await writeJsonSafe(settingsPath, settings);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: enabled
        ? 'Gemini CLI will now also load ~/.gemini/AGENTS.md.'
        : 'Restored Gemini CLI default context file loading (GEMINI.md).',
    };
  }

  async setMcpServerEnabled(
    ecosystem: 'antigravity' | 'gemini',
    serverName: string,
    enabled: boolean,
  ): Promise<MutationResult> {
    if (ecosystem === 'antigravity') {
      const mcpPath = this.ctx.paths.antigravityMcpConfigPath;
      const { transaction } = await this.tx.run(
        enabled ? 'antigravity.mcp.enable' : 'antigravity.mcp.disable',
        `${enabled ? 'Enable' : 'Disable'} Antigravity MCP server "${serverName}"`,
        [{ path: mcpPath, kind: 'file' }],
        async () => {
          const doc = await readJsonObjectOrEmpty(mcpPath);
          const active =
            doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
              ? { ...(doc.mcpServers as Record<string, Record<string, unknown>>) }
              : {};
          const disabled =
            doc.disabledMcpServers &&
            typeof doc.disabledMcpServers === 'object' &&
            !Array.isArray(doc.disabledMcpServers)
              ? { ...(doc.disabledMcpServers as Record<string, Record<string, unknown>>) }
              : {};

          if (enabled) {
            if (active[serverName]) {
              const next = { ...active[serverName] };
              delete next.disabled;
              active[serverName] = next;
              delete disabled[serverName];
            } else if (disabled[serverName]) {
              const next = { ...disabled[serverName] };
              delete next.disabled;
              active[serverName] = next;
              delete disabled[serverName];
            } else {
              throw new Error(`MCP server "${serverName}" not found in mcp_config.json.`);
            }
          } else {
            if (active[serverName]) {
              // Matches native `agy mcp disable`: sets `"disabled": true` inside mcpServers
              active[serverName] = { ...active[serverName], disabled: true };
            } else if (disabled[serverName]) {
              // Already disabled in legacy disabledMcpServers bucket
              return;
            } else {
              throw new Error(`MCP server "${serverName}" not found in mcpServers.`);
            }
          }

          doc.mcpServers = active;
          if (Object.keys(disabled).length > 0) {
            doc.disabledMcpServers = disabled;
          } else {
            delete doc.disabledMcpServers;
          }
          await writeJsonSafe(mcpPath, doc);
        },
      );
      return {
        ok: true,
        transactionId: transaction.id,
        message: `${enabled ? 'Enabled' : 'Disabled'} Antigravity MCP server "${serverName}".`,
      };
    }

    // Gemini CLI uses settings.json -> mcp.excluded
    const settingsPath = this.ctx.paths.geminiSettingsPath;
    const { transaction } = await this.tx.run(
      enabled ? 'gemini.mcp.enable' : 'gemini.mcp.disable',
      `${enabled ? 'Enable' : 'Disable'} Gemini MCP server "${serverName}"`,
      [{ path: settingsPath, kind: 'file' }],
      async () => {
        const settings = await readJsonObjectOrEmpty(settingsPath);
        applyGeminiMcpEnabledState(settings, serverName, enabled);
        await writeJsonSafe(settingsPath, settings);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `${enabled ? 'Enabled' : 'Disabled'} Gemini MCP server "${serverName}".`,
    };
  }

  async upsertMcpServer(
    ecosystem: 'antigravity' | 'gemini',
    input: McpServerUpsertInput,
  ): Promise<MutationResult> {
    const name = input.name.trim();
    if (!SAFE_NAME_RE.test(name)) {
      throw new Error(
        'Server name must start with an alphanumeric character and contain only letters, numbers, ".", "_", or "-".',
      );
    }

    const buildEntry = (existing?: Record<string, unknown>): Record<string, unknown> => {
      // Preserve unknown extra fields (e.g. timeout, trust, includeTools, excludeTools, description)
      const entry: Record<string, unknown> = existing ? { ...existing } : {};
      const preferredAgyUrlKey =
        typeof existing?.url === 'string' && typeof existing?.serverUrl !== 'string'
          ? 'url'
          : 'serverUrl';
      delete entry.command;
      delete entry.args;
      delete entry.cwd;
      delete entry.url;
      delete entry.httpUrl;
      delete entry.serverUrl;
      delete entry.env;
      delete entry.headers;
      delete entry.disabled;

      if (input.transport === 'stdio') {
        if (!input.command?.trim()) {
          throw new Error('Command is required for stdio MCP servers.');
        }
        entry.command = input.command.trim();
        if (input.args && input.args.length > 0) {
          entry.args = input.args;
        }
        if (input.cwd?.trim()) {
          entry.cwd = input.cwd.trim();
        }
        const env = mergeRedactedRecord(input.env, existing?.env);
        if (env) entry.env = env;
      } else if (input.transport === 'http') {
        if (!input.url?.trim()) throw new Error('URL is required for Streamable HTTP MCP servers.');
        const validUrl = validateHttpUrl(input.url);
        if (ecosystem === 'gemini') {
          entry.httpUrl = validUrl;
        } else {
          entry[preferredAgyUrlKey] = validUrl;
        }
        const headers = mergeRedactedRecord(input.headers, existing?.headers);
        if (headers) entry.headers = headers;
      } else if (input.transport === 'sse') {
        if (ecosystem === 'antigravity') {
          throw new Error(
            'Antigravity only supports Streamable HTTP (not legacy SSE). Switch transport to "http" or configure in Gemini.',
          );
        }
        if (!input.url?.trim()) throw new Error('URL is required for SSE MCP servers.');
        entry.url = validateHttpUrl(input.url);
        const headers = mergeRedactedRecord(input.headers, existing?.headers);
        if (headers) entry.headers = headers;
      }
      return entry;
    };

    if (ecosystem === 'antigravity') {
      const mcpPath = this.ctx.paths.antigravityMcpConfigPath;
      const { transaction } = await this.tx.run(
        'antigravity.mcp.upsert',
        `Save Antigravity MCP server "${name}"`,
        [{ path: mcpPath, kind: 'file' }],
        async () => {
          const doc = await readJsonObjectOrEmpty(mcpPath);
          const active =
            doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
              ? { ...(doc.mcpServers as Record<string, Record<string, unknown>>) }
              : {};
          const disabled =
            doc.disabledMcpServers &&
            typeof doc.disabledMcpServers === 'object' &&
            !Array.isArray(doc.disabledMcpServers)
              ? { ...(doc.disabledMcpServers as Record<string, Record<string, unknown>>) }
              : {};

          const existing = active[name] ?? disabled[name];
          const wasInLegacyDisabled = !active[name] && Boolean(disabled[name]);
          const wasDisabled = wasInLegacyDisabled || active[name]?.disabled === true;
          const shouldBeEnabled = input.enabled ?? !wasDisabled;
          const nextEntry = buildEntry(existing);

          if (shouldBeEnabled) {
            active[name] = nextEntry;
            delete disabled[name];
          } else if (wasInLegacyDisabled) {
            disabled[name] = nextEntry;
            delete active[name];
          } else {
            active[name] = { ...nextEntry, disabled: true };
            delete disabled[name];
          }

          doc.mcpServers = active;
          if (Object.keys(disabled).length > 0) {
            doc.disabledMcpServers = disabled;
          } else {
            delete doc.disabledMcpServers;
          }
          await writeJsonSafe(mcpPath, doc);
        },
      );
      return {
        ok: true,
        transactionId: transaction.id,
        message: `Saved Antigravity MCP server "${name}".`,
      };
    }

    // Gemini settings.json
    const settingsPath = this.ctx.paths.geminiSettingsPath;
    const { transaction } = await this.tx.run(
      'gemini.mcp.upsert',
      `Save Gemini MCP server "${name}"`,
      [{ path: settingsPath, kind: 'file' }],
      async () => {
        const settings = await readJsonObjectOrEmpty(settingsPath);
        const servers =
          settings.mcpServers &&
          typeof settings.mcpServers === 'object' &&
          !Array.isArray(settings.mcpServers)
            ? { ...(settings.mcpServers as Record<string, Record<string, unknown>>) }
            : {};
        const existing = servers[name];
        servers[name] = buildEntry(existing);
        settings.mcpServers = servers;

        const effectiveEnabled =
          input.enabled !== undefined ? input.enabled : !existing ? true : undefined;
        if (effectiveEnabled !== undefined) {
          applyGeminiMcpEnabledState(settings, name, effectiveEnabled);
        }
        await writeJsonSafe(settingsPath, settings);
      },
    );

    return {
      ok: true,
      transactionId: transaction.id,
      message: `Saved Gemini MCP server "${name}".`,
    };
  }

  async removeMcpServer(
    ecosystem: 'antigravity' | 'gemini',
    serverName: string,
  ): Promise<MutationResult> {
    if (ecosystem === 'antigravity') {
      const mcpPath = this.ctx.paths.antigravityMcpConfigPath;
      const { transaction } = await this.tx.run(
        'antigravity.mcp.remove',
        `Remove Antigravity MCP server "${serverName}"`,
        [{ path: mcpPath, kind: 'file' }],
        async () => {
          const doc = await readJsonObjectOrEmpty(mcpPath);
          const active =
            doc.mcpServers && typeof doc.mcpServers === 'object'
              ? { ...(doc.mcpServers as Record<string, unknown>) }
              : {};
          const disabled =
            doc.disabledMcpServers && typeof doc.disabledMcpServers === 'object'
              ? { ...(doc.disabledMcpServers as Record<string, unknown>) }
              : {};
          delete active[serverName];
          delete disabled[serverName];
          doc.mcpServers = active;
          if (Object.keys(disabled).length > 0) doc.disabledMcpServers = disabled;
          else delete doc.disabledMcpServers;
          await writeJsonSafe(mcpPath, doc);
        },
      );
      return {
        ok: true,
        transactionId: transaction.id,
        message: `Removed Antigravity MCP server "${serverName}".`,
      };
    }

    const settingsPath = this.ctx.paths.geminiSettingsPath;
    const { transaction } = await this.tx.run(
      'gemini.mcp.remove',
      `Remove Gemini MCP server "${serverName}"`,
      [{ path: settingsPath, kind: 'file' }],
      async () => {
        const settings = await readJsonObjectOrEmpty(settingsPath);
        if (settings.mcpServers && typeof settings.mcpServers === 'object') {
          const servers = { ...(settings.mcpServers as Record<string, unknown>) };
          delete servers[serverName];
          if (Object.keys(servers).length > 0) settings.mcpServers = servers;
          else delete settings.mcpServers;
        }
        if (settings.mcp && typeof settings.mcp === 'object' && !Array.isArray(settings.mcp)) {
          const mcpObj = { ...(settings.mcp as Record<string, unknown>) };
          const lowerTarget = serverName.toLowerCase().trim();
          if (Array.isArray(mcpObj.excluded)) {
            const nextExcluded = mcpObj.excluded.filter(
              (x) => typeof x !== 'string' || x.toLowerCase().trim() !== lowerTarget,
            );
            if (nextExcluded.length > 0) mcpObj.excluded = nextExcluded;
            else delete mcpObj.excluded;
          }
          if (Array.isArray(mcpObj.allowed)) {
            mcpObj.allowed = mcpObj.allowed.filter(
              (x) => typeof x !== 'string' || x.toLowerCase().trim() !== lowerTarget,
            );
          }
          if (Object.keys(mcpObj).length > 0) settings.mcp = mcpObj;
          else delete settings.mcp;
        }
        await writeJsonSafe(settingsPath, settings);
      },
    );
    return {
      ok: true,
      transactionId: transaction.id,
      message: `Removed Gemini MCP server "${serverName}".`,
    };
  }

  async copyMcpServerAcrossEcosystems(
    fromEcosystem: 'antigravity' | 'gemini',
    serverName: string,
    targetName?: string,
  ): Promise<MutationResult> {
    const destEcosystem = fromEcosystem === 'antigravity' ? 'gemini' : 'antigravity';
    const finalName = (targetName ?? serverName).trim();

    let sourceEntry: Record<string, unknown> | undefined;
    if (fromEcosystem === 'antigravity') {
      const doc = await readJsonObjectOrEmpty(this.ctx.paths.antigravityMcpConfigPath);
      const active = (doc.mcpServers ?? {}) as Record<string, Record<string, unknown>>;
      const disabled = (doc.disabledMcpServers ?? {}) as Record<string, Record<string, unknown>>;
      sourceEntry = active[serverName] ?? disabled[serverName];
    } else {
      const settings = await readJsonObjectOrEmpty(this.ctx.paths.geminiSettingsPath);
      const servers = (settings.mcpServers ?? {}) as Record<string, Record<string, unknown>>;
      sourceEntry = servers[serverName];
    }

    if (!sourceEntry) {
      throw new Error(`Source MCP server "${serverName}" not found in ${fromEcosystem}.`);
    }

    const input: McpServerUpsertInput = {
      name: finalName,
      transport: 'stdio',
      enabled: true,
    };

    if (typeof sourceEntry.command === 'string') {
      input.transport = 'stdio';
      input.command = sourceEntry.command;
      if (Array.isArray(sourceEntry.args)) {
        input.args = sourceEntry.args.filter((a): a is string => typeof a === 'string');
      }
      if (typeof sourceEntry.cwd === 'string') input.cwd = sourceEntry.cwd;
      if (sourceEntry.env && typeof sourceEntry.env === 'object') {
        input.env = Object.fromEntries(
          Object.entries(sourceEntry.env as Record<string, unknown>).map(([k, v]) => [
            k,
            String(v ?? ''),
          ]),
        );
      }
    } else if (fromEcosystem === 'antigravity') {
      const url =
        typeof sourceEntry.serverUrl === 'string'
          ? sourceEntry.serverUrl
          : typeof sourceEntry.url === 'string'
            ? sourceEntry.url
            : undefined;
      if (!url) throw new Error(`Cannot convert "${serverName}": missing command or url.`);
      input.transport = 'http';
      input.url = url;
      if (sourceEntry.headers && typeof sourceEntry.headers === 'object') {
        input.headers = Object.fromEntries(
          Object.entries(sourceEntry.headers as Record<string, unknown>).map(([k, v]) => [
            k,
            String(v ?? ''),
          ]),
        );
      }
    } else {
      // From Gemini -> Antigravity
      if (typeof sourceEntry.httpUrl === 'string') {
        input.transport = 'http';
        input.url = sourceEntry.httpUrl;
      } else if (typeof sourceEntry.url === 'string') {
        throw new Error(
          `Cannot convert "${serverName}" from Gemini to Antigravity: Gemini "url" uses legacy SSE, which Antigravity does not support (use Streamable HTTP "httpUrl" instead).`,
        );
      } else {
        throw new Error(`Cannot convert "${serverName}": missing command or httpUrl.`);
      }
      if (sourceEntry.headers && typeof sourceEntry.headers === 'object') {
        input.headers = Object.fromEntries(
          Object.entries(sourceEntry.headers as Record<string, unknown>).map(([k, v]) => [
            k,
            String(v ?? ''),
          ]),
        );
      }
    }

    // Warn if destination already defines a server with the same name
    let destExisted = false;
    if (destEcosystem === 'antigravity') {
      const destDoc = await readJsonObjectOrEmpty(this.ctx.paths.antigravityMcpConfigPath);
      const active = (destDoc.mcpServers ?? {}) as Record<string, unknown>;
      const disabled = (destDoc.disabledMcpServers ?? {}) as Record<string, unknown>;
      destExisted = Boolean(active[finalName] || disabled[finalName]);
    } else {
      const destSettings = await readJsonObjectOrEmpty(this.ctx.paths.geminiSettingsPath);
      const servers = (destSettings.mcpServers ?? {}) as Record<string, unknown>;
      destExisted = Boolean(servers[finalName]);
    }

    const res = await this.upsertMcpServer(destEcosystem, input);
    if (destExisted) {
      res.warnings = [
        ...(res.warnings ?? []),
        `Updated existing "${finalName}" entry in ${destEcosystem} (previous version saved in Backups).`,
      ];
    }
    return res;
  }

  async setPluginOrExtensionEnabled(
    ecosystem: 'antigravity-plugin' | 'gemini-extension',
    name: string,
    enabled: boolean,
  ): Promise<MutationResult> {
    if (ecosystem === 'antigravity-plugin') {
      const cfgPath = this.ctx.paths.antigravityConfigJsonPath;
      const { transaction } = await this.tx.run(
        enabled ? 'antigravity.plugin.enable' : 'antigravity.plugin.disable',
        `${enabled ? 'Enable' : 'Disable'} Antigravity plugin "${name}"`,
        [{ path: cfgPath, kind: 'file' }],
        async () => {
          const doc = await readJsonObjectOrEmpty(cfgPath);
          const plugins =
            doc.plugins && typeof doc.plugins === 'object' && !Array.isArray(doc.plugins)
              ? { ...(doc.plugins as Record<string, Record<string, unknown>>) }
              : {};
          plugins[name] = { ...(plugins[name] ?? {}), enabled };
          doc.plugins = plugins;
          await writeJsonSafe(cfgPath, doc);
        },
      );
      return {
        ok: true,
        transactionId: transaction.id,
        message: `${enabled ? 'Enabled' : 'Disabled'} Antigravity plugin "${name}".`,
      };
    }

    const enablePath = this.ctx.paths.geminiExtensionEnablementPath;
    const { transaction } = await this.tx.run(
      enabled ? 'gemini.extension.enable' : 'gemini.extension.disable',
      `${enabled ? 'Enable' : 'Disable'} Gemini extension "${name}"`,
      [{ path: enablePath, kind: 'file' }],
      async () => {
        const doc = await readJsonObjectOrEmpty(enablePath);
        const existing =
          doc[name] && typeof doc[name] === 'object' && !Array.isArray(doc[name])
            ? (doc[name] as Record<string, unknown>)
            : {};
        const nextOverrides = computeUpdatedExtensionOverrides(
          existing.overrides,
          this.ctx.homeDir,
          enabled,
        );
        // Schema-clean Gemini CLI format: `{ overrides: string[] }` (no extra non-schema keys)
        doc[name] = { overrides: nextOverrides };
        await writeJsonSafe(enablePath, doc);
      },
    );
    return {
      ok: true,
      transactionId: transaction.id,
      message: `${enabled ? 'Enabled' : 'Disabled'} Gemini extension "${name}".`,
    };
  }
}

function applyGeminiMcpEnabledState(
  settings: Record<string, unknown>,
  serverName: string,
  enabled: boolean,
): void {
  const mcpObj =
    settings.mcp && typeof settings.mcp === 'object' && !Array.isArray(settings.mcp)
      ? { ...(settings.mcp as Record<string, unknown>) }
      : {};
  const prevExcluded = Array.isArray(mcpObj.excluded)
    ? mcpObj.excluded.filter((x): x is string => typeof x === 'string')
    : [];
  const lowerTarget = serverName.toLowerCase().trim();
  let nextExcluded: string[];
  if (enabled) {
    nextExcluded = prevExcluded.filter((x) => x.toLowerCase().trim() !== lowerTarget);
    // If an explicit mcp.allowed allowlist exists, ensure the enabled server is included
    if (Array.isArray(mcpObj.allowed)) {
      const allowedList = mcpObj.allowed.filter((x): x is string => typeof x === 'string');
      if (!allowedList.some((x) => x.toLowerCase().trim() === lowerTarget)) {
        mcpObj.allowed = [...allowedList, serverName].sort();
      }
    }
  } else {
    const existsAlready = prevExcluded.some((x) => x.toLowerCase().trim() === lowerTarget);
    nextExcluded = existsAlready ? prevExcluded : [...prevExcluded, serverName];
  }

  if (nextExcluded.length > 0) {
    mcpObj.excluded = Array.from(new Set(nextExcluded)).sort();
  } else {
    delete mcpObj.excluded;
  }
  if (Object.keys(mcpObj).length > 0) {
    settings.mcp = mcpObj;
  } else {
    delete settings.mcp;
  }
}

function assertIsInside(ctx: EnvironmentContext, candidate: string, root: string): boolean {
  return isPathInside(root, candidate, ctx.platform);
}
