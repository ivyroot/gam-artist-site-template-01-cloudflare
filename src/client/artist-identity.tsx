import React, { useEffect, useState } from 'react';
import { artistNameLimit, short, type Catalog } from '../shared/model';

export function nameChange(draft: string, current: string) {
  const name = draft.trim();
  const bytes = new TextEncoder().encode(name).length;
  return { name, bytes, valid: !!name && name !== current && bytes <= artistNameLimit };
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
          <span role="status">Couldn’t read your on-chain Artist Name.</span>
        ) : current ? (
          <>
            <bdi className="identity-name">{current}</bdi>
            <span className="identity-registered">
              ✓ Artist Name set on-chain
              {data.artistNameUpdatedAt && (
                <>
                  {' · '}
                  <time dateTime={data.artistNameUpdatedAt}>
                    {new Date(data.artistNameUpdatedAt).toLocaleDateString('en-US', {
                      dateStyle: 'long',
                      timeZone: 'UTC',
                    })}
                  </time>
                </>
              )}
            </span>
          </>
        ) : (
          <span>No Artist Name registered yet.</span>
        )}
        <span>
          Artist wallet · <span title={data.config.artist}>{short(data.config.artist)}</span>
        </span>
      </div>
      {pending && (
        <p role="status">
          Transaction confirmed. Waiting to verify <bdi>{pending}</bdi> on-chain. You don’t need to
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
