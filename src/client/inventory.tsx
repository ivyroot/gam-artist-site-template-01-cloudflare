import React, { useEffect, useState } from 'react';
import type { Common } from './main';
import { api, inventoryApi, inventoryRoot, uploadOriginal } from './api';
import { send } from './wallet';
import { EmergencyBrake, saleStatus } from './emergency-brake';
import { emergencyBrake } from '../chain/parameters';
import { PromoLibrary } from './promos';
import { short, tez, mutez, type Kind, type Work } from '../shared/model';
import { ArtistIdentity } from './artist-identity';
import { WebsiteRegistration, type WebsiteRegistrationStatus } from './website-registration';
import { artistPage, artistPages } from '../shared/artist-pages';
const href = (w: Work) => `/${w.kind}/${w.id}`;
function ArtistAccount({
  data,
  busy,
  act,
  reload,
  setNotice,
}: Pick<Common, 'data' | 'busy' | 'act' | 'setNotice'> & { reload: () => Promise<void> }) {
  return (
    <div className="artist-account">
      <ArtistIdentity
        data={data}
        busy={busy}
        retry={() => act(reload)}
        save={(name, confirmed) =>
          act(async () => {
            setNotice('Preparing the Artist Name change…');
            const r = await api(inventoryApi('prepare/name'), { name });
            const hash = await send(data.config, r.transactions, setNotice, 'publish');
            confirmed();
            setNotice(`Transaction confirmed (${hash}). Checking your onchain Artist Name…`);
            await reload();
          })
        }
        verified={() => setNotice('Artist Name verified onchain.')}
      />
      <EmergencyBrake
        key={JSON.stringify([data.config.chainId, data.config.contract, data.config.artist])}
        data={data}
        busy={busy}
        activate={() =>
          act(async () => {
            const hash = await send(data.config, [emergencyBrake()], setNotice, 'brake');
            setNotice(
              `Emergency Brake transaction applied (${hash}). Checking the confirmed marker…`,
            );
            await reload();
            setNotice(`Emergency Brake transaction applied (${hash}).`);
          })
        }
      />
    </div>
  );
}

type InventoryProps = Common & { path: string; reload: () => Promise<void> };

export function Inventory(props: InventoryProps) {
  const { data, user, busy, signIn } = props;
  const { ready, artist } = data.config;
  if (!ready || !artist || user.role !== 'admin' || user.address !== artist) {
    return (
      <section className="page empty">
        <h1>Private page</h1>
        <p>This page is reserved for the artist.</p>
        <button
          className="primary"
          disabled={busy || !ready || !artist}
          onClick={() => signIn('admin')}
        >
          Sign in as artist ↗
        </button>
      </section>
    );
  }
  return <ArtistInventory {...props} />;
}

function ArtistInventory({ path, data, busy, act, reload, setNotice }: InventoryProps) {
  const root = inventoryRoot(path);
  const page = artistPage(path, root)!;
  const suffix = path.slice(root.length);
  const account = page.path === '/account';
  const editing = suffix.startsWith('/edit/');
  const work = editing ? data.works.find((item) => '/edit' + href(item) === suffix) : undefined;
  const [status, setStatus] = useState<{ files: unknown[]; website: WebsiteRegistrationStatus }>();
  const needsStatus = !account && page.path !== '/promo-photos';
  const locked = data.braked !== false;
  const refresh = async () => {
    setStatus(await api(inventoryApi('status')));
    await reload();
  };
  useEffect(() => {
    if (!needsStatus) {
      setStatus(undefined);
      return;
    }
    let cancelled = false;
    api(inventoryApi('status'))
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((error) => {
        if (!cancelled) setNotice(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [needsStatus, data.sync.updated]);
  return (
    <section className="page admin">
      <p className="eyebrow">
        {suffix === '/new-art' || work?.kind === 'listing'
          ? 'BEHIND THE LISTING'
          : 'BEHIND THE WORK'}
      </p>
      <h1>{page.label}</h1>
      <nav className="admin-nav" aria-label="Artist tools">
        {artistPages.map((item) => (
          <a
            key={item.path}
            href={root + item.path}
            aria-current={page === item ? 'page' : undefined}
          >
            {item.label}
          </a>
        ))}
      </nav>
      {account ? (
        <ArtistAccount {...{ data, busy, act, reload, setNotice }} />
      ) : page.path === '/promo-photos' ? (
        <PromoLibrary onChange={reload} />
      ) : (
        <>
          <div className="admin-toolbar">
            <span>
              Artist {short(data.config.artist)} · Website {data.config.websiteId}
            </span>
            <button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const r = await api(inventoryApi('sync'), {});
                  await refresh();
                  setNotice(
                    r.complete
                      ? `Catalog synced through block ${r.level}.`
                      : `Catalog catching up: checkpoint ${r.level}, target ${r.targetLevel}. Run sync again to continue.`,
                  );
                })
              }
            >
              Sync chain ↻
            </button>
          </div>
          <p className="fine" role="status">
            Source: {data.sync.source ?? data.config.catalogSource ?? 'tzkt'} · Checkpoint{' '}
            {data.sync.level}
            {data.sync.targetLevel != null && ` / target ${data.sync.targetLevel}`}
            {data.sync.complete ? ' · Caught up to confirmed history' : ' · Catching up'}
            {data.sync.error && ` · ${data.sync.error}`}
          </p>
          {page.path === '/website' ? (
            <>
              <WebsiteRegistration
                website={status?.website}
                locked={locked}
                syncComplete={Boolean(data.sync.complete)}
                busy={busy}
                origin={data.config.origin}
                websiteId={data.config.websiteId}
                register={() =>
                  act(async () => {
                    const r = await api(inventoryApi('prepare/website'), {
                      websiteId: data.config.websiteId,
                    });
                    await send(data.config, r.transactions, setNotice, 'publish');
                    await api(inventoryApi('sync'), {});
                    await refresh();
                    setNotice(
                      'Website transaction confirmed. Publishing unlocks when confirmed registration is synced.',
                    );
                  })
                }
              />
              <section className="setup-card" aria-labelledby="export-heading">
                <h2 id="export-heading">Website data export</h2>
                <p>
                  Download the last synced catalog and saved drafts. Site configuration and file
                  contents are excluded.
                </p>
                <a className="button" href={root + '/api/export'} download>
                  Download JSON
                </a>
                <details>
                  <summary>GAM website JSON format · version 1</summary>
                  <p>
                    One object contains <code>version</code>, <code>exported_at</code> (UTC),{' '}
                    <code>listings</code>, <code>collections</code>, <code>drafts</code> and{' '}
                    <code>files</code>. The filename includes the website name and UTC date and
                    time.
                  </p>
                  <p>
                    Match drafts to published records by kind and string ID. Collection members are
                    ordered listing IDs. Prices are strings in mutez.
                  </p>
                  <p>
                    Each file has a relative path, original name, content type, size in bytes and
                    hexadecimal MD5. Originals include a listing ID and SHA-256. Preview images
                    include alt text and links to works with gallery positions. A null MD5 means the
                    file was missing from storage.
                  </p>
                </details>
              </section>
            </>
          ) : editing && !work ? (
            <p>
              This item is missing from the synced catalog.{' '}
              <a className="button" href={root}>
                Back to Inventory
              </a>
            </p>
          ) : work || page.path === '/new-art' ? (
            <WorkEditor
              {...{ root, work, data, busy, act, reload, refresh, setNotice, locked }}
              websiteRegistered={Boolean(status?.website.registered)}
              kind={suffix === '/new-art/collection' ? 'collection' : 'listing'}
            />
          ) : (
            <InventoryList root={root} works={data.works} fileCount={status?.files.length} />
          )}
        </>
      )}
    </section>
  );
}

function InventoryList({
  root,
  works,
  fileCount,
}: {
  root: string;
  works: Work[];
  fileCount?: number;
}) {
  return (
    <section>
      <div className="catalog-heading">
        <h2>
          Your catalog <sup>{works.length}</sup>
        </h2>
        <a className="button primary" href={root + '/new-art'}>
          + New listing
        </a>
        <a className="button" href={root + '/new-art/collection'}>
          + New collection
        </a>
      </div>
      {works.length === 0 ? (
        <p>No listings or collections in the synced catalog yet.</p>
      ) : (
        works.map((item) => (
          <a className="catalog-item" href={root + '/edit' + href(item)} key={href(item)}>
            {item.preview ? (
              <img loading="lazy" src={item.preview} alt="" />
            ) : (
              <span className="catalog-placeholder" aria-hidden="true">
                ✳
              </span>
            )}
            <span>
              <strong>{item.title}</strong>
              <small>
                {item.kind} #{item.id} · {item.active ? 'Active' : 'Inactive'}
              </small>
            </span>
            <span>Edit →</span>
          </a>
        ))
      )}
      {!!fileCount && <p className="fine">{fileCount} verified original(s) stored.</p>}
    </section>
  );
}

function WorkEditor({
  root,
  work,
  kind,
  data,
  busy,
  act,
  reload,
  refresh,
  setNotice,
  locked,
  websiteRegistered,
}: Pick<Common, 'data' | 'busy' | 'act' | 'setNotice'> & {
  root: string;
  work?: Work;
  kind: Kind;
  reload: () => Promise<void>;
  refresh: () => Promise<void>;
  locked: boolean;
  websiteRegistered: boolean;
}) {
  const empty: Work = {
    id: '',
    kind,
    title: '',
    description: '',
    item_type: 'Digital art',
    personal_price: '1000000',
    exhibition_price: '5000000',
    website_id: data.config.websiteId,
    active: true,
    members: [],
  };
  const [w, setW] = useState<Work>(work ?? empty),
    [file, setFile] = useState<File | null>(null),
    [progress, setProgress] = useState(0),
    [publishError, setPublishError] = useState(''),
    [publishProgress, setPublishProgress] = useState(''),
    [selectedWork, setSelectedWork] = useState(work ? work.kind + ':' + work.id : null);
  const creationLocked = !work && !websiteRegistered;
  useEffect(() => {
    if (creationLocked || w.id || locked || !data.sync.complete) return;
    let cancelled = false;
    api<{ id: string }>(inventoryApi('next-id'), { kind })
      .then(({ id }) => {
        if (!cancelled) {
          setW((current) => ({ ...current, id }));
          setPublishError('');
        }
      })
      .catch((error) => {
        if (!cancelled) setPublishError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [w.id, kind, creationLocked, locked, data.sync.complete, data.sync.updated]);
  const publicationReady = !locked && data.sync.complete && websiteRegistered;
  const change = (field: keyof Work, value: unknown) => setW((old) => ({ ...old, [field]: value }));
  const links = (
    <div className="editor-links">
      {selectedWork ? (
        <a className="button" href={root}>
          ← Inventory
        </a>
      ) : (
        <>
          <a
            className="button"
            aria-current={kind === 'listing' ? 'page' : undefined}
            href={root + '/new-art'}
          >
            + New listing
          </a>
          <a
            className="button"
            aria-current={kind === 'collection' ? 'page' : undefined}
            href={root + '/new-art/collection'}
          >
            + New collection
          </a>
        </>
      )}
    </div>
  );
  if (creationLocked) {
    return (
      <div className="work-editor">
        {links}
        <section className="editor editor-new editor-preview">
          <div className="section-head">
            <h2>{kind === 'listing' ? 'Create a Listing' : 'New collection'}</h2>
            <span className="eyebrow">LOCKED</span>
          </div>
          <div aria-hidden="true" className="preview-fields">
            <div>Title (required)</div>
            <div>{kind === 'listing' ? 'Type' : 'Short description (up to 300 UTF-8 bytes)'}</div>
          </div>
        </section>
        <a className="button registration-required" href={root + '/website'}>
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <rect x="4" y="10" width="16" height="12" rx="3" />
            <path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2" />
          </svg>
          <span>
            <span className="eyebrow">WEBSITE REGISTRATION</span>
            Before creating {kind}s you need to register this web storefront onchain.
          </span>
          <span aria-hidden="true">→</span>
        </a>
      </div>
    );
  }
  return (
    <div className="work-editor">
      {links}
      <form
        className={`editor${selectedWork ? '' : ' editor-new'}`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setPublishError('');
          setPublishProgress('');
          if (locked) {
            setPublishError(saleStatus(data.braked));
            return;
          }
          if (!w.id) {
            setPublishError('Choose + New listing or + New collection first to assign an ID.');
            return;
          }
          const invalid = Array.from(e.currentTarget.elements).find(
            (field): field is HTMLInputElement | HTMLTextAreaElement =>
              (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
              !field.validity.valid,
          );
          if (invalid) {
            const label = invalid.labels?.[0]?.firstChild?.textContent?.trim() || 'Field';
            setPublishError(`${label}: ${invalid.validationMessage}`);
            invalid.focus();
            invalid.reportValidity();
            return;
          }
          if (!data.sync.complete) {
            setPublishError(
              'Chain history is catching up. Wait for sync to finish before publishing.',
            );
            return;
          }
          if (!websiteRegistered) {
            setPublishError(
              'Register this website and wait for confirmed chain sync before publishing.',
            );
            return;
          }
          if (w.kind === 'listing' && !w.file_hash) {
            setPublishError(
              'Upload and verify your private original first. Choosing a file does not upload it—click “Upload & verify original” before publishing.',
            );
            return;
          }
          act(async () => {
            try {
              setPublishProgress(`Checking your ${w.kind} before opening the wallet…`);
              const r = await api(inventoryApi('prepare/work'), w);
              await send(
                data.config,
                r.transactions,
                (message) => {
                  setPublishProgress(message);
                  setNotice(message);
                },
                'publish',
              );
              await refresh();
              setSelectedWork(`${w.kind}:${w.id}`);
            } catch (error) {
              setPublishProgress('');
              setPublishError(
                error instanceof Error ? error.message : 'Publishing failed. Please retry.',
              );
              throw error;
            }
          });
        }}
      >
        <div className="section-head">
          <h2>
            {selectedWork
              ? w.kind === 'listing'
                ? 'Edit listing'
                : 'Edit collection'
              : w.kind === 'listing'
                ? 'Create a Listing'
                : 'New collection'}
          </h2>
          <span className="eyebrow">{w.kind}</span>
        </div>
        {selectedWork ? (
          <div className="editor-selection" role="status">
            <p>
              Editing{' '}
              <strong>
                {data.works.find((work) => `${work.kind}:${work.id}` === selectedWork)?.title}
              </strong>
              {' · '}
              <a href={`/${selectedWork.replace(':', '/')}`}>
                {w.kind === 'listing' ? 'View Listing Page' : 'View Collection Page'}
              </a>
            </p>
            <p className="fine">
              You are editing a published {w.kind}. Saving updates this {w.kind}. To add another
              listing, choose <a href={root + '/new-art'}>+ New listing</a>.
            </p>
          </div>
        ) : (
          <p className="fine">Create a new {w.kind}. An unused ID is assigned automatically.</p>
        )}
        <p className="record-id">
          <span>
            {selectedWork ? '' : 'Next '}
            {w.kind === 'listing' ? 'Listing' : 'Collection'} ID
          </span>
          <strong>{w.id || 'Assigning ID…'}</strong>
        </p>
        <label>
          Title (required)
          <input required value={w.title} onChange={(e) => change('title', e.target.value)} />
        </label>
        {w.kind === 'listing' && (
          <label>
            Type
            <input value={w.item_type} onChange={(e) => change('item_type', e.target.value)} />
          </label>
        )}
        <label>
          Short description (up to 300 UTF-8 bytes)
          <textarea value={w.description} onChange={(e) => change('description', e.target.value)} />
        </label>
        <label>
          Extended description
          <textarea
            value={w.long_description ?? ''}
            onChange={(e) => change('long_description', e.target.value)}
          />
        </label>
        <div className="two">
          <label>
            Personal Display price · tez
            <input
              key={`p-${w.kind}-${w.id}`}
              defaultValue={tez(w.personal_price)}
              inputMode="decimal"
              onInput={(e) => e.currentTarget.setCustomValidity('')}
              onBlur={(e) => {
                try {
                  change('personal_price', mutez(e.target.value));
                  e.target.setCustomValidity('');
                } catch {
                  e.target.setCustomValidity('Enter a valid tez price.');
                  e.target.reportValidity();
                }
              }}
            />
          </label>
          <label>
            Exhibition Display price · tez
            <input
              key={`c-${w.kind}-${w.id}`}
              defaultValue={tez(w.exhibition_price)}
              inputMode="decimal"
              onInput={(e) => e.currentTarget.setCustomValidity('')}
              onBlur={(e) => {
                try {
                  change('exhibition_price', mutez(e.target.value));
                  e.target.setCustomValidity('');
                } catch {
                  e.target.setCustomValidity('Enter a valid tez price.');
                  e.target.reportValidity();
                }
              }}
            />
          </label>
        </div>
        <p className="fine">
          Zero disables that tier. Existing purchases retain access when you close the sale.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={w.active}
            onChange={(e) => change('active', e.target.checked)}
          />{' '}
          Open for direct purchase
        </label>
        {w.kind === 'listing' ? (
          selectedWork ? (
            <p className="editor-selection">
              <a href={`/download/${w.id}`}>View Listing Download Page</a>
            </p>
          ) : (
            <div className="upload-box">
              <h3>Private original (required)</h3>
              <p>Choose a file, then click Upload &amp; verify original before publishing.</p>
              <p className="fine" role="status">
                {!w.id
                  ? 'Assigning your listing ID. Upload becomes available as soon as it is ready.'
                  : file?.size === 0
                    ? 'This file is empty. Choose a file with content.'
                    : w.file_hash
                      ? 'Original verified. Ready for publication.'
                      : 'No verified original yet. Selecting a file alone does not upload it.'}
              </p>
              <input
                type="file"
                aria-label="Original file for this listing"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                disabled={busy || !w.id || !file || file.size === 0}
                onClick={() =>
                  act(async () => {
                    setPublishError('');
                    try {
                      const r = await uploadOriginal(file!, w.id, setProgress);
                      change('file_hash', r.hash);
                      setNotice(`Original verified: ${r.hash}`);
                      await refresh();
                    } catch (error) {
                      setPublishError(
                        error instanceof Error
                          ? error.message
                          : 'Original upload failed. Please retry.',
                      );
                      throw error;
                    }
                  })
                }
              >
                Upload & verify original ↑
              </button>
              {progress > 0 && <progress max={100} value={progress} aria-label="Upload progress" />}
              {w.file_hash && <code className="hash">{w.file_hash}</code>}
            </div>
          )
        ) : (
          <fieldset>
            <legend>Works in this collection</legend>
            {data.works
              .filter((x) => x.kind === 'listing')
              .map((x) => (
                <label className="check" key={x.id}>
                  <input
                    type="checkbox"
                    checked={w.members?.includes(x.id) ?? false}
                    onChange={(e) =>
                      change(
                        'members',
                        e.target.checked
                          ? [...(w.members ?? []), x.id]
                          : (w.members ?? []).filter((id) => id !== x.id),
                      )
                    }
                  />
                  {x.title} · {tez(x.personal_price)} ꜩ
                </label>
              ))}
            <p className="fine">
              Existing collection owners receive additions automatically. Removing a work removes
              collection-derived access.
            </p>
          </fieldset>
        )}
        <PromoLibrary key={`${w.kind}:${w.id}`} work={w} onChange={reload} />
        <p className="fine">
          The display license at /terms applies across all listings and collections.
        </p>
        <label>
          File summary
          <input
            value={w.file_summary ?? ''}
            onChange={(e) => change('file_summary', e.target.value)}
          />
          <small>Describe the original format and dimensions, without private URLs.</small>
        </label>
        <label>
          Tags (comma separated)
          <input
            defaultValue={(w.tags ?? []).join(', ')}
            key={`tags-${w.kind}-${w.id}`}
            onBlur={(e) =>
              change(
                'tags',
                e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              )
            }
          />
        </label>
        {w.kind === 'listing' && (
          <div className="two">
            <label>
              Replaces listing ID
              <input
                value={w.replaces ?? ''}
                onChange={(e) => change('replaces', e.target.value || undefined)}
              />
            </label>
            <label>
              Replaced by listing ID
              <input
                value={w.replaced_by ?? ''}
                onChange={(e) => change('replaced_by', e.target.value || undefined)}
              />
            </label>
          </div>
        )}
        {publishError && (
          <div className="message error" role="alert">
            {publishError}
          </div>
        )}
        {publishProgress && (
          <div className="message" role="status">
            {publishProgress}
          </div>
        )}
        <button
          className="primary full"
          disabled={busy || !publicationReady || !w.id}
          type="submit"
          aria-describedby="publish-requirement"
        >
          {locked
            ? 'Publishing locked · Emergency Brake'
            : !data.sync.complete
              ? 'Publishing locked · checking chain history'
              : !websiteRegistered
                ? 'Publishing locked · register website first'
                : !w.id
                  ? 'Assigning next ID…'
                  : busy
                    ? 'Working…'
                    : selectedWork
                      ? 'Review & save changes in wallet ↗'
                      : 'Review & publish in wallet ↗'}
        </button>
        <p className="fine" id="publish-requirement">
          {selectedWork && !locked && !websiteRegistered && (
            <>
              <a href={root + '/website'}>Website registration</a> must be confirmed before
              publishing. You can prepare files and details now.{' '}
            </>
          )}
          Onchain writes require wallet approval and network fees. Public pages update after
          confirmed events are indexed.
        </p>
      </form>
    </div>
  );
}
