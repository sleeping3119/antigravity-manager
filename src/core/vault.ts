import fs from 'node:fs/promises';
import path from 'node:path';
import type { EnvironmentContext } from './env';
import type { SkillScopeId } from './types';
import { writeFileAtomic } from './transactions';

export interface DisabledSkillVaultEntry {
  vaultId: string;
  name: string;
  folderName: string;
  originalScopeId: SkillScopeId;
  originalDirPath: string;
  vaultDirPath: string;
  disabledAt: string;
}

export interface VaultManifest {
  version: 1;
  skills: DisabledSkillVaultEntry[];
}

function isValidVaultEntry(v: unknown): v is DisabledSkillVaultEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.vaultId === 'string' &&
    e.vaultId.length > 0 &&
    typeof e.name === 'string' &&
    typeof e.folderName === 'string' &&
    typeof e.originalScopeId === 'string' &&
    typeof e.originalDirPath === 'string' &&
    typeof e.vaultDirPath === 'string' &&
    typeof e.disabledAt === 'string'
  );
}

export function getVaultMetaPath(ctx: EnvironmentContext, vaultId: string): string {
  const clean = path.basename(vaultId);
  if (!clean || clean !== vaultId || clean.includes('..')) {
    throw new Error(`Invalid vault id: "${vaultId}"`);
  }
  return path.join(ctx.paths.managerDisabledSkillsDir, `${clean}.meta.json`);
}

export async function writeVaultEntryMeta(
  ctx: EnvironmentContext,
  entry: DisabledSkillVaultEntry,
): Promise<void> {
  const metaPath = getVaultMetaPath(ctx, entry.vaultId);
  await fs.mkdir(path.dirname(metaPath), { recursive: true });
  await writeFileAtomic(metaPath, JSON.stringify(entry, null, 2) + '\n');
}

export async function removeVaultEntryMeta(
  ctx: EnvironmentContext,
  vaultId: string,
): Promise<void> {
  const metaPath = getVaultMetaPath(ctx, vaultId);
  await fs.rm(metaPath, { force: true });
}

export async function readLegacyVaultManifest(ctx: EnvironmentContext): Promise<VaultManifest> {
  try {
    const raw = await fs.readFile(ctx.paths.managerVaultManifestPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<VaultManifest>;
    if (Array.isArray(parsed.skills)) {
      return {
        version: 1,
        skills: parsed.skills.filter(isValidVaultEntry),
      };
    }
  } catch {
    // missing or unreadable
  }
  return { version: 1, skills: [] };
}

export async function readVaultManifest(ctx: EnvironmentContext): Promise<VaultManifest> {
  const byId = new Map<string, DisabledSkillVaultEntry>();

  // 1. Primary: per-skill sidecar files (<vaultId>.meta.json) inside managerDisabledSkillsDir
  try {
    const entries = await fs.readdir(ctx.paths.managerDisabledSkillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.meta.json')) continue;
      const metaPath = path.join(ctx.paths.managerDisabledSkillsDir, entry.name);
      try {
        const raw = await fs.readFile(metaPath, 'utf8');
        const parsed = JSON.parse(raw) as unknown;
        if (isValidVaultEntry(parsed)) {
          byId.set(parsed.vaultId, parsed);
        }
      } catch {
        // skip unreadable/corrupt sidecar
      }
    }
  } catch {
    // vault dir may not exist yet
  }

  // 2. Backward-compatible fallback: merge any legacy vault-manifest.json entries not in sidecars
  const legacy = await readLegacyVaultManifest(ctx);
  for (const item of legacy.skills) {
    if (!byId.has(item.vaultId)) {
      byId.set(item.vaultId, item);
    }
  }

  const skills = Array.from(byId.values()).sort(
    (a, b) => a.disabledAt.localeCompare(b.disabledAt) || a.vaultId.localeCompare(b.vaultId),
  );
  return { version: 1, skills };
}

export async function writeVaultManifest(
  ctx: EnvironmentContext,
  manifest: VaultManifest,
): Promise<void> {
  await fs.mkdir(path.dirname(ctx.paths.managerVaultManifestPath), { recursive: true });
  await writeFileAtomic(
    ctx.paths.managerVaultManifestPath,
    JSON.stringify(manifest, null, 2) + '\n',
  );
}
