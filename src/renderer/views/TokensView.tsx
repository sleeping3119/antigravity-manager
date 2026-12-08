import React, { useMemo, useState } from 'react';
import { Archive, Eye, Globe, Info, Layers, Smartphone } from 'lucide-react';
import type { AppId, EnvironmentSnapshot, TokenMeasurement } from '../../core/types';
import { ScopeBadge } from '../components/ScopeBadge';

interface TokensViewProps {
  snapshot: EnvironmentSnapshot;
  onInspectToken: (title: string, m: TokenMeasurement) => void;
}

type TokenScopeFilter = 'all' | 'global' | 'shared' | 'app-specific' | 'legacy';

export function TokensView({ snapshot, onInspectToken }: TokensViewProps) {
  const [selectedApp, setSelectedApp] = useState<AppId>('antigravity-cli');
  const [scopeFilter, setScopeFilter] = useState<TokenScopeFilter>('all');

  const activeSummary =
    snapshot.tokenSummaryByApp.find((s) => s.appId === selectedApp) ??
    snapshot.tokenSummaryByApp[0];

  const scopeStats = useMemo(() => {
    const base = {
      global: { always: 0, onDemand: 0, count: 0 },
      shared: { always: 0, onDemand: 0, count: 0 },
      appSpecific: { always: 0, onDemand: 0, count: 0 },
      legacy: { always: 0, onDemand: 0, count: 0 },
    };
    if (!activeSummary) return base;
    for (const item of activeSummary.items) {
      if (item.scopeTier === 'global') {
        base.global.always += item.alwaysTokens;
        base.global.onDemand += item.onDemandTokens;
        base.global.count++;
      } else if (item.scopeTier === 'shared') {
        base.shared.always += item.alwaysTokens;
        base.shared.onDemand += item.onDemandTokens;
        base.shared.count++;
      } else if (item.scopeTier === 'app-specific') {
        base.appSpecific.always += item.alwaysTokens;
        base.appSpecific.onDemand += item.onDemandTokens;
        base.appSpecific.count++;
      } else if (item.scopeTier === 'legacy') {
        base.legacy.always += item.alwaysTokens;
        base.legacy.onDemand += item.onDemandTokens;
        base.legacy.count++;
      }
    }
    return base;
  }, [activeSummary]);

  const effectiveScopeFilter: TokenScopeFilter =
    scopeFilter === 'legacy' && scopeStats.legacy.count === 0 ? 'all' : scopeFilter;

  const filteredItems = useMemo(() => {
    if (!activeSummary) return [];
    if (effectiveScopeFilter === 'all') return activeSummary.items;
    return activeSummary.items.filter((item) => item.scopeTier === effectiveScopeFilter);
  }, [activeSummary, effectiveScopeFilter]);

  const scopeFilterLabel =
    effectiveScopeFilter === 'global'
      ? 'Global'
      : effectiveScopeFilter === 'shared'
        ? 'Shared'
        : effectiveScopeFilter === 'app-specific'
          ? 'App-Specific'
          : effectiveScopeFilter === 'legacy'
            ? 'Legacy'
            : 'All Scopes';

  return (
    <div className="page-stack">
      <div className="banner">
        <Info size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <div style={{ fontWeight: 600 }}>Exact, Verifiable BPE Tokenization (o200k_base)</div>
          <div className="field-hint">
            Every count is computed deterministically via <span className="mono">gpt-tokenizer</span>{' '}
            (<span className="mono">o200k_base</span>) on the actual prompt payload — distinguishing{' '}
            <strong>Always-Injected</strong> tokens (loaded on every turn: global/shared{' '}
            <span className="mono">GEMINI.md</span>/<span className="mono">AGENTS.md</span>,{' '}
            <span className="mono">always_on</span> rules, skill catalog metadata lines, extension
            contexts) from <strong>On-Demand / Lazy</strong> tokens (full{' '}
            <span className="mono">SKILL.md</span> bodies, conditional rules, and cached MCP tool
            schemas). Click <strong>Inspect</strong> on any row to verify the exact text and SHA-256
            digest.
          </div>
        </div>
      </div>

      {/* App Comparison Grid */}
      <div className="grid-4">
        {snapshot.tokenSummaryByApp.map((summary) => {
          const isSelected = summary.appId === activeSummary?.appId;
          return (
            <button
              key={summary.appId}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedApp(summary.appId)}
              className="card-elevated"
              style={{
                textAlign: 'start',
                cursor: 'pointer',
                borderColor: isSelected ? 'var(--md-primary)' : undefined,
                boxShadow: isSelected
                  ? '0 0 0 2px color-mix(in oklab, var(--md-primary) 30%, transparent)'
                  : undefined,
              }}
            >
              <div style={{ fontWeight: 650, marginBottom: 8 }}>{summary.appName}</div>
              <div className="metric-big">{summary.alwaysInjectedTokens.toLocaleString()}</div>
              <div className="metric-label">always-injected tokens</div>
              <div className="field-hint" style={{ marginTop: 8 }}>
                + {summary.onDemandTokens.toLocaleString()} on-demand · {summary.items.length} items
              </div>
            </button>
          );
        })}
      </div>

      {/* Breakdown for selected app */}
      {activeSummary ? (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">{activeSummary.appName} — Breakdown</h2>
              <p className="card-subtitle">
                Deduplicated after precedence &amp; shadowing resolution; disabled items excluded
              </p>
            </div>
          </div>

          <div className="grid-4" style={{ marginBottom: 14 }}>
            <div className="card-elevated">
              <div className="metric-label">Instructions (Always)</div>
              <div className="metric-big">
                {activeSummary.alwaysInjectedBreakdown.instructions.toLocaleString()}
              </div>
            </div>
            <div className="card-elevated">
              <div className="metric-label">Rules &amp; Ext Contexts (Always)</div>
              <div className="metric-big">
                {(
                  activeSummary.alwaysInjectedBreakdown.rules +
                  activeSummary.alwaysInjectedBreakdown.extensionContexts
                ).toLocaleString()}
              </div>
            </div>
            <div className="card-elevated">
              <div className="metric-label">Skills Catalog Lines (Always)</div>
              <div className="metric-big">
                {activeSummary.alwaysInjectedBreakdown.skillsMetadata.toLocaleString()}
              </div>
            </div>
            <div className="card-elevated">
              <div className="metric-label">On-Demand (Skills + MCP Cache)</div>
              <div className="metric-big">{activeSummary.onDemandTokens.toLocaleString()}</div>
            </div>
          </div>

          {/* Compact Scope Breakdown + Scope Filter Chips */}
          <div className="filter-bar" style={{ marginBottom: 14 }}>
            <div className="filter-group" role="group" aria-label="Filter token items by scope">
              {(
                [
                  ['all', `All Scopes (${activeSummary.items.length})`],
                  ['global', `Global (${scopeStats.global.count})`],
                  ['shared', `Shared (${scopeStats.shared.count})`],
                  ['app-specific', `App-Specific (${scopeStats.appSpecific.count})`],
                  ...(scopeStats.legacy.count > 0
                    ? ([['legacy', `Legacy (${scopeStats.legacy.count})`]] as const)
                    : []),
                ] as Array<[TokenScopeFilter, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="chip-filter"
                  aria-pressed={effectiveScopeFilter === val}
                  onClick={() => setScopeFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="chip-row" aria-label="Scope token breakdown for selected app">
              <span className="badge badge-global">
                <Globe size={12} aria-hidden="true" />
                <span>
                  Global: {scopeStats.global.always.toLocaleString()} always
                  {scopeStats.global.onDemand > 0
                    ? ` · ${scopeStats.global.onDemand.toLocaleString()} lazy`
                    : ''}
                </span>
              </span>
              <span className="badge badge-shared">
                <Layers size={12} aria-hidden="true" />
                <span>
                  Shared: {scopeStats.shared.always.toLocaleString()} always
                  {scopeStats.shared.onDemand > 0
                    ? ` · ${scopeStats.shared.onDemand.toLocaleString()} lazy`
                    : ''}
                </span>
              </span>
              <span className="badge badge-app">
                <Smartphone size={12} aria-hidden="true" />
                <span>
                  App-Specific: {scopeStats.appSpecific.always.toLocaleString()} always
                  {scopeStats.appSpecific.onDemand > 0
                    ? ` · ${scopeStats.appSpecific.onDemand.toLocaleString()} lazy`
                    : ''}
                </span>
              </span>
              {scopeStats.legacy.count > 0 ? (
                <span className="badge badge-neutral">
                  <Archive size={12} aria-hidden="true" />
                  <span>
                    Legacy: {scopeStats.legacy.always.toLocaleString()} always
                    {scopeStats.legacy.onDemand > 0
                      ? ` · ${scopeStats.legacy.onDemand.toLocaleString()} lazy`
                      : ''}
                  </span>
                </span>
              ) : null}
            </div>
          </div>

          <div
            className="table-wrapper"
            tabIndex={0}
            role="region"
            aria-label={`Token items for ${activeSummary.appName}`}
          >
            <table className="data-table">
              <caption>
                Itemized token audit for {activeSummary.appName} ({scopeFilterLabel})
              </caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Category</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Always-Injected</th>
                  <th scope="col">On-Demand</th>
                  <th scope="col">SHA-256 (prefix)</th>
                  <th scope="col">Verify</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-state">
                      {effectiveScopeFilter === 'all'
                        ? `No active user configurations inject tokens into ${activeSummary.appName}.`
                        : `No active ${scopeFilterLabel.toLowerCase()} items inject tokens into ${activeSummary.appName}.`}
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => (
                    <tr key={item.id}>
                      <td data-label="Item" style={{ fontWeight: 550 }}>
                        {item.label}
                      </td>
                      <td data-label="Category">
                        <span className="badge badge-neutral">{item.category}</span>
                      </td>
                      <td data-label="Scope">
                        <ScopeBadge tier={item.scopeTier} />
                      </td>
                      <td data-label="Always" className="mono">
                        {item.alwaysTokens > 0 ? (
                          <button
                            type="button"
                            className="token-pill-btn"
                            title="Inspect exact always-injected payload"
                            onClick={() =>
                              onInspectToken(`${item.label} (Always-Injected)`, item.measurement)
                            }
                          >
                            {item.alwaysTokens.toLocaleString()}
                          </button>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td data-label="On-Demand" className="mono">
                        {item.onDemandTokens > 0 && item.onDemandMeasurement ? (
                          <button
                            type="button"
                            className="token-pill-btn"
                            title="Inspect exact on-demand payload"
                            onClick={() =>
                              onInspectToken(
                                `${item.label} (On-Demand)`,
                                item.onDemandMeasurement!,
                              )
                            }
                          >
                            {item.onDemandTokens.toLocaleString()}
                          </button>
                        ) : item.onDemandTokens > 0 ? (
                          <button
                            type="button"
                            className="token-pill-btn"
                            title="Inspect exact on-demand payload"
                            onClick={() =>
                              onInspectToken(`${item.label} (On-Demand)`, item.measurement)
                            }
                          >
                            {item.onDemandTokens.toLocaleString()}
                          </button>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td data-label="SHA-256" className="mono">
                        {item.measurement.sha256.slice(0, 12)}
                      </td>
                      <td data-label="Verify">
                        <button
                          type="button"
                          className="btn btn-outlined btn-sm"
                          aria-label={`Inspect ${item.label}`}
                          onClick={() => onInspectToken(item.label, item.measurement)}
                        >
                          <Eye size={13} aria-hidden="true" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
