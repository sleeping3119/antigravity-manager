import React from 'react';
import { FolderOpen } from 'lucide-react';
import type { TokenMeasurement } from '../../core/types';
import { ModalDialog } from './ModalDialog';

interface TokenPayloadDialogProps {
  open: boolean;
  title: string;
  measurement: TokenMeasurement | null;
  onClose: () => void;
  onRevealPath?: (filePath: string) => void;
}

export function TokenPayloadDialog({
  open,
  title,
  measurement,
  onClose,
  onRevealPath,
}: TokenPayloadDialogProps) {
  return (
    <ModalDialog
      open={open && Boolean(measurement)}
      title={`Token Verification: ${title}`}
      wide
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      }
    >
      {measurement ? (
        <>
          <div className="grid-4">
            <div className="card-elevated">
              <div className="metric-label">Exact Tokens ({measurement.tokenizer})</div>
              <div className="metric-big">{measurement.tokens.toLocaleString()}</div>
            </div>
            <div className="card-elevated">
              <div className="metric-label">UTF-8 Size</div>
              <div className="metric-big">{measurement.bytes.toLocaleString()} B</div>
            </div>
            <div className="card-elevated">
              <div className="metric-label">Characters / Lines</div>
              <div className="metric-big">
                {measurement.chars.toLocaleString()} / {measurement.lines.toLocaleString()}
              </div>
            </div>
            <div className="card-elevated">
              <div className="metric-label">Injection Basis</div>
              <div style={{ fontWeight: 600, marginTop: 6 }}>{measurement.basis}</div>
            </div>
          </div>

          <div className="field">
            <label>SHA-256 Digest (Exact Tokenized Payload)</label>
            <div className="path-text">{measurement.sha256}</div>
          </div>

          {measurement.sourcePaths.length > 0 ? (
            <div className="field">
              <label>Source Path(s) ({measurement.sourcePaths.length})</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {measurement.sourcePaths.slice(0, 8).map((p) => (
                  <div
                    key={p}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                  >
                    <span className="path-text">{p}</span>
                    {onRevealPath ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onRevealPath(p)}
                      >
                        <FolderOpen size={14} aria-hidden="true" />
                        <span>Open</span>
                      </button>
                    ) : null}
                  </div>
                ))}
                {measurement.sourcePaths.length > 8 ? (
                  <span className="field-hint">
                    + {measurement.sourcePaths.length - 8} more files
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="field">
            <label>Exact Tokenized Text</label>
            <pre className="code-block">
              {measurement.exactPayload.length > 16000
                ? `${measurement.exactPayload.slice(0, 16000)}\n\n… [truncated preview at 16,000 chars; full ${measurement.chars.toLocaleString()} chars were tokenized]`
                : measurement.exactPayload || '(empty payload — 0 tokens)'}
            </pre>
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
