import React, { useMemo, useState } from 'react';
import { Edit3, FilePlus, FolderOpen, Plus, Trash2 } from 'lucide-react';
import type {
  EnvironmentSnapshot,
  InstructionItem,
  RuleTrigger,
  TokenMeasurement,
} from '../../core/types';
import { AppChips, buildToolLabelMap, ScopeBadge } from '../components/ScopeBadge';
import { ModalDialog } from '../components/ModalDialog';
import type { ActionOutcome } from '../api';

interface InstructionsViewProps {
  snapshot: EnvironmentSnapshot;
  busy: boolean;
  onSaveInstruction: (filePath: string, content: string) => Promise<ActionOutcome>;
  onCreateRule: (input: {
    fileName: string;
    trigger: RuleTrigger;
    description?: string;
    globPattern?: string;
    body: string;
  }) => Promise<ActionOutcome>;
  onDeleteRule: (filePath: string) => Promise<ActionOutcome>;
  onToggleGeminiAgentsMd: (enabled: boolean) => Promise<ActionOutcome>;
  onInspectToken: (title: string, m: TokenMeasurement) => void;
  onRevealPath: (p: string) => void;
}

export function InstructionsView({
  snapshot,
  busy,
  onSaveInstruction,
  onCreateRule,
  onDeleteRule,
  onToggleGeminiAgentsMd,
  onInspectToken,
  onRevealPath,
}: InstructionsViewProps) {
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [editing, setEditing] = useState<InstructionItem | null>(null);
  const [editBody, setEditBody] = useState('');
  const [deletingRule, setDeletingRule] = useState<InstructionItem | null>(null);

  const [creatingRule, setCreatingRule] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState<RuleTrigger>('always_on');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleGlob, setRuleGlob] = useState('');
  const [ruleBody, setRuleBody] = useState('');

  const geminiLoadsAgentsMd = snapshot.geminiContextFileNames.some(
    (f) => f.toLowerCase() === 'agents.md',
  );

  const agySummary =
    snapshot.tokenSummaryByApp.find((s) => s.appId === 'antigravity-cli') ??
    snapshot.tokenSummaryByApp.find((s) => s.antigravityRulesBudgetLimit !== undefined);
  const rulesUsed = agySummary?.antigravityRulesUsed ?? 0;
  const rulesLimit = agySummary?.antigravityRulesBudgetLimit ?? 20_000;
  const rulesPct = Math.min(100, (rulesUsed / rulesLimit) * 100);
  const toolLabels = useMemo(() => buildToolLabelMap(snapshot.tools), [snapshot.tools]);

  return (
    <div className="page-stack">
      {/* Top Controls & Budget */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Antigravity Rules Budget</h2>
              <p className="card-subtitle">
                20,000-token aggregate budget across always-on instructions and rules (24 KB/file cap)
              </p>
            </div>
            <span className="mono" style={{ fontWeight: 600 }}>
              {rulesUsed.toLocaleString()} / {rulesLimit.toLocaleString()}
            </span>
          </div>
          <div className="meter-track" role="progressbar" aria-valuenow={rulesUsed} aria-valuemax={rulesLimit}>
            <div
              className={
                rulesPct > 95
                  ? 'meter-fill meter-fill-danger'
                  : rulesPct > 75
                    ? 'meter-fill meter-fill-warn'
                    : 'meter-fill'
              }
              style={{ width: `${rulesPct}%` }}
            />
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Gemini CLI Context Discovery</h2>
              <p className="card-subtitle">
                Currently loading:{' '}
                <span className="mono">{snapshot.geminiContextFileNames.join(', ')}</span>
              </p>
            </div>
            <button
              type="button"
              className={geminiLoadsAgentsMd ? 'btn btn-tonal btn-sm' : 'btn btn-outlined btn-sm'}
              disabled={busy}
              onClick={() => onToggleGeminiAgentsMd(!geminiLoadsAgentsMd)}
            >
              {geminiLoadsAgentsMd ? 'AGENTS.md Enabled in Gemini' : 'Enable AGENTS.md in Gemini'}
            </button>
          </div>
          <p className="field-hint" style={{ margin: 0 }}>
            By default Gemini CLI reads only <span className="mono">GEMINI.md</span>. Enabling this
            updates <span className="mono">context.fileName</span> in{' '}
            <span className="mono">~/.gemini/settings.json</span> so{' '}
            <span className="mono">~/.gemini/AGENTS.md</span> becomes truly global.
          </p>
        </div>
      </div>

      {/* Instructions & Rules Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Instruction &amp; Rule Files</h2>
            <p className="card-subtitle">
              Global context files, Antigravity shared rules, and Gemini extension contexts
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setDialogError(null);
              setRuleName('');
              setRuleTrigger('always_on');
              setRuleDesc('');
              setRuleGlob('');
              setRuleBody('');
              setCreatingRule(true);
            }}
          >
            <Plus size={15} aria-hidden="true" />
            <span>New Antigravity Rule</span>
          </button>
        </div>

        <div className="table-wrapper" tabIndex={0} role="region" aria-label="Instruction files">
          <table className="data-table">
            <caption>Global, shared, and app-specific instruction files</caption>
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">Scope &amp; Trigger</th>
                <th scope="col">Loaded By</th>
                <th scope="col">Tokens (Always / On-Demand)</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.instructions.map((item) => {
                const isUserRule =
                  item.kind === 'rule' && item.id.startsWith('agy-rule:');
                return (
                  <tr key={item.id}>
                    <td data-label="File">
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{item.title}</span>
                        {!item.exists ? (
                          <span className="badge badge-neutral">Not Created</span>
                        ) : item.content.length === 0 ? (
                          <span className="badge badge-neutral">Empty (0 B)</span>
                        ) : null}
                      </div>
                      <div className="path-text" style={{ marginTop: 3 }}>
                        {item.filePath}
                      </div>
                      {item.warnings.map((w, idx) => (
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
                        <ScopeBadge tier={item.scopeTier} />
                        <span className="field-hint">
                          Trigger: <span className="mono">{item.trigger}</span>
                          {item.globPattern ? ` (${item.globPattern})` : ''}
                        </span>
                      </div>
                    </td>

                    <td data-label="Loaded By">
                      <AppChips
                        apps={item.exists && item.content.length > 0 ? item.activeInApps : item.discoveredByApps}
                        muted={!item.exists || item.content.length === 0}
                        toolLabels={toolLabels}
                      />
                    </td>

                    <td data-label="Tokens">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }}>
                        <button
                          type="button"
                          className="token-pill-btn"
                          onClick={() =>
                            onInspectToken(
                              `${item.title} (Always Injected)`,
                              item.alwaysInjectedTokens,
                            )
                          }
                        >
                          {item.alwaysInjectedTokens.tokens.toLocaleString()} always
                        </button>
                        {item.onDemandTokens.tokens > 0 ? (
                          <button
                            type="button"
                            className="token-pill-btn"
                            onClick={() =>
                              onInspectToken(`${item.title} (On-Demand)`, item.onDemandTokens)
                            }
                          >
                            {item.onDemandTokens.tokens.toLocaleString()} on-demand
                          </button>
                        ) : null}
                      </div>
                    </td>

                    <td data-label="Actions">
                      <div className="chip-row">
                        {item.writable ? (
                          <button
                            type="button"
                            className="btn btn-outlined btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setDialogError(null);
                              setEditing(item);
                              setEditBody(item.content);
                            }}
                          >
                            {item.exists ? (
                              <>
                                <Edit3 size={14} aria-hidden="true" />
                                <span>Edit</span>
                              </>
                            ) : (
                              <>
                                <FilePlus size={14} aria-hidden="true" />
                                <span>Create</span>
                              </>
                            )}
                          </button>
                        ) : null}

                        {isUserRule ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setDialogError(null);
                              setDeletingRule(item);
                            }}
                            title="Delete rule"
                            aria-label={`Delete rule ${item.title}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        ) : null}

                        {item.exists ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onRevealPath(item.filePath)}
                            title="Reveal file"
                            aria-label={`Reveal ${item.title} in folder`}
                          >
                            <FolderOpen size={14} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Instruction Dialog */}
      <ModalDialog
        open={Boolean(editing)}
        title={editing?.exists ? `Edit ${editing.title}` : `Create ${editing?.title ?? ''}`}
        wide
        closedBy="closerequest"
        error={dialogError}
        onClose={() => {
          setEditing(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setEditing(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !editing}
              onClick={async () => {
                if (!editing) return;
                setDialogError(null);
                const res = await onSaveInstruction(editing.filePath, editBody);
                if (res.ok) {
                  setEditing(null);
                } else {
                  setDialogError(res.error ?? 'Failed to save instruction file.');
                }
              }}
            >
              Save File
            </button>
          </>
        }
      >
        {editing ? (
          <>
            <div className="path-text">{editing.filePath}</div>
            <div className="field-hint">
              Size: {(new TextEncoder().encode(editBody).length / 1024).toFixed(2)} KB (Antigravity
              cap: 24 KB per file)
            </div>
            <textarea
              aria-label="Instruction file markdown content"
              className="textarea textarea-code"
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
            />
          </>
        ) : null}
      </ModalDialog>

      {/* Create Antigravity Rule Dialog */}
      <ModalDialog
        open={creatingRule}
        title="New Antigravity Rule (~/.gemini/config/rules/)"
        wide
        closedBy="closerequest"
        error={dialogError}
        onClose={() => {
          setCreatingRule(false);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setCreatingRule(false);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !ruleName.trim()}
              onClick={async () => {
                setDialogError(null);
                const res = await onCreateRule({
                  fileName: ruleName.trim(),
                  trigger: ruleTrigger,
                  description: ruleDesc.trim() || undefined,
                  globPattern: ruleTrigger === 'glob' ? ruleGlob.trim() : undefined,
                  body: ruleBody,
                });
                if (res.ok) {
                  setCreatingRule(false);
                } else {
                  setDialogError(res.error ?? 'Failed to create rule.');
                }
              }}
            >
              Create Rule
            </button>
          </>
        }
      >
        <div className="grid-2">
          <div className="field">
            <label htmlFor="rule-name">Rule File Name</label>
            <input
              id="rule-name"
              className="input"
              placeholder="e.g. coding-standards"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="rule-trigger">Trigger Mode</label>
            <select
              id="rule-trigger"
              className="select"
              value={ruleTrigger}
              onChange={(e) => setRuleTrigger(e.target.value as RuleTrigger)}
            >
              <option value="always_on">always_on (full text injected every turn)</option>
              <option value="model_decision">model_decision (description injected every turn)</option>
              <option value="glob">glob (activates on matching files)</option>
              <option value="manual">manual (@-mentioned only)</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="rule-desc">Description</label>
          <input
            id="rule-desc"
            className="input"
            placeholder="When should this rule apply?"
            value={ruleDesc}
            onChange={(e) => setRuleDesc(e.target.value)}
          />
        </div>
        {ruleTrigger === 'glob' ? (
          <div className="field">
            <label htmlFor="rule-glob">Glob Pattern</label>
            <input
              id="rule-glob"
              className="input"
              placeholder="e.g. **/*.ts, src/**/*.tsx"
              value={ruleGlob}
              onChange={(e) => setRuleGlob(e.target.value)}
            />
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="rule-body">Rule Markdown Body</label>
          <textarea
            id="rule-body"
            className="textarea textarea-code"
            value={ruleBody}
            onChange={(e) => setRuleBody(e.target.value)}
          />
        </div>
      </ModalDialog>

      {/* Delete Rule Confirm */}
      <ModalDialog
        open={Boolean(deletingRule)}
        title={`Delete Rule "${deletingRule?.title ?? ''}"?`}
        error={dialogError}
        onClose={() => {
          setDeletingRule(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              autoFocus
              onClick={() => {
                setDeletingRule(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy || !deletingRule}
              onClick={async () => {
                if (!deletingRule) return;
                setDialogError(null);
                const res = await onDeleteRule(deletingRule.filePath);
                if (res.ok) {
                  setDeletingRule(null);
                } else {
                  setDialogError(res.error ?? 'Failed to delete rule.');
                }
              }}
            >
              Delete Rule
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Removes <span className="mono">{deletingRule?.filePath}</span>. You can restore it via
          Backups &amp; Rollback.
        </p>
      </ModalDialog>
    </div>
  );
}
