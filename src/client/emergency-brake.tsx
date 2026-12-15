import React, { useState } from 'react';
import type { Catalog } from '../shared/model';

export const saleStatus = (braked: Catalog['braked']) =>
  braked === true
    ? 'Emergency Brake confirmed. This artist address is permanently retired. Existing licenses, reviews and downloads remain available.'
    : braked === false
      ? 'Emergency Brake is off.'
      : 'Emergency Brake status unavailable. Publishing and checkout are disabled until the site can verify the contract.';

export function EmergencyBrake({
  data,
  busy,
  activate,
}: {
  data: Catalog;
  busy: boolean;
  activate: () => void;
}) {
  const [confirmation, setConfirmation] = useState('');
  const { artist, contract, chainId } = data.config;
  return (
    <section className="setup-card emergency" aria-labelledby="brake-heading">
      <h2 id="brake-heading">Emergency Brake</h2>
      <p role="status">{saleStatus(data.braked)}</p>
      {data.braked !== true && (
        <details
          onToggle={(e) => {
            if (!e.currentTarget.open) setConfirmation('');
          }}
        >
          <summary>Permanently retire this artist address</summary>
          <p>
            Artist <code>{artist}</code>
            <br />
            GAM <code>{contract}</code> on <code>{chainId}</code>
          </p>
          <p>
            This stops all new sales across every website for this address. It freezes the artist
            name, website URLs, listings, collections and membership forever. Nobody can undo this
            or move licenses to a new address. Earlier changes and purchases stand.
          </p>
          <p>
            Buyers keep their licenses, downloads and review rights. You can still buy from other
            artists. Anyone controlling this wallet can activate the brake, even with a stolen key.
          </p>
          <label>
            Type RETIRE to confirm permanent shutdown
            <input
              autoComplete="off"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy || confirmation !== 'RETIRE'}
            onClick={() => {
              setConfirmation('');
              activate();
            }}
          >
            Activate permanent Emergency Brake in wallet ↗
          </button>
        </details>
      )}
    </section>
  );
}
