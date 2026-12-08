import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Edit3,
  FolderOpen,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AppId,
  EnvironmentSnapshot,
  SkillItem,
  SkillScopeId,
  TokenMeasurement,
} from '../../core/types';
import {
  AppChips,
  buildToolLabelMap,
  getAppShortLabel,
  ScopeBadge,
} from '../components/ScopeBadge';
import { ModalDialog } from '../components/ModalDialog';
import type { ActionOutcome } from '../api';

interface SkillsViewProps {
  snapshot: EnvironmentSnapshot;
  busy: boolean;
  onMoveSkill: (skillDir: string, targetScope: SkillScopeId, overwrite: boolean) => Promise<ActionOutcome>;
  onDisableSkillGlobal: (skillDir: string, originalScope: SkillScopeId) => Promise<ActionOutcome>;
  onEnableSkillFromVault: (vaultId: string) => Promise<ActionOutcome>;
  onToggleGeminiSkill: (skillName: string, disabled: boolean) => Promise<ActionOutcome>;
  onSaveSkill: (filePath: string, content: string) => Promise<ActionOutcome>;
  onCreateSkill: (input: {
    targetScopeId: SkillScopeId;
    folderName: string;
    name: string;
    description: string;
    body: string;
  }) => Promise<ActionOutcome>;
  onDeleteSkill: (skillDir: string, vaultId?: string) => Promise<ActionOutcome>;
  onInspectToken: (title: string, m: TokenMeasurement) => void;
  onRevealPath: (p: string) => void;
}

type ScopeFilter = 'all' | 'global' | 'shared' | 'app-specific' | 'disabled' | 'legacy' | 'builtin';

export function SkillsView({
  snapshot,
  busy,
  onMoveSkill,
  onDisableSkillGlobal,
  onEnableSkillFromVault,
  onToggleGeminiSkill,
  onSaveSkill,
  onCreateSkill,
  onDeleteSkill,
  onInspectToken,
  onRevealPath,
}: SkillsViewProps) {
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [appFilter, setAppFilter] = useState<AppId | 'all'>('all');

  // Dialog states
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [movingSkill, setMovingSkill] = useState<SkillItem | null>(null);
  const [moveTarget, setMoveTarget] = useState<SkillScopeId>('global-agents');
  const [moveOverwrite, setMoveOverwrite] = useState(false);

  const [editingSkill, setEditingSkill] = useState<SkillItem | null>(null);
  const [editContent, setEditContent] = useState('');

  const [deletingSkill, setDeletingSkill] = useState<SkillItem | null>(null);

  const [creating, setCreating] = useState(false);
  const [newScope, setNewScope] = useState<SkillScopeId>('global-agents');
  const [newFolder, setNewFolder] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newBody, setNewBody] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.skills.filter((s) => {
      if (scopeFilter === 'disabled') {
        if (!s.globallyDisabled && s.disabledInApps.length === 0) return false;
      } else if (scopeFilter === 'all') {
        if (s.scopeTier === 'builtin') return false;
      } else if (s.scopeTier !== scopeFilter) {
        return false;
      }

      if (appFilter !== 'all') {
        const matchesApp =
          s.activeInApps.includes(appFilter) ||
          s.discoveredByApps.includes(appFilter) ||
          s.disabledInApps.includes(appFilter);
        if (!matchesApp) return false;
      }

      if (q) {
        const hay = `${s.name} ${s.folderName} ${s.description} ${s.scopeLabel} ${s.filePath}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.skills, query, scopeFilter, appFilter]);

  const builtinCount = snapshot.skills.filter((s) => s.scopeTier === 'builtin').length;
  const disabledCount = snapshot.skills.filter(
    (s) => s.globallyDisabled || s.disabledInApps.length > 0,
  ).length;

  const targetScopeInfo = snapshot.writableSkillScopes.find((sc) => sc.scopeId === moveTarget);
  const toolLabels = useMemo(() => buildToolLabelMap(snapshot.tools), [snapshot.tools]);

  return (
    <div className="page-stack">
      <div className="card">
        <div className="filter-bar">
          <div className="filter-group" role="group" aria-label="Filter skills by scope">
            {(
              [
                ['all', 'User & Plugin'],
                ['global', 'Global'],
                ['shared', 'Shared'],
                ['app-specific', 'App-Specific'],
                ['disabled', `Disabled (${disabledCount})`],
                ['legacy', 'Legacy'],
                ['builtin', `Built-in (${builtinCount})`],
              ] as Array<[ScopeFilter, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className="chip-filter"
                aria-pressed={scopeFilter === val}
                onClick={() => setScopeFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="filter-group">
            <select
              aria-label="Filter by application"
              className="select"
              style={{ width: 'auto' }}
              value={appFilter}
              onChange={(e) => setAppFilter(e.target.value as AppId | 'all')}
            >
              <option value="all">All Applications</option>
              {snapshot.tools.map((tool) => (
                <option key={tool.id} value={tool.id}>
                  {tool.shortName}
                </option>
              ))}
            </select>

            <div className="search-box">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="input"
                placeholder="Search skills..."
                aria-label="Search skills"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setDialogError(null);
                setNewFolder('');
                setNewName('');
                setNewDesc('');
                setNewBody('');
                setNewScope('global-agents');
                setCreating(true);
              }}
            >
              <Plus size={15} aria-hidden="true" />
              <span>New Skill</span>
            </button>
          </div>
        </div>
      </div>

      <div className="table-wrapper" tabIndex={0} role="region" aria-label="Discovered skills">
        <table className="data-table">
          <caption>Discovered skills across all environments</caption>
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">Scope</th>
              <th scope="col">Active In</th>
              <th scope="col">Tokens (Always / Full)</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="empty-state">
                  No skills match the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((skill) => {
                const isVaulted = skill.globallyDisabled && skill.id.startsWith('vault:');
                const vaultId = isVaulted ? skill.id.slice('vault:'.length) : undefined;
                const geminiEligible =
                  !skill.globallyDisabled &&
                  skill.scopeTier !== 'builtin' &&
                  skill.discoveredByApps.includes('gemini');
                const geminiDisabled = skill.disabledInApps.includes('gemini');
                const shadowedEntries = Object.entries(skill.shadowedInApps);

                return (
                  <tr key={skill.id}>
                    <td data-label="Skill" className="cell-constrain">
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{skill.name}</span>
                        {skill.globallyDisabled ? (
                          <span className="badge badge-error">Disabled (Vault)</span>
                        ) : null}
                      </div>
                      {skill.description ? (
                        <div className="field-hint" style={{ marginTop: 3 }}>
                          {skill.description.length > 160
                            ? `${skill.description.slice(0, 160)}…`
                            : skill.description}
                        </div>
                      ) : null}
                      <div className="path-text" style={{ marginTop: 4 }}>
                        {skill.filePath}
                      </div>
                      {shadowedEntries.length > 0 ? (
                        <div className="field-hint" style={{ color: 'var(--md-tertiary)', marginTop: 4 }}>
                          Shadowed in{' '}
                          {shadowedEntries
                            .map(
                              ([app, info]) =>
                                `${getAppShortLabel(app, toolLabels)} (by ${info?.winningScopeLabel})`,
                            )
                            .join(', ')}
                        </div>
                      ) : null}
                      {skill.warnings.map((w, idx) => (
                        <div
                          key={idx}
                          className="field-hint"
                          style={{ color: 'var(--md-tertiary)', marginTop: 3 }}
                        >
                          {w}
                        </div>
                      ))}
                    </td>

                    <td data-label="Scope">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <ScopeBadge tier={skill.scopeTier} />
                        <span className="field-hint">{skill.scopeLabel}</span>
                      </div>
                    </td>

                    <td data-label="Active In">
                      <AppChips apps={skill.activeInApps} toolLabels={toolLabels} />
                      {skill.disabledInApps.length > 0 && !skill.globallyDisabled ? (
                        <div className="field-hint" style={{ marginTop: 5 }}>
                          Disabled in:{' '}
                          {skill.disabledInApps
                            .map((a) => getAppShortLabel(a, toolLabels))
                            .join(', ')}
                        </div>
                      ) : null}
                    </td>

                    <td data-label="Tokens">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }}>
                        <button
                          type="button"
                          className="token-pill-btn"
                          title="Inspect exact always-injected catalog line"
                          onClick={() =>
                            onInspectToken(
                              `${skill.name} (Always-Injected Metadata)`,
                              skill.alwaysInjectedTokens,
                            )
                          }
                        >
                          <span>{skill.alwaysInjectedTokens.tokens.toLocaleString()} always</span>
                        </button>
                        <button
                          type="button"
                          className="token-pill-btn"
                          title="Inspect full SKILL.md on-demand tokens"
                          onClick={() =>
                            onInspectToken(
                              `${skill.name} (Full SKILL.md On-Demand)`,
                              skill.onDemandTokens,
                            )
                          }
                        >
                          <span>{skill.onDemandTokens.tokens.toLocaleString()} full</span>
                        </button>
                      </div>
                    </td>

                    <td data-label="Actions">
                      <div className="chip-row">
                        {isVaulted && vaultId ? (
                          <button
                            type="button"
                            className="btn btn-tonal btn-sm"
                            disabled={busy}
                            onClick={() => onEnableSkillFromVault(vaultId)}
                          >
                            <PlayCircle size={14} aria-hidden="true" />
                            <span>Re-enable</span>
                          </button>
                        ) : null}

                        {skill.movable && !skill.globallyDisabled ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-outlined btn-sm"
                              disabled={busy}
                              onClick={() => {
                                setDialogError(null);
                                setMovingSkill(skill);
                                setMoveTarget(
                                  skill.scopeId === 'global-agents'
                                    ? 'shared-antigravity'
                                    : 'global-agents',
                                );
                                setMoveOverwrite(false);
                              }}
                            >
                              <ArrowRightLeft size={14} aria-hidden="true" />
                              <span>Move</span>
                            </button>

                            <button
                              type="button"
                              className="btn btn-outlined btn-sm"
                              disabled={busy}
                              onClick={() => onDisableSkillGlobal(skill.dirPath, skill.scopeId)}
                            >
                              <PauseCircle size={14} aria-hidden="true" />
                              <span>Disable</span>
                            </button>
                          </>
                        ) : null}

                        {geminiEligible ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => onToggleGeminiSkill(skill.name, !geminiDisabled)}
                            title="Toggle native Gemini CLI skills.disabled setting"
                          >
                            {geminiDisabled ? 'Enable in Gemini' : 'Disable in Gemini'}
                          </button>
                        ) : null}

                        {skill.writable ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setDialogError(null);
                              setEditingSkill(skill);
                              setEditContent(skill.content);
                            }}
                            title="Edit SKILL.md"
                          >
                            <Edit3 size={14} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                        ) : null}

                        {skill.movable || isVaulted ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setDialogError(null);
                              setDeletingSkill(skill);
                            }}
                            title="Delete skill (backed up for rollback)"
                            aria-label={`Delete skill ${skill.name}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        ) : null}

                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onRevealPath(skill.filePath)}
                          title="Reveal in folder"
                          aria-label={`Reveal ${skill.name} in folder`}
                        >
                          <FolderOpen size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Move Skill Dialog */}
      <ModalDialog
        open={Boolean(movingSkill)}
        title={`Move Skill: ${movingSkill?.name ?? ''}`}
        error={dialogError}
        onClose={() => {
          setMovingSkill(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setMovingSkill(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !movingSkill || movingSkill.scopeId === moveTarget}
              onClick={async () => {
                if (!movingSkill) return;
                setDialogError(null);
                const res = await onMoveSkill(movingSkill.dirPath, moveTarget, moveOverwrite);
                if (res.ok) {
                  setMovingSkill(null);
                } else {
                  setDialogError(res.error ?? 'Failed to move skill.');
                }
              }}
            >
              Move Skill
            </button>
          </>
        }
      >
        {movingSkill ? (
          <>
            <div className="field">
              <label>Current Scope</label>
              <div className="path-text">
                {movingSkill.scopeLabel} — {movingSkill.dirPath}
              </div>
            </div>
            <div className="field">
              <label htmlFor="move-scope-select">Destination Scope</label>
              <select
                id="move-scope-select"
                className="select"
                value={moveTarget}
                onChange={(e) => setMoveTarget(e.target.value as SkillScopeId)}
              >
                {snapshot.writableSkillScopes.map((sc) => (
                  <option key={sc.scopeId} value={sc.scopeId}>
                    {sc.label}
                  </option>
                ))}
              </select>
              {targetScopeInfo ? (
                <div className="field-hint">
                  Loaded by:{' '}
                  {targetScopeInfo.targetApps
                    .map((a) => getAppShortLabel(a, toolLabels))
                    .join(', ')}
                </div>
              ) : null}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={moveOverwrite}
                onChange={(e) => setMoveOverwrite(e.target.checked)}
              />
              <span>Overwrite if a skill with the same folder name already exists there</span>
            </label>
          </>
        ) : null}
      </ModalDialog>

      {/* Edit SKILL.md Dialog */}
      <ModalDialog
        open={Boolean(editingSkill)}
        title={`Edit ${editingSkill?.name ?? ''}/SKILL.md`}
        wide
        closedBy="closerequest"
        error={dialogError}
        onClose={() => {
          setEditingSkill(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setEditingSkill(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !editingSkill}
              onClick={async () => {
                if (!editingSkill) return;
                setDialogError(null);
                const res = await onSaveSkill(editingSkill.filePath, editContent);
                if (res.ok) {
                  setEditingSkill(null);
                } else {
                  setDialogError(res.error ?? 'Failed to save SKILL.md.');
                }
              }}
            >
              Save Changes
            </button>
          </>
        }
      >
        {editingSkill ? (
          <>
            <div className="path-text">{editingSkill.filePath}</div>
            <div className="field">
              <label htmlFor="skill-md-editor">SKILL.md (YAML frontmatter + Markdown)</label>
              <textarea
                id="skill-md-editor"
                className="textarea textarea-code"
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
              />
            </div>
          </>
        ) : null}
      </ModalDialog>

      {/* Create Skill Dialog */}
      <ModalDialog
        open={creating}
        title="Create New Skill"
        wide
        closedBy="closerequest"
        error={dialogError}
        onClose={() => {
          setCreating(false);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setCreating(false);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !newFolder.trim() || !newDesc.trim()}
              onClick={async () => {
                setDialogError(null);
                const res = await onCreateSkill({
                  targetScopeId: newScope,
                  folderName: newFolder.trim(),
                  name: newName.trim() || newFolder.trim(),
                  description: newDesc.trim(),
                  body: newBody,
                });
                if (res.ok) {
                  setCreating(false);
                } else {
                  setDialogError(res.error ?? 'Failed to create skill.');
                }
              }}
            >
              Create Skill
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="new-skill-scope">Scope</label>
          <select
            id="new-skill-scope"
            className="select"
            value={newScope}
            onChange={(e) => setNewScope(e.target.value as SkillScopeId)}
          >
            {snapshot.writableSkillScopes.map((sc) => (
              <option key={sc.scopeId} value={sc.scopeId}>
                {sc.label}
              </option>
            ))}
          </select>
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="new-skill-folder">Folder Name</label>
            <input
              id="new-skill-folder"
              className="input"
              placeholder="e.g. code-review-checklist"
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="new-skill-name">Skill Name (frontmatter)</label>
            <input
              id="new-skill-name"
              className="input"
              placeholder="Defaults to folder name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="new-skill-desc">Description (injected into system prompt catalog)</label>
          <textarea
            id="new-skill-desc"
            className="textarea"
            rows={2}
            placeholder="Describe when the AI should activate this skill..."
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="new-skill-body">Instructions Body (loaded on demand)</label>
          <textarea
            id="new-skill-body"
            className="textarea textarea-code"
            placeholder="# My Skill&#10;&#10;Step-by-step guidance..."
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
          />
        </div>
      </ModalDialog>

      {/* Delete Confirmation Dialog (autofocus on Cancel per modern-web-guidance) */}
      <ModalDialog
        open={Boolean(deletingSkill)}
        title={`Delete Skill "${deletingSkill?.name ?? ''}"?`}
        error={dialogError}
        onClose={() => {
          setDeletingSkill(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              autoFocus
              onClick={() => {
                setDeletingSkill(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy || !deletingSkill}
              onClick={async () => {
                if (!deletingSkill) return;
                setDialogError(null);
                const vaultId = deletingSkill.id.startsWith('vault:')
                  ? deletingSkill.id.slice('vault:'.length)
                  : undefined;
                const res = await onDeleteSkill(deletingSkill.dirPath, vaultId);
                if (res.ok) {
                  setDeletingSkill(null);
                } else {
                  setDialogError(res.error ?? 'Failed to delete skill.');
                }
              }}
            >
              Delete (Backup Saved)
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          This removes <span className="mono">{deletingSkill?.dirPath}</span>. A full snapshot is
          automatically created so you can restore it anytime from Backups &amp; Rollback.
        </p>
      </ModalDialog>
    </div>
  );
}
