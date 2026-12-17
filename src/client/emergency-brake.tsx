import React, { useRef, useState } from 'react';
import type { Catalog } from '../shared/model';

export const saleStatus = (braked: Catalog['braked']) =>
  braked === true
    ? 'Emergency Brake confirmed. This artist address is permanently retired. Existing licenses, reviews and downloads remain available.'
    : braked === false
      ? 'Emergency Brake is off.'
      : 'Emergency Brake status unavailable. Publishing and checkout are disabled until the site can verify the contract.';

const phrase = 'confirm end account';
export const canRetire = (confirmation: string, busy: boolean) => !busy && confirmation === phrase;

export function EmergencyBrake({
  data,
  busy,
  activate,
}: {
  data: Catalog;
  busy: boolean;
  activate: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState('');
  const { artist, contract, chainId } = data.config;
  return (
    <section className="setup-card emergency" aria-labelledby="brake-heading">
      <h2 id="brake-heading">Emergency Brake</h2>
      <p role="status">{saleStatus(data.braked)}</p>
      {data.braked !== true && (
        <>
          <div className="brake-warning" id="brake-warning">
            <span aria-hidden="true">⚠</span>
            <p>
              <strong>For emergencies only.</strong> Use the Emergency Brake only if your artist
              wallet’s private key or seed phrase has been compromised. This permanently retires the
              artist address on this contract and stops new sales on every website registered to
              that address.
            </p>
          </div>
          <button
            aria-describedby="brake-warning"
            type="button"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => {
              setConfirmation('');
              dialog.current?.showModal();
            }}
          >
            Retire artist address…
          </button>
          <dialog
            className="retirement"
            ref={dialog}
            aria-labelledby="retirement-title"
            aria-describedby="retirement-warning"
            onClose={() => setConfirmation('')}
          >
            <h3 id="retirement-title" tabIndex={-1}>
              Permanently retire this artist address?
            </h3>
            <p id="retirement-warning">
              <strong>
                This is irreversible. Nobody can reactivate this address on this GAM contract.
              </strong>{' '}
              Once confirmed, the Emergency Brake stops new sales across every website for this
              artist.
            </p>
            <dl>
              <dt>Artist</dt>
              <dd>{artist}</dd>
              <dt>Contract</dt>
              <dd>{contract}</dd>
              <dt>Chain</dt>
              <dd>{chainId}</dd>
            </dl>
            <p>
              Your on-chain name, website URLs, listings, collections and collection membership
              freeze forever. To pause sales temporarily, turn off sales on individual works or
              collections instead.
            </p>
            <p>
              Earlier changes and purchases stand. Buyers keep their licenses and review rights.
              Keep hosting their downloads. Licenses cannot move to a new artist address. You can
              still buy from other artists.
            </p>
            <p>
              Check the sender in your wallet. Approve only <code>emergency_brake</code> with
              <code> Unit</code> and 0 tez. Network fees apply.
            </p>
            <label>
              Type <strong>{phrase}</strong> exactly to continue
              <input
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <div className="retirement-actions">
              <button type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button
                className="retire"
                type="button"
                disabled={!canRetire(confirmation, busy)}
                onClick={() => {
                  if (!dialog.current?.open || !canRetire(confirmation, busy)) return;
                  dialog.current.close();
                  activate();
                }}
              >
                Permanently retire in wallet ↗
              </button>
            </div>
          </dialog>
        </>
      )}
    </section>
  );
}
