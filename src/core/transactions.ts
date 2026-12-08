import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { EnvironmentContext } from './env';
import { normalizeComparePath } from './env';
import type { TransactionFileEntry, TransactionRecord } from './types';

function hashBuffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function hashFileIfExists(filePath: string): Promise<string | undefined> {
  try {
    const buf = await fs.readFile(filePath);
    return hashBuffer(buf);
  } catch {
    return undefined;
  }
}

export async function writeFileAtomic(filePath: string, content: string | Buffer): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpName = `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const handle = await fs.open(tmpPath, 'w');
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function copyDirectoryRecursive(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcChild = path.join(src, entry.name);
    const destChild = path.join(dest, entry.name);
    const lst = await fs.lstat(srcChild);
    if (lst.isSymbolicLink()) {
      const linkTarget = await fs.readlink(srcChild);
      let linkType: 'file' | 'dir' | 'junction' | undefined;
      if (process.platform === 'win32') {
        try {
          const targetStat = await fs.stat(srcChild);
          if (targetStat.isDirectory()) linkType = 'junction';
        } catch {
          // broken symlink; fall through
        }
      }
      await fs.symlink(linkTarget, destChild, linkType);
    } else if (lst.isDirectory()) {
      await copyDirectoryRecursive(srcChild, destChild);
    } else if (lst.isFile()) {
      await fs.copyFile(srcChild, destChild);
    }
  }
}

export async function moveDirectorySafe(src: string, dest: string): Promise<void> {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fs.rename(src, dest);
  } catch (err: unknown) {
    const code = (err as { code?: string }).code;
    if (code === 'EXDEV' || code === 'EPERM' || code === 'EACCES') {
      await copyDirectoryRecursive(src, dest);
      await fs.rm(src, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
}

export class TransactionManager {
  constructor(private readonly ctx: EnvironmentContext) {}

  private get backupsDir(): string {
    return this.ctx.paths.managerBackupsDir;
  }

  private createTxId(): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rand = crypto.randomBytes(4).toString('hex');
    return `${stamp}_${rand}`;
  }

  async run<T>(
    operation: string,
    description: string,
    targets: Array<{ path: string; kind: 'file' | 'directory' }>,
    action: () => Promise<T>,
  ): Promise<{ transaction: TransactionRecord; result: T }> {
    const txId = this.createTxId();
    const txDir = path.join(this.backupsDir, txId);
    const payloadDir = path.join(txDir, 'snapshots');
    await fs.mkdir(payloadDir, { recursive: true });

    // Deduplicate targets by platform-normalized resolved path
    const seen = new Set<string>();
    const uniqueTargets = targets.filter((t) => {
      const key = normalizeComparePath(t.path, this.ctx.platform);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const entries: TransactionFileEntry[] = [];
    for (let i = 0; i < uniqueTargets.length; i++) {
      const t = uniqueTargets[i]!;
      const resolved = path.resolve(t.path);
      let existed = false;
      let actualKind: 'file' | 'directory' = t.kind;
      let sha256Before: string | undefined;
      let backupRelPath: string | undefined;

      try {
        const lst = await fs.lstat(resolved);
        existed = true;
        if (lst.isSymbolicLink()) {
          throw new Error(
            `Refusing to mutate symbolic link or junction directly: ${resolved}`,
          );
        }
        actualKind = lst.isDirectory() ? 'directory' : 'file';
        backupRelPath = `snapshots/item-${i}-${path.basename(resolved)}`;
        const backupAbs = path.join(txDir, backupRelPath);
        if (actualKind === 'file') {
          const buf = await fs.readFile(resolved);
          sha256Before = hashBuffer(buf);
          await writeFileAtomic(backupAbs, buf);
        } else {
          await copyDirectoryRecursive(resolved, backupAbs);
        }
      } catch (err: unknown) {
        const code = (err as { code?: string }).code;
        if (code !== 'ENOENT') {
          throw err;
        }
      }

      entries.push({
        targetPath: resolved,
        backupRelPath,
        existedBefore: existed,
        kind: actualKind,
        sha256Before,
      });
    }

    const record: TransactionRecord = {
      id: txId,
      timestamp: new Date().toISOString(),
      operation,
      description,
      entries,
    };

    try {
      const result = await action();
      // Compute post-hashes for files
      for (const entry of record.entries) {
        if (entry.kind === 'file') {
          entry.sha256After = await hashFileIfExists(entry.targetPath);
        }
      }
      await writeFileAtomic(
        path.join(txDir, 'manifest.json'),
        JSON.stringify(record, null, 2) + '\n',
      );
      return { transaction: record, result };
    } catch (err) {
      // Automatic recovery on failure
      await this.restoreEntries(txDir, entries).catch(() => {});
      await fs.rm(txDir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }

  private async restoreEntries(
    txDir: string,
    entries: TransactionFileEntry[],
  ): Promise<void> {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (!entry.existedBefore) {
        await fs.rm(entry.targetPath, { recursive: true, force: true }).catch(() => {});
        continue;
      }
      if (!entry.backupRelPath) continue;
      const backupAbs = path.join(txDir, entry.backupRelPath);
      if (entry.kind === 'file') {
        const buf = await fs.readFile(backupAbs);
        await writeFileAtomic(entry.targetPath, buf);
      } else {
        await fs.rm(entry.targetPath, { recursive: true, force: true });
        await copyDirectoryRecursive(backupAbs, entry.targetPath);
      }
    }
  }

  async listTransactions(): Promise<TransactionRecord[]> {
    try {
      const dirs = await fs.readdir(this.backupsDir, { withFileTypes: true });
      const records: TransactionRecord[] = [];
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        const manifestPath = path.join(this.backupsDir, d.name, 'manifest.json');
        try {
          const raw = await fs.readFile(manifestPath, 'utf8');
          records.push(JSON.parse(raw) as TransactionRecord);
        } catch {
          // skip corrupt/incomplete directory
        }
      }
      records.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      return records;
    } catch {
      return [];
    }
  }

  async rollback(txId: string): Promise<TransactionRecord> {
    if (!/^[a-zA-Z0-9._-]+$/.test(txId)) {
      throw new Error(`Invalid transaction id: ${txId}`);
    }
    const txDir = path.join(this.backupsDir, txId);
    const manifestPath = path.join(txDir, 'manifest.json');
    const raw = await fs.readFile(manifestPath, 'utf8');
    const targetTx = JSON.parse(raw) as TransactionRecord;

    // Wrap the rollback itself in a transaction so even a rollback can be undone!
    const targets = targetTx.entries.map((e) => ({ path: e.targetPath, kind: e.kind }));
    const { transaction: rollbackTx } = await this.run(
      'rollback',
      `Rollback transaction ${txId} (${targetTx.description})`,
      targets,
      async () => {
        await this.restoreEntries(txDir, targetTx.entries);
      },
    );

    targetTx.rolledBack = true;
    targetTx.rolledBackAt = new Date().toISOString();
    await writeFileAtomic(manifestPath, JSON.stringify(targetTx, null, 2) + '\n');
    return rollbackTx;
  }
}
