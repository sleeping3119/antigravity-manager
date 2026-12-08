import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Globe,
  Info,
  Layers,
  ShieldAlert,
  Smartphone,
  XCircle,
} from 'lucide-react';
import type { EnvironmentSnapshot } from '../../core/types';

interface OverviewViewProps {
  snapshot: EnvironmentSnapshot;
  onNavigate: (tab: 'skills' | 'instructions' | 'mcp' | 'tokens' | 'backups') => void;
  onRevealPath: (p: string) => void;
}

export function OverviewView({
  snapshot,
  onNavigate,
  onRevealPath,
}: OverviewViewProps) {
  const { scopeTokenSummary, tokenSummaryByApp, tools, diagnostics } = snapshot;
  const totalSharedAlways =
    scopeTokenSummary.sharedAntigravityAlwaysTokens +
    scopeTokenSummary.sharedGeminiCliAlwaysTokens;
  const totalSharedOnDemand =
    scopeTokenSummary.sharedAntigravityOnDemandTokens +
    scopeTokenSummary.sharedGeminiCliOnDemandTokens;
  const totalAppSpecificAlways = Object.values(scopeTokenSummary.appSpecificAlwaysTokens).reduce(
    (sum, v) => sum + v,
    0,
  );
  const totalAppSpecificOnDemand = Object.values(
    scopeTokenSummary.appSpecificOnDemandTokens,
  ).reduce((sum, v) => sum + v, 0);

  const toolLabelById = new Map(tools.map((t) => [t.id, t.shortName]));
  const appSpecificIds = Array.from(
    new Set([
      ...tools.map((t) => t.id),
      ...Object.keys(scopeTokenSummary.appSpecificAlwaysTokens),
      ...Object.keys(scopeTokenSummary.appSpecificOnDemandTokens),
    ]),
  );
  const appSpecificEntries = appSpecificIds
    .map((id) => ({
      id,
      label: toolLabelById.get(id) ?? id,
      always: scopeTokenSummary.appSpecificAlwaysTokens[id] ?? 0,
      onDemand: scopeTokenSummary.appSpecificOnDemandTokens[id] ?? 0,
    }))
    .filter((entry) => entry.always > 0 || entry.onDemand > 0);

  return (
    <div className="page-stack">
      {/* Global vs Shared vs App-Specific Token Summary */}
      <section className="grid-3" aria-label="Scope token overview">
        <div className="card-elevated">
          <div className="card-header">
            <div>
              <h2 className="card-title">Global Scope</h2>
              <p className="card-subtitle">Shared by ALL supported tools</p>
            </div>
            <span className="badge badge-global">
              <Globe size={12} aria-hidden="true" />
              <span>Global</span>
            </span>
          </div>
          <div className="metric-big">
            {scopeTokenSummary.globalAlwaysTokens.toLocaleString()}
            <span className="metric-label" style={{ fontWeight: 500, marginInlineStart: 6 }}>
              always-injected tokens
            </span>
          </div>
          <p className="metric-label" style={{ margin: '8px 0 0' }}>
            + {scopeTokenSummary.globalOnDemandTokens.toLocaleString()} on-demand tokens (
            <span className="mono">~/.gemini/GEMINI.md</span>,{' '}
            <span className="mono">~/.agents/skills/</span>)
          </p>
        </div>

        <div className="card-elevated">
          <div className="card-header">
            <div>
              <h2 className="card-title">Shared Scopes</h2>
              <p className="card-subtitle">Antigravity suite &amp; Gemini/CLI shared folders</p>
            </div>
            <span className="badge badge-shared">
              <Layers size={12} aria-hidden="true" />
              <span>Shared</span>
            </span>
          </div>
          <div className="metric-big">
            {totalSharedAlways.toLocaleString()}
            <span className="metric-label" style={{ fontWeight: 500, marginInlineStart: 6 }}>
              always-injected tokens
            </span>
          </div>
          <p className="metric-label" style={{ margin: '8px 0 0' }}>
            + {totalSharedOnDemand.toLocaleString()} on-demand (Antigravity:{' '}
            {scopeTokenSummary.sharedAntigravityAlwaysTokens.toLocaleString()}
            {scopeTokenSummary.sharedGeminiCliAlwaysTokens > 0
              ? ` · ~/.gemini/skills: ${scopeTokenSummary.sharedGeminiCliAlwaysTokens.toLocaleString()}`
              : ''}
            )
          </p>
        </div>

        <div className="card-elevated">
          <div className="card-header">
            <div>
              <h2 className="card-title">App-Specific Configs</h2>
              <p className="card-subtitle">Isolated to a single application</p>
            </div>
            <span className="badge badge-app">
              <Smartphone size={12} aria-hidden="true" />
              <span>App-Specific</span>
            </span>
          </div>
          <div className="metric-big">
            {totalAppSpecificAlways.toLocaleString()}
            <span className="metric-label" style={{ fontWeight: 500, marginInlineStart: 6 }}>
              always-injected tokens
            </span>
          </div>
          <p className="metric-label" style={{ margin: '8px 0 0' }}>
            {appSpecificEntries.length > 0 ? (
              <>
                + {totalAppSpecificOnDemand.toLocaleString()} on-demand (
                {appSpecificEntries
                  .map((e) =>
                    e.always > 0
                      ? `${e.label}: ${e.always.toLocaleString()}`
                      : `${e.label}: ${e.onDemand.toLocaleString()} on-demand`,
                  )
                  .join(' · ')}
                )
              </>
            ) : (
              'No active app-specific tokens across detected tools'
            )}
          </p>
        </div>
      </section>

      {/* Per-Application Cards */}
      <section aria-label="Supported applications">
        <div className="card-header">
          <div>
            <h2 className="card-title">Detected AI Environments</h2>
            <p className="card-subtitle">
              Effective deduplicated tokens and active assets per application (BPE o200k_base)
            </p>
          </div>
          <button
            type="button"
            className="btn btn-tonal btn-sm"
            onClick={() => onNavigate('tokens')}
          >
            Inspect Token Audit
          </button>
        </div>

        <div className="grid-4">
          {tools.map((tool) => {
            const summary = tokenSummaryByApp.find((s) => s.appId === tool.id);
            return (
              <article key={tool.id} className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">{tool.name}</h3>
                    <p className="card-subtitle">
                      {tool.version ? `v${tool.version.replace(/^v/i, '')}` : tool.vendor}
                    </p>
                  </div>
                  {tool.installed ? (
                    <span className="badge badge-global">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      <span>Detected</span>
                    </span>
                  ) : (
                    <span className="badge badge-neutral">
                      <XCircle size={12} aria-hidden="true" />
                      <span>Not Installed</span>
                    </span>
                  )}
                </div>

                <div style={{ marginBottom: 12 }}>
                  <div className="metric-big">
                    {(summary?.alwaysInjectedTokens ?? 0).toLocaleString()}
                  </div>
                  <div className="metric-label">
                    always-injected tokens · {(summary?.onDemandTokens ?? 0).toLocaleString()}{' '}
                    on-demand
                  </div>
                </div>

                <div className="chip-row" style={{ marginBottom: 12 }}>
                  <span className="badge badge-neutral">
                    {summary?.activeSkillsCount ?? 0} skills
                  </span>
                  <span className="badge badge-neutral">
                    {summary?.activeInstructionsCount ?? 0} instructions
                  </span>
                  <span className="badge badge-neutral">
                    {summary?.activeMcpServersCount ?? 0} MCPs
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingTop: 10,
                    borderTop: '1px solid var(--md-outline-variant)',
                  }}
                >
                  <span className="path-text" title={tool.appDataDir}>
                    {tool.appDataDir}
                  </span>
                  {tool.appDataDirExists ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onRevealPath(tool.appDataDir)}
                      title="Open folder"
                      aria-label={`Open ${tool.shortName} data folder`}
                    >
                      <FolderOpen size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Environment Diagnostics */}
      <section className="card" aria-label="Environment diagnostics">
        <div className="card-header">
          <div>
            <h2 className="card-title">Environment Findings & Pitfalls ({diagnostics.length})</h2>
            <p className="card-subtitle">
              Real-world configuration caveats verified from disk paths, symlinks, and precedence rules
            </p>
          </div>
        </div>

        {diagnostics.length === 0 ? (
          <p className="field-hint" style={{ margin: 0 }}>
            No warnings or configuration conflicts detected.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {diagnostics.map((d) => (
              <div
                key={d.id}
                className={
                  d.severity === 'error'
                    ? 'banner banner-error'
                    : d.severity === 'warning'
                      ? 'banner banner-warning'
                      : 'banner'
                }
              >
                {d.severity === 'error' ? (
                  <ShieldAlert size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                ) : d.severity === 'warning' ? (
                  <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                ) : (
                  <Info size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                )}
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{d.title}</div>
                  <div className="field-hint" style={{ marginTop: 2 }}>
                    {d.detail}
                  </div>
                  {d.relatedPath ? (
                    <div className="path-text" style={{ marginTop: 4 }}>
                      {d.relatedPath}
                    </div>
                  ) : null}
                </div>
                {d.relatedPath ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onRevealPath(d.relatedPath!)}
                  >
                    <FolderOpen size={14} aria-hidden="true" />
                    <span>Reveal</span>
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
