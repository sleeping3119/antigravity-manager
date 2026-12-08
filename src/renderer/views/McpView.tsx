import React, { useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  FolderOpen,
  Info,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  AppId,
  EnvironmentSnapshot,
  McpCachedTool,
  McpServerItem,
  TokenMeasurement,
} from '../../core/types';
import type { McpServerUpsertInput } from '../../core/operations';
import { AppChips, buildToolLabelMap, ScopeBadge } from '../components/ScopeBadge';
import { ModalDialog } from '../components/ModalDialog';
import type { ActionOutcome } from '../api';

interface McpViewProps {
  snapshot: EnvironmentSnapshot;
  busy: boolean;
  onToggleMcp: (ecosystem: 'antigravity' | 'gemini', name: string, enabled: boolean) => Promise<ActionOutcome>;
  onUpsertMcp: (ecosystem: 'antigravity' | 'gemini', input: McpServerUpsertInput) => Promise<ActionOutcome>;
  onRemoveMcp: (ecosystem: 'antigravity' | 'gemini', name: string) => Promise<ActionOutcome>;
  onCopyMcp: (fromEcosystem: 'antigravity' | 'gemini', name: string) => Promise<ActionOutcome>;
  onTogglePluginOrExt: (
    ecosystem: 'antigravity-plugin' | 'gemini-extension',
    name: string,
    enabled: boolean,
  ) => Promise<ActionOutcome>;
  onInspectToken: (title: string, m: TokenMeasurement) => void;
  onRevealPath: (p: string) => void;
}

function kvTextToRecord(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function recordToKvText(obj: unknown): string {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '';
  return Object.entries(obj as Record<string, unknown>)
    .map(([k, v]) => `${k}=${String(v ?? '')}`)
    .join('\n');
}

function getPrimaryMcpCache(server: McpServerItem): {
  appId?: AppId;
  cache?: TokenMeasurement;
  tools: McpCachedTool[];
} {
  const preferredOrder: AppId[] = ['antigravity-cli', 'antigravity-app', 'antigravity-ide'];
  const allAppIds = Array.from(
    new Set([
      ...preferredOrder,
      ...(Object.keys(server.cachedSchemaTokensByApp) as AppId[]),
      ...(Object.keys(server.cachedToolsByApp) as AppId[]),
    ]),
  );
  for (const appId of allAppIds) {
    const cache = server.cachedSchemaTokensByApp[appId];
    const tools = server.cachedToolsByApp[appId];
    if (cache || (tools && tools.length > 0)) {
      return { appId, cache, tools: tools ?? [] };
    }
  }
  return { tools: [] };
}

export function McpView({
  snapshot,
  busy,
  onToggleMcp,
  onUpsertMcp,
  onRemoveMcp,
  onCopyMcp,
  onTogglePluginOrExt,
  onInspectToken,
  onRevealPath,
}: McpViewProps) {
  const [query, setQuery] = useState('');
  const [ecoFilter, setEcoFilter] = useState<'all' | 'antigravity' | 'gemini' | 'legacy'>('all');

  // Add/Edit Dialog state
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formEco, setFormEco] = useState<'antigravity' | 'gemini'>('antigravity');
  const [formName, setFormName] = useState('');
  const [formEditingExisting, setFormEditingExisting] = useState(false);
  const [formTransport, setFormTransport] = useState<'stdio' | 'http' | 'sse'>('stdio');
  const [formCommand, setFormCommand] = useState('');
  const [formArgs, setFormArgs] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formCwd, setFormCwd] = useState('');
  const [formEnvText, setFormEnvText] = useState('');
  const [formHeadersText, setFormHeadersText] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);

  const [deletingMcp, setDeletingMcp] = useState<McpServerItem | null>(null);
  const [inspectingTools, setInspectingTools] = useState<McpServerItem | null>(null);
  const toolLabels = useMemo(() => buildToolLabelMap(snapshot.tools), [snapshot.tools]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.mcpServers.filter((s) => {
      if (ecoFilter === 'antigravity' && s.ecosystem !== 'antigravity') return false;
      if (ecoFilter === 'gemini' && s.ecosystem !== 'gemini') return false;
      if (ecoFilter === 'legacy' && s.ecosystem !== 'legacy-antigravity-ide') return false;
      if (ecoFilter === 'all' && s.ecosystem === 'legacy-antigravity-ide') return false;
      if (q) {
        const hay = `${s.name} ${s.command ?? ''} ${s.url ?? ''} ${s.scopeLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.mcpServers, query, ecoFilter]);

  const legacyCount = snapshot.mcpServers.filter(
    (s) => s.ecosystem === 'legacy-antigravity-ide',
  ).length;

  const openCreate = (eco: 'antigravity' | 'gemini') => {
    setDialogError(null);
    setFormEco(eco);
    setFormName('');
    setFormEditingExisting(false);
    setFormTransport('stdio');
    setFormCommand('');
    setFormArgs('');
    setFormUrl('');
    setFormCwd('');
    setFormEnvText('');
    setFormHeadersText('');
    setFormEnabled(true);
    setFormOpen(true);
  };

  const openEdit = (server: McpServerItem) => {
    if (server.ecosystem === 'legacy-antigravity-ide') return;
    setDialogError(null);
    setFormEco(server.ecosystem);
    setFormName(server.name);
    setFormEditingExisting(true);
    setFormTransport(server.transport === 'unknown' ? 'stdio' : server.transport);
    setFormCommand(server.command ?? '');
    setFormArgs((server.args ?? []).join('\n'));
    setFormUrl(server.url ?? '');
    setFormCwd(server.cwd ?? '');
    setFormEnvText(recordToKvText(server.rawConfig.env));
    setFormHeadersText(recordToKvText(server.rawConfig.headers));
    setFormEnabled(server.enabled);
    setFormOpen(true);
  };

  return (
    <div className="page-stack">
      <div className="banner">
        <Info size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <div style={{ fontWeight: 600 }}>No Global MCP Config File Exists Across Suites</div>
          <div className="field-hint">
            Antigravity (App, IDE, CLI) reads{' '}
            <span className="mono">~/.gemini/config/mcp_config.json</span> (Streamable HTTP{' '}
            <span className="mono">serverUrl</span>/<span className="mono">url</span> +{' '}
            <span className="mono">disabled: true</span>), whereas Gemini CLI reads{' '}
            <span className="mono">~/.gemini/settings.json</span> (
            <span className="mono">mcpServers</span> + <span className="mono">mcp.excluded</span>,{' '}
            <span className="mono">httpUrl</span> for Streamable HTTP). Use{' '}
            <strong>Copy &amp; Convert</strong> to mirror compatible servers safely across suites.
          </div>
        </div>
      </div>

      {/* Filter & Actions */}
      <div className="card">
        <div className="filter-bar">
          <div className="filter-group" role="group" aria-label="Filter MCP ecosystem">
            <button
              type="button"
              className="chip-filter"
              aria-pressed={ecoFilter === 'all'}
              onClick={() => setEcoFilter('all')}
            >
              Active Ecosystems
            </button>
            <button
              type="button"
              className="chip-filter"
              aria-pressed={ecoFilter === 'antigravity'}
              onClick={() => setEcoFilter('antigravity')}
            >
              Antigravity Suite
            </button>
            <button
              type="button"
              className="chip-filter"
              aria-pressed={ecoFilter === 'gemini'}
              onClick={() => setEcoFilter('gemini')}
            >
              Gemini
            </button>
            {legacyCount > 0 ? (
              <button
                type="button"
                className="chip-filter"
                aria-pressed={ecoFilter === 'legacy'}
                onClick={() => setEcoFilter('legacy')}
              >
                Stale Legacy ({legacyCount})
              </button>
            ) : null}
          </div>

          <div className="filter-group">
            <div className="search-box">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="input"
                placeholder="Search MCP servers..."
                aria-label="Search MCP servers"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openCreate('antigravity')}
            >
              <Plus size={15} aria-hidden="true" />
              <span>Add Antigravity MCP</span>
            </button>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => openCreate('gemini')}
            >
              <Plus size={15} aria-hidden="true" />
              <span>Add Gemini MCP</span>
            </button>
          </div>
        </div>
      </div>

      {/* MCP Servers Table */}
      <div className="table-wrapper" tabIndex={0} role="region" aria-label="MCP servers">
        <table className="data-table">
          <caption>Configured MCP servers across Antigravity and Gemini</caption>
          <thead>
            <tr>
              <th scope="col">Server</th>
              <th scope="col">Ecosystem</th>
              <th scope="col">Transport &amp; Endpoint</th>
              <th scope="col">Cached Schemas</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="empty-state">
                  No MCP servers found for the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((server) => {
                const { cache: bestCache, tools: toolList } = getPrimaryMcpCache(server);

                return (
                  <tr key={server.id}>
                    <td data-label="Server">
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{server.name}</span>
                        {server.enabled ? (
                          <span className="badge badge-global">Enabled</span>
                        ) : (
                          <span className="badge badge-neutral">Disabled</span>
                        )}
                      </div>
                      <div className="path-text" style={{ marginTop: 3 }}>
                        {server.configPath}
                      </div>
                      {server.disabledReason ? (
                        <div className="field-hint" style={{ marginTop: 3 }}>
                          {server.disabledReason}
                        </div>
                      ) : null}
                      {server.envKeys.length > 0 ? (
                        <div className="field-hint" style={{ marginTop: 3 }}>
                          Env keys (masked): <span className="mono">{server.envKeys.join(', ')}</span>
                        </div>
                      ) : null}
                    </td>

                    <td data-label="Ecosystem">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <ScopeBadge tier={server.scopeTier} />
                        <AppChips apps={server.activeInApps} muted={!server.enabled} toolLabels={toolLabels} />
                      </div>
                    </td>

                    <td data-label="Transport" className="cell-constrain">
                      <div className="badge badge-neutral" style={{ marginBottom: 4 }}>
                        {server.transport.toUpperCase()}
                      </div>
                      <div className="path-text">
                        {server.transport === 'stdio'
                          ? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')
                          : server.url ?? '—'}
                      </div>
                    </td>

                    <td data-label="Cached Schemas">
                      {bestCache ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }}>
                          <button
                            type="button"
                            className="token-pill-btn"
                            onClick={() =>
                              onInspectToken(`MCP Cache: ${server.name}`, bestCache)
                            }
                          >
                            {bestCache.tokens.toLocaleString()} lazy tokens
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setInspectingTools(server)}
                          >
                            <Wrench size={13} aria-hidden="true" />
                            <span>{toolList.length} cached tools</span>
                          </button>
                        </div>
                      ) : (
                        <span className="field-hint">
                          {server.ecosystem === 'gemini'
                            ? 'Runtime discovery (no static disk cache)'
                            : 'No local schema cache yet'}
                        </span>
                      )}
                    </td>

                    <td data-label="Actions">
                      <div className="chip-row">
                        {server.writable && server.ecosystem !== 'legacy-antigravity-ide' ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-outlined btn-sm"
                              disabled={busy}
                              onClick={() =>
                                onToggleMcp(server.ecosystem as 'antigravity' | 'gemini', server.name, !server.enabled)
                              }
                            >
                              {server.enabled ? (
                                <>
                                  <PauseCircle size={14} aria-hidden="true" />
                                  <span>Disable</span>
                                </>
                              ) : (
                                <>
                                  <PlayCircle size={14} aria-hidden="true" />
                                  <span>Enable</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busy}
                              onClick={() =>
                                onCopyMcp(server.ecosystem as 'antigravity' | 'gemini', server.name)
                              }
                              title={`Copy and convert to ${server.ecosystem === 'antigravity' ? 'Gemini' : 'Antigravity'}`}
                            >
                              <Copy size={14} aria-hidden="true" />
                              <span>
                                Copy to {server.ecosystem === 'antigravity' ? 'Gemini' : 'Antigravity'}
                              </span>
                            </button>

                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busy}
                              onClick={() => openEdit(server)}
                              title="Edit server"
                              aria-label={`Edit MCP server ${server.name}`}
                            >
                              <Edit3 size={14} aria-hidden="true" />
                            </button>

                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busy}
                              onClick={() => {
                                setDialogError(null);
                                setDeletingMcp(server);
                              }}
                              title="Remove server"
                              aria-label={`Remove MCP server ${server.name}`}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </>
                        ) : null}

                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onRevealPath(server.configPath)}
                          title="Reveal config file"
                          aria-label={`Reveal config file for ${server.name}`}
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

      {/* Plugins & Extensions Section */}
      <section className="card" aria-label="Plugins and extensions">
        <div className="card-header">
          <div>
            <h2 className="card-title">Installed Plugins &amp; Extensions</h2>
            <p className="card-subtitle">
              Antigravity plugins (<span className="mono">~/.gemini/config/plugins/</span>) and
              Gemini extensions (<span className="mono">~/.gemini/extensions/</span>)
            </p>
          </div>
        </div>
        {snapshot.pluginsAndExtensions.length === 0 ? (
          <p className="field-hint" style={{ margin: 0 }}>
            No plugins or extensions detected.
          </p>
        ) : (
          <div className="grid-3">
            {snapshot.pluginsAndExtensions.map((item) => (
              <div key={item.id} className="card-elevated">
                <div className="card-header">
                  <div>
                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                    <div className="field-hint">
                      {item.ecosystem === 'antigravity-plugin'
                        ? 'Antigravity Plugin'
                        : 'Gemini Extension'}
                      {item.version ? ` · v${item.version}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={item.enabled ? 'btn btn-tonal btn-sm' : 'btn btn-outlined btn-sm'}
                    disabled={busy}
                    onClick={() =>
                      onTogglePluginOrExt(item.ecosystem, item.name, !item.enabled)
                    }
                  >
                    {item.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
                <div className="chip-row">
                  <span className="badge badge-neutral">{item.skillsCount} skills</span>
                  <span className="badge badge-neutral">{item.mcpServers.length} MCPs</span>
                  <span className="badge badge-neutral">{item.contextFiles.length} context files</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Add/Edit MCP Dialog */}
      <ModalDialog
        open={formOpen}
        title={`${formEditingExisting ? 'Edit' : 'Add'} ${formEco === 'antigravity' ? 'Antigravity' : 'Gemini'} MCP Server`}
        wide
        closedBy="closerequest"
        error={dialogError}
        onClose={() => {
          setFormOpen(false);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setFormOpen(false);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !formName.trim()}
              onClick={async () => {
                setDialogError(null);
                const res = await onUpsertMcp(formEco, {
                  name: formName.trim(),
                  transport: formTransport,
                  command: formTransport === 'stdio' ? formCommand.trim() : undefined,
                  args:
                    formTransport === 'stdio'
                      ? formArgs
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                      : undefined,
                  cwd: formTransport === 'stdio' && formCwd.trim() ? formCwd.trim() : undefined,
                  url: formTransport !== 'stdio' ? formUrl.trim() : undefined,
                  env: formTransport === 'stdio' ? kvTextToRecord(formEnvText) : undefined,
                  headers: formTransport !== 'stdio' ? kvTextToRecord(formHeadersText) : undefined,
                  enabled: formEnabled,
                });
                if (res.ok) {
                  setFormOpen(false);
                } else {
                  setDialogError(res.error ?? 'Failed to save MCP server.');
                }
              }}
            >
              Save Server
            </button>
          </>
        }
      >
        <div className="grid-2">
          <div className="field">
            <label htmlFor="mcp-name">Server Name</label>
            <input
              id="mcp-name"
              className="input"
              disabled={formEditingExisting}
              placeholder="e.g. github-mcp"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="mcp-transport">Transport</label>
            <select
              id="mcp-transport"
              className="select"
              value={formTransport}
              onChange={(e) => setFormTransport(e.target.value as 'stdio' | 'http' | 'sse')}
            >
              <option value="stdio">stdio (local command)</option>
              <option value="http">Streamable HTTP</option>
              {formEco === 'gemini' ? <option value="sse">SSE (Gemini legacy)</option> : null}
            </select>
          </div>
        </div>

        {formTransport === 'stdio' ? (
          <>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="mcp-cmd">Command</label>
                <input
                  id="mcp-cmd"
                  className="input"
                  placeholder="e.g. npx or node"
                  value={formCommand}
                  onChange={(e) => setFormCommand(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="mcp-cwd">Working Directory (optional)</label>
                <input
                  id="mcp-cwd"
                  className="input"
                  value={formCwd}
                  onChange={(e) => setFormCwd(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="mcp-args">Arguments (one per line)</label>
              <textarea
                id="mcp-args"
                className="textarea mono"
                rows={3}
                value={formArgs}
                onChange={(e) => setFormArgs(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="mcp-env">
                Environment Variables (KEY=value per line; leave •••••••• to keep existing secret)
              </label>
              <textarea
                id="mcp-env"
                className="textarea mono"
                rows={3}
                value={formEnvText}
                onChange={(e) => setFormEnvText(e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="mcp-url">Server URL (http:// or https://)</label>
              <input
                id="mcp-url"
                className="input"
                placeholder="https://example.com/mcp"
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="mcp-headers">
                HTTP Headers (Header-Name=value per line; leave •••••••• to keep existing)
              </label>
              <textarea
                id="mcp-headers"
                className="textarea mono"
                rows={3}
                value={formHeadersText}
                onChange={(e) => setFormHeadersText(e.target.value)}
              />
            </div>
          </>
        )}

        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={formEnabled}
            onChange={(e) => setFormEnabled(e.target.checked)}
          />
          <span>Enabled</span>
        </label>
      </ModalDialog>

      {/* Cached Tools Dialog */}
      <ModalDialog
        open={Boolean(inspectingTools)}
        title={`Cached MCP Tools: ${inspectingTools?.name ?? ''}`}
        wide
        onClose={() => setInspectingTools(null)}
        footer={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setInspectingTools(null)}
          >
            Close
          </button>
        }
      >
        {inspectingTools ? (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Cached MCP tools">
            <table className="data-table">
              <caption>Cached tool schemas for {inspectingTools.name}</caption>
              <thead>
                <tr>
                  <th scope="col">Tool</th>
                  <th scope="col">Description</th>
                  <th scope="col">Tokens</th>
                </tr>
              </thead>
              <tbody>
                {getPrimaryMcpCache(inspectingTools).tools.map((tool) => (
                  <tr key={tool.name}>
                    <td data-label="Tool" className="mono">
                      {tool.name}
                    </td>
                    <td data-label="Description">{tool.description || '—'}</td>
                    <td data-label="Tokens" className="mono">
                      {tool.tokens.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </ModalDialog>

      {/* Delete MCP Confirm */}
      <ModalDialog
        open={Boolean(deletingMcp)}
        title={`Remove MCP Server "${deletingMcp?.name ?? ''}"?`}
        error={dialogError}
        onClose={() => {
          setDeletingMcp(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              autoFocus
              onClick={() => {
                setDeletingMcp(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy || !deletingMcp}
              onClick={async () => {
                if (!deletingMcp || deletingMcp.ecosystem === 'legacy-antigravity-ide') return;
                setDialogError(null);
                const res = await onRemoveMcp(deletingMcp.ecosystem, deletingMcp.name);
                if (res.ok) {
                  setDeletingMcp(null);
                } else {
                  setDialogError(res.error ?? 'Failed to remove MCP server.');
                }
              }}
            >
              Remove Server
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Removes <span className="mono">{deletingMcp?.name}</span> from{' '}
          <span className="mono">{deletingMcp?.configPath}</span>. A backup snapshot is saved
          automatically for rollback.
        </p>
      </ModalDialog>
    </div>
  );
}
