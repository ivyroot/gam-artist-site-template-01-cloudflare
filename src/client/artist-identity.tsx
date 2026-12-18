import React, { useEffect, useState } from 'react';
import { artistNameLimit, short, type Catalog } from '../shared/model';

export function nameChange(draft: string, current: string) {
  const name = draft.trim();
  const bytes = new TextEncoder().encode(name).length;
  return { name, bytes, valid: !!name && name !== current && bytes <= artistNameLimit };
}

function ArtistWallet({ address }: { address: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus('idle'), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  return (
    <span>
      Artist wallet ·{' '}
      <button
        type="button"
        className="copy-address"
        title="Copy full wallet address"
        aria-label={`Copy artist wallet address ${address}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(address);
            setStatus('copied');
          } catch {
            setStatus('failed');
          }
        }}
      >
        {short(address)}
      </button>
      <span role="status">
        {status === 'copied' && ' Copied!'}
        {status === 'failed' && (
          <>
            {' '}
            Copy manually: <span className="manual-address">{address}</span>
          </>
        )}
      </span>
    </span>
  );
}

export function ArtistIdentity({
  data,
  busy,
  retry,
  save,
  verified,
}: {
  data: Catalog;
  busy: boolean;
  retry: () => void;
  save: (name: string, confirmed: () => void) => void;
  verified: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const current = data.artistName ?? '';
  const unavailable = data.artistNameUnavailable;
  const change = nameChange(draft ?? '', current);
  const over = change.bytes > artistNameLimit;
  const locked = busy || data.braked !== false || unavailable;
  useEffect(() => {
    if (pending && !unavailable && pending === current) {
      setPending(null);
      verified();
    }
  }, [pending, current, unavailable, verified]);

  return (
    <section className="setup-card identity" aria-labelledby="identity-heading">
      <h2 id="identity-heading">Artist Name</h2>
      <p>
        Your Artist Name is shared across all websites registered to this wallet on this contract.
        Each website keeps its own title.
      </p>
      <div className="identity-current">
        {unavailable ? (
          <span role="status">Couldn’t read your onchain Artist Name.</span>
        ) : current ? (
          <>
            <bdi className="identity-name">{current}</bdi>
            <span>
              Artist Name set
              {data.artistNameUpdatedAt && (
                <>
                  {' '}
                  <time dateTime={data.artistNameUpdatedAt}>
                    {new Date(data.artistNameUpdatedAt).toLocaleDateString('en-US', {
                      dateStyle: 'long',
                    })}
                  </time>
                </>
              )}
            </span>
          </>
        ) : (
          <span>No Artist Name registered yet.</span>
        )}
        <ArtistWallet key={data.config.artist} address={data.config.artist} />
      </div>
      {pending && (
        <p role="status">
          Transaction confirmed. Waiting to verify <bdi>{pending}</bdi> onchain. You don’t need to
          submit again.
        </p>
      )}
      {(unavailable || pending) && (
        <button type="button" disabled={busy} onClick={retry}>
          Check again
        </button>
      )}
      {draft !== null ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (locked || !change.valid) return;
            save(change.name, () => {
              setPending(change.name);
              setDraft(null);
            });
          }}
        >
          <label>
            New Artist Name
            <input
              autoFocus
              value={draft}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
              aria-invalid={over}
              aria-describedby="name-bytes name-fee"
            />
          </label>
          <div id="name-bytes" role="status" className={over ? 'over-limit' : ''}>
            {change.bytes} / {artistNameLimit} UTF-8 bytes
            {over && ' · Shorten your Artist Name to continue.'}
          </div>
          <p id="name-fee">Changing your Artist Name requires wallet approval and a network fee.</p>
          <div className="identity-actions">
            <button className="primary" disabled={locked || !change.valid}>
              Save changes in wallet ↗
            </button>
            <button type="button" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        !unavailable &&
        !pending &&
        data.braked !== true && (
          <button type="button" disabled={locked} onClick={() => setDraft(current)}>
            {current ? 'Edit Artist Name' : 'Set Artist Name'}
          </button>
        )
      )}
    </section>
  );
}
