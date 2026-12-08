import React, { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  Gauge,
  History,
  LayoutDashboard,
  RefreshCw,
  Server,
  Sparkles,
} from 'lucide-react';
import type {
  EnvironmentSnapshot,
  MutationResult,
  TokenMeasurement,
  TransactionRecord,
} from '../core/types';
import { getApi, type ActionOutcome } from './api';
import { AppLogo } from './components/AppLogo';
import { ThemeControl } from './components/ThemeControl';
import { ToastRegion, type ToastMessage } from './components/ToastRegion';
import { TokenPayloadDialog } from './components/TokenPayloadDialog';
import { OverviewView } from './views/OverviewView';
import { SkillsView } from './views/SkillsView';
import { InstructionsView } from './views/InstructionsView';
import { McpView } from './views/McpView';
import { TokensView } from './views/TokensView';
import { BackupsView } from './views/BackupsView';

type TabId = 'overview' | 'skills' | 'instructions' | 'mcp' | 'tokens' | 'backups';

const TAB_META: Record<TabId, { label: string; subtitle: string }> = {
  overview: {
    label: 'Overview',
    subtitle: 'Cross-tool environment inventory, global vs app-specific token totals, and diagnostics',
  },
  skills: {
    label: 'Skills',
    subtitle: 'Discover, move between scopes, disable/enable, and edit Agent Skills',
  },
  instructions: {
    label: 'Instructions & Rules',
    subtitle: 'Manage global GEMINI.md, AGENTS.md, Antigravity rules, and Gemini context settings',
  },
  mcp: {
    label: 'MCP Servers & Plugins',
    subtitle: 'Manage Antigravity & Gemini MCP servers, cached tool schemas, plugins, and extensions',
  },
  tokens: {
    label: 'Token Audit',
    subtitle: 'Verifiable BPE (o200k_base) token counts for global, shared, and per-application prompts',
  },
  backups: {
    label: 'Backups & Rollback',
    subtitle: 'Pre-write snapshots and one-click atomic rollback for every configuration change',
  },
};

export function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [snapshot, setSnapshot] = useState<EnvironmentSnapshot | null>(null);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const [tokenModal, setTokenModal] = useState<{
    title: string;
    measurement: TokenMeasurement;
  } | null>(null);

  const notify = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    const push = () => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
      setLiveAnnouncement(text);
      const doc = document as Document & { ariaNotify?: (msg: string) => void };
      if (typeof doc.ariaNotify === 'function') {
        try {
          doc.ariaNotify(text);
        } catch {
          // fallback live region already updated
        }
      }
    };
    // Per modern-web-guidance: wait until any open modal dialog closes before surfacing toasts
    if (document.querySelector('dialog[open]')) {
      let attempts = 0;
      const waitForClose = () => {
        if (!document.querySelector('dialog[open]') || attempts >= 20) {
          push();
        } else {
          attempts++;
          window.setTimeout(waitForClose, 60);
        }
      };
      window.setTimeout(waitForClose, 60);
    } else {
      push();
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const api = getApi();
      const [snap, txs] = await Promise.all([api.scan(), api.listTransactions()]);
      setSnapshot(snap);
      setTransactions(txs);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runMutation = useCallback(
    async (fn: () => Promise<MutationResult>, options?: { inlineError?: boolean }): Promise<ActionOutcome> => {
      setBusy(true);
      try {
        const res = await fn();
        await refresh();
        notify(res.message, 'info');
        if (res.warnings && res.warnings.length > 0) {
          notify(res.warnings[0]!, 'info');
        }
        return { ok: true };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        // When a modal handles the error inline, avoid competing background toasts
        if (!options?.inlineError) {
          notify(message, 'error');
        }
        return { ok: false, error: message };
      } finally {
        setBusy(false);
      }
    },
    [refresh, notify],
  );

  const revealPath = useCallback(
    (p: string) => {
      void getApi()
        .revealInFolder(p)
        .catch((err) => notify(String(err), 'error'));
    },
    [notify],
  );

  const userSkillsCount =
    snapshot?.skills.filter((s) => s.scopeTier !== 'builtin').length ?? 0;
  const activeMcpCount =
    snapshot?.mcpServers.filter((s) => s.ecosystem !== 'legacy-antigravity-ide').length ?? 0;

  return (
    <div className="app-shell">
      <nav className="nav-rail" aria-label="Primary">
        <div className="rail-brand">
          <div className="rail-logo" aria-hidden="true">
            <AppLogo size={38} />
          </div>
          <div className="rail-brand-text">
            <div className="rail-brand-title">AI Env Manager</div>
            <p>Antigravity &amp; Gemini</p>
          </div>
        </div>

        <ul className="nav-list">
          <li>
            <button
              type="button"
              className="nav-item"
              aria-current={tab === 'overview' ? 'page' : undefined}
              onClick={() => setTab('overview')}
            >
              <LayoutDashboard size={18} aria-hidden="true" />
              <span className="nav-label">Overview</span>
              {snapshot && snapshot.diagnostics.length > 0 ? (
                <span className="nav-count">{snapshot.diagnostics.length}</span>
              ) : null}
            </button>
          </li>
          <li>
            <button
              type="button"
              className="nav-item"
              aria-current={tab === 'skills' ? 'page' : undefined}
              onClick={() => setTab('skills')}
            >
              <Sparkles size={18} aria-hidden="true" />
              <span className="nav-label">Skills</span>
              <span className="nav-count">{userSkillsCount}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              className="nav-item"
              aria-current={tab === 'instructions' ? 'page' : undefined}
              onClick={() => setTab('instructions')}
            >
              <FileText size={18} aria-hidden="true" />
              <span className="nav-label">Instructions</span>
              <span className="nav-count">{snapshot?.instructions.length ?? 0}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              className="nav-item"
              aria-current={tab === 'mcp' ? 'page' : undefined}
              onClick={() => setTab('mcp')}
            >
              <Server size={18} aria-hidden="true" />
              <span className="nav-label">MCP &amp; Plugins</span>
              <span className="nav-count">{activeMcpCount}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              className="nav-item"
              aria-current={tab === 'tokens' ? 'page' : undefined}
              onClick={() => setTab('tokens')}
            >
              <Gauge size={18} aria-hidden="true" />
              <span className="nav-label">Token Audit</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              className="nav-item"
              aria-current={tab === 'backups' ? 'page' : undefined}
              onClick={() => setTab('backups')}
            >
              <History size={18} aria-hidden="true" />
              <span className="nav-label">Backups</span>
              <span className="nav-count">{transactions.length}</span>
            </button>
          </li>
        </ul>

        <div className="rail-footer">
          <ThemeControl />
          {snapshot ? (
            <div className="rail-footer-meta">
              <div>Platform: {snapshot.platform}</div>
              <div>Home: {snapshot.homeDir}</div>
            </div>
          ) : null}
        </div>
      </nav>

      <div className="workspace">
        <header className="topbar">
          <div>
            <h1 className="topbar-title">{TAB_META[tab].label}</h1>
            <p className="topbar-sub">{TAB_META[tab].subtitle}</p>
          </div>
          <div className="topbar-actions">
            {snapshot ? (
              <span className="field-hint">
                Scanned {new Date(snapshot.scannedAt).toLocaleTimeString()}
              </span>
            ) : null}
            <button
              type="button"
              className="btn btn-outlined"
              disabled={loading || busy}
              onClick={() => void refresh()}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{loading ? 'Scanning…' : 'Rescan'}</span>
            </button>
          </div>
        </header>

        <main className="main-scroll">
          {loadError ? (
            <div className="banner banner-error">
              <div>
                <div style={{ fontWeight: 600 }}>Unable to load environment</div>
                <div className="field-hint">{loadError}</div>
              </div>
            </div>
          ) : !snapshot ? (
            <div className="empty-state">Scanning local AI environments…</div>
          ) : (
            <>
              {tab === 'overview' ? (
                <OverviewView
                  snapshot={snapshot}
                  onNavigate={setTab}
                  onRevealPath={revealPath}
                />
              ) : null}

              {tab === 'skills' ? (
                <SkillsView
                  snapshot={snapshot}
                  busy={busy}
                  onMoveSkill={(dir, scope, overwrite) =>
                    runMutation(() => getApi().moveSkill(dir, scope, overwrite), { inlineError: true })
                  }
                  onDisableSkillGlobal={(dir, scope) =>
                    runMutation(() => getApi().disableSkillGlobally(dir, scope))
                  }
                  onEnableSkillFromVault={(vaultId) =>
                    runMutation(() => getApi().enableSkillFromVault(vaultId))
                  }
                  onToggleGeminiSkill={(name, disabled) =>
                    runMutation(() => getApi().setGeminiSkillDisabled(name, disabled))
                  }
                  onSaveSkill={(filePath, content) =>
                    runMutation(() => getApi().saveSkillContent(filePath, content), { inlineError: true })
                  }
                  onCreateSkill={(input) =>
                    runMutation(() => getApi().createSkill(input), { inlineError: true })
                  }
                  onDeleteSkill={(dir, vaultId) =>
                    runMutation(() => getApi().deleteSkill(dir, vaultId), { inlineError: true })
                  }
                  onInspectToken={(title, measurement) => setTokenModal({ title, measurement })}
                  onRevealPath={revealPath}
                />
              ) : null}

              {tab === 'instructions' ? (
                <InstructionsView
                  snapshot={snapshot}
                  busy={busy}
                  onSaveInstruction={(filePath, content) =>
                    runMutation(() => getApi().saveInstructionFile(filePath, content), { inlineError: true })
                  }
                  onCreateRule={(input) =>
                    runMutation(() => getApi().createAntigravityRule(input), { inlineError: true })
                  }
                  onDeleteRule={(filePath) =>
                    runMutation(() => getApi().deleteAntigravityRule(filePath), { inlineError: true })
                  }
                  onToggleGeminiAgentsMd={(enabled) =>
                    runMutation(() => getApi().setGeminiLoadAgentsMd(enabled))
                  }
                  onInspectToken={(title, measurement) => setTokenModal({ title, measurement })}
                  onRevealPath={revealPath}
                />
              ) : null}

              {tab === 'mcp' ? (
                <McpView
                  snapshot={snapshot}
                  busy={busy}
                  onToggleMcp={(eco, name, enabled) =>
                    runMutation(() => getApi().setMcpServerEnabled(eco, name, enabled))
                  }
                  onUpsertMcp={(eco, input) =>
                    runMutation(() => getApi().upsertMcpServer(eco, input), { inlineError: true })
                  }
                  onRemoveMcp={(eco, name) =>
                    runMutation(() => getApi().removeMcpServer(eco, name), { inlineError: true })
                  }
                  onCopyMcp={(fromEco, name) =>
                    runMutation(() => getApi().copyMcpServerAcrossEcosystems(fromEco, name))
                  }
                  onTogglePluginOrExt={(eco, name, enabled) =>
                    runMutation(() => getApi().setPluginOrExtensionEnabled(eco, name, enabled))
                  }
                  onInspectToken={(title, measurement) => setTokenModal({ title, measurement })}
                  onRevealPath={revealPath}
                />
              ) : null}

              {tab === 'tokens' ? (
                <TokensView
                  snapshot={snapshot}
                  onInspectToken={(title, measurement) => setTokenModal({ title, measurement })}
                />
              ) : null}

              {tab === 'backups' ? (
                <BackupsView
                  transactions={transactions}
                  busy={busy}
                  onRollback={(txId) =>
                    runMutation(() => getApi().rollbackTransaction(txId), { inlineError: true })
                  }
                />
              ) : null}
            </>
          )}
        </main>
      </div>

      <TokenPayloadDialog
        open={Boolean(tokenModal)}
        title={tokenModal?.title ?? ''}
        measurement={tokenModal?.measurement ?? null}
        onClose={() => setTokenModal(null)}
        onRevealPath={revealPath}
      />

      <ToastRegion
        toasts={toasts}
        onDismiss={dismissToast}
        liveAnnouncement={liveAnnouncement}
      />
    </div>
  );
}
