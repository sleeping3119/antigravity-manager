import React, { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import type { TransactionRecord } from '../../core/types';
import type { ActionOutcome } from '../api';
import { ModalDialog } from '../components/ModalDialog';

interface BackupsViewProps {
  transactions: TransactionRecord[];
  busy: boolean;
  onRollback: (txId: string) => Promise<ActionOutcome>;
}

export function BackupsView({ transactions, busy, onRollback }: BackupsViewProps) {
  const [confirmTx, setConfirmTx] = useState<TransactionRecord | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  return (
    <div className="page-stack">
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Safe Write Snapshots &amp; Rollback</h2>
            <p className="card-subtitle">
              Every configuration edit, skill move, disable, or deletion automatically creates an
              atomic pre-change backup in <span className="mono">~/.ai-env-manager/backups/</span>
            </p>
          </div>
        </div>

        {transactions.length === 0 ? (
          <div className="empty-state">
            <History size={28} aria-hidden="true" style={{ opacity: 0.5, marginBottom: 8 }} />
            <div>No transactions recorded yet. Any change you make will appear here with rollback.</div>
          </div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Backup history">
            <table className="data-table">
              <caption>Transaction backups and rollback history</caption>
              <thead>
                <tr>
                  <th scope="col">Timestamp</th>
                  <th scope="col">Operation</th>
                  <th scope="col">Affected Files / Directories</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td data-label="Timestamp" className="mono">
                      {new Date(tx.timestamp).toLocaleString()}
                    </td>
                    <td data-label="Operation">
                      <div style={{ fontWeight: 600 }}>{tx.description}</div>
                      <div className="chip-row" style={{ marginTop: 4 }}>
                        <span className="badge badge-neutral">{tx.operation}</span>
                        {tx.rolledBack ? (
                          <span className="badge badge-shared">Rolled Back</span>
                        ) : null}
                      </div>
                    </td>
                    <td data-label="Affected">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {tx.entries.map((entry, idx) => (
                          <div key={idx} className="path-text">
                            [{entry.kind}] {entry.targetPath}{' '}
                            {entry.existedBefore ? '(modified/backed up)' : '(created)'}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td data-label="Action">
                      <button
                        type="button"
                        className="btn btn-outlined btn-sm"
                        disabled={busy}
                        onClick={() => {
                          setDialogError(null);
                          setConfirmTx(tx);
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        <span>Rollback</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ModalDialog
        open={Boolean(confirmTx)}
        title="Confirm Rollback"
        error={dialogError}
        onClose={() => {
          setConfirmTx(null);
          setDialogError(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outlined"
              autoFocus
              onClick={() => {
                setConfirmTx(null);
                setDialogError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !confirmTx}
              onClick={async () => {
                if (!confirmTx) return;
                setDialogError(null);
                const res = await onRollback(confirmTx.id);
                if (res.ok) {
                  setConfirmTx(null);
                } else {
                  setDialogError(res.error ?? 'Rollback failed.');
                }
              }}
            >
              Restore Snapshot
            </button>
          </>
        }
      >
        {confirmTx ? (
          <>
            <p style={{ margin: 0 }}>
              Restore all files affected by <strong>{confirmTx.description}</strong> to their exact
              state before that transaction?
            </p>
            <p className="field-hint" style={{ margin: 0 }}>
              The rollback itself is also snapshotted so you can undo it if needed.
            </p>
          </>
        ) : null}
      </ModalDialog>
    </div>
  );
}
