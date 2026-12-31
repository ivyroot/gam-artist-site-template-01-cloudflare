import { ArtistWallet, GamCredit, contractUrl } from './artist-identity';
import privacy from '../../public/privacy.md?raw';
import { LicenseEmblem } from './license-emblem';
import { Inventory } from './inventory';
import { SiteLicenseTerms, LicenseText } from './license-terms';
import { DownloadProblem } from './download-problem';
import { PromoGallery } from './promos';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, api } from './api';
import { login, disconnect, send } from './wallet';
import { saleStatus } from './emergency-brake';
import { purchase, review } from '../chain/parameters';
import { short, tez, type Catalog, type Work, type Kind, type Tier } from '../shared/model';
import './style.css';
const contactEmail = (config: Catalog['config']) =>
  config.contactEmail || `contact@${location.hostname}`;
const href = (w: Work) => `/${w.kind}/${w.id}`;
const initial: Catalog = {
  braked: null,
  config: {
    name: 'An independent artist',
    tagline: 'Enjoy Displaying Art',
    bio: 'Original digital works, directly from the artist.',
    artist: '',
    contract: '',
    chainId: '',
    rpc: '',
    indexer: '',
    contactEmail: '',
    origin: location.origin,
    websiteId: '0',
    ready: false,
    demo: true,
  },
  works: [],
  reviews: [],
  sync: { cursor: 0, level: 0, updated: null },
};
function App() {
  const [data, setData] = useState(initial),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [user, setUser] = useState<{ address: string | null; role: string | null }>({
      address: null,
      role: null,
    });
  const reload = async () => {
    setData(await api('/api/catalog'));
    setUser(await api('/api/session'));
  };
  useEffect(() => {
    reload().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    const local = data.config.mode?.startsWith('local-');
    if (!local && (!data.config.ready || data.braked === true)) return;
    let cancelled = false;
    const timer = setInterval(
      () => {
        api<Catalog>('/api/catalog')
          .then((next) => {
            if (!cancelled) setData(next);
          })
          .catch(() => {});
      },
      local ? 10000 : 60000,
    );
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [data.config.mode, data.config.ready, data.braked]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };
  const signIn = (role: 'buyer' | 'admin' = 'buyer') =>
    act(async () => {
      setNotice('Open your wallet and sign the site login message.');
      setUser(await login(data.config, role));
      setNotice('Signed in securely.');
    });
  const path = location.pathname;
  const isInventoryPage = Boolean(
    document.querySelector('meta[name="gam-inventory-page"][content="true"]'),
  );
  const m = path.match(/^\/(listing|collection)\/(\d+)$/);
  const dm = path.match(/^\/download\/(?:collection\/(\d+)|(\d+))$/);
  return (
    <>
      <div className="topline">
        INDEPENDENT ART. DIRECT FROM THE ARTIST. <span>POWERED BY GAM ↗</span>
      </div>
      <header>
        <a className="brand" href="/">
          <span className="brand-mark">✳</span>
          <span className="brand-text">
            <span>{data.config.name}</span>
            {data.artistName && <span className="brand-artist">{data.artistName}</span>}
          </span>
        </a>
        <nav>
          <a className={path === '/' ? 'selected' : ''} href="/">
            Works
          </a>
          <a href="/#collections">Collections</a>
          <a className={path === '/library' ? 'selected' : ''} href="/library">
            Your library
          </a>
        </nav>
        {user.address && (
          <button
            disabled={busy || !data.config.ready}
            onClick={() =>
              act(async () => {
                await disconnect();
                setUser({ address: null, role: null });
                setNotice('Choose your account in Temple, then sign the site login message.');
                setUser(await login(data.config, 'buyer'));
                setNotice('Signed in with the selected wallet.');
              })
            }
          >
            Switch wallet
          </button>
        )}
        <button
          className="wallet"
          disabled={busy || !data.config.ready}
          onClick={() =>
            user.address
              ? act(async () => {
                  await disconnect();
                  setUser({ address: null, role: null });
                  setNotice('Signed out.');
                })
              : signIn()
          }
        >
          <span className="dot" />
          {user.address ? short(user.address) + ' · Sign out' : 'Connect wallet'} <span>↗</span>
        </button>
      </header>
      {!data.config.ready && (
        <div className="setup-banner">
          Template preview{' '}
          <span>
            Configure the artist and shared contract to enable wallet purchases and publishing.
          </span>
          <span>
            Configure the selected mode in <code>site.config.json</code>.
          </span>
        </div>
      )}
      {data.config.ready && data.braked !== false && (
        <div className="setup-banner" role="status">
          {saleStatus(data.braked)} <a href="/library">Your library ↗</a>
        </div>
      )}
      {(error || notice) && (
        <div role={error ? 'alert' : 'status'} className={`message ${error ? 'error' : ''}`}>
          {error || notice}
          <button
            aria-label="Dismiss message"
            onClick={() => {
              setError('');
              setNotice('');
            }}
          >
            ×
          </button>
        </div>
      )}
      <main>
        {isInventoryPage ? (
          <Inventory path={path} {...{ data, user, busy, act, reload, signIn, setNotice }} />
        ) : path === '/privacy' ? (
          <section className="page">
            <h1>Privacy Policy</h1>
            <LicenseText terms={privacy} allowLinks contactEmail={contactEmail(data.config)} />
          </section>
        ) : path === '/terms' ? (
          <SiteLicenseTerms terms={data.licenseTerms} />
        ) : path === '/library' ? (
          <Library key={user.address} {...{ data, user, busy, signIn, act }} />
        ) : dm ? (
          <Downloads
            kind={dm[1] ? 'collection' : 'listing'}
            id={dm[1] ?? dm[2]}
            {...{ data, user, signIn }}
          />
        ) : m ? (
          <Detail
            work={data.works.find((w) => w.kind === m[1] && w.id === m[2])}
            {...{ data, user, busy, act, signIn, setNotice }}
          />
        ) : path === '/' ? (
          <Home data={data} />
        ) : (
          <section className="empty">
            <p className="eyebrow">404</p>
            <h1>Nothing here, yet.</h1>
            <a className="button" href="/">
              Back to the shop ↗
            </a>
          </section>
        )}
      </main>
      <footer>
        <div>
          <a href="/" className="brand">
            <span className="brand-mark">✳</span>
            {data.config.name}
          </a>
          <div className="footer-wallet">
            {data.config.artist && (
              <ArtistWallet key={data.config.artist} address={data.config.artist} full />
            )}
            <GamCredit config={data.config} />
          </div>
        </div>
        <div>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Display License Terms</a>
        </div>
      </footer>
    </>
  );
}
function Home({ data }: { data: Catalog }) {
  const [filter, setFilter] = useState('All works');
  const listings = data.works.filter((w) => w.kind === 'listing'),
    collections = data.works.filter((w) => w.kind === 'collection');
  const types = ['All works', ...new Set(listings.map((w) => w.item_type ?? 'Art'))];
  const visible = listings.filter((w) => filter === 'All works' || w.item_type === filter);
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">
            <span className="small-sun">✳</span> FROM THE ARTIST, TO YOUR WORLD
          </p>
          <h1>{data.config.tagline}</h1>
          <p className="hero-copy">{data.config.bio}</p>
          <a className="text-link" href="#works">
            Find something that stays with you <span>↓</span>
          </a>
        </div>
        <div className="hero-note">
          <span className="hand-star">✷</span>
          <p>
            A little less scrolling.
            <br />A little more looking.
          </p>
          <span className="caption">MADE TO BE DISPLAYED, NOT TRADED.</span>
        </div>
      </section>
      <section id="works">
        <div className="section-head">
          <div>
            <p className="eyebrow">THE CATALOG</p>
            <h2>
              Selected works <sup>{String(listings.length).padStart(2, '0')}</sup>
            </h2>
          </div>
        </div>
        <div className="filters" aria-label="Filter works">
          {types.map((type) => (
            <button
              key={type}
              className={filter === type ? 'active' : ''}
              onClick={() => setFilter(type)}
            >
              {type}
            </button>
          ))}
          <span>PERSONAL DISPLAY & EXHIBITION DISPLAY</span>
        </div>
        {visible.length ? (
          <div className="grid">
            {visible.map((w, i) => (
              <Card braked={data.braked} key={w.id} work={w} index={i} />
            ))}
          </div>
        ) : (
          <div className="empty catalog-empty">
            <div className="empty-art">
              <span>✳</span>
            </div>
            <div>
              <p className="eyebrow">A NEW CHAPTER</p>
              <h2>The shop is taking shape.</h2>
              <p>
                Published works will appear here. Each one is an original file,
                <br className="desktop" /> with a license you can verify and a download you can
                keep.
              </p>
            </div>
          </div>
        )}
      </section>
      <section className="collection-section" id="collections">
        <div>
          <p className="eyebrow">{data.braked ? 'COLLECTIONS' : 'A BODY OF WORK, STILL GROWING'}</p>
          <h2>
            One collection.
            <br />
            More to discover.
          </h2>
          <p>
            {data.braked ? (
              'These collections are closed. Existing licenses cover the works included when the artist retired.'
            ) : (
              <>
                Acquire a collection of works in one purchase. A collection is a set of artworks
                chosen by the artist and covered by one display license. As the artist adds to it,
                your collection grows too.
              </>
            )}
          </p>
        </div>
        <div className="collection-list">
          {collections.length ? (
            collections.map((w) => (
              <a key={w.id} href={href(w)}>
                <span>
                  <strong>{w.title}</strong>
                  <small>
                    {w.members?.length ?? 0} works ·{' '}
                    {data.braked === null
                      ? 'Status unavailable'
                      : w.active && !data.braked
                        ? 'Open collection'
                        : 'Sale closed'}
                  </small>
                </span>
                <span>↗</span>
              </a>
            ))
          ) : (
            <div className="collection-placeholder">
              <span>✷</span>
              <p>
                Good things take shape over time.
                <br />
                Collections will appear here.
              </p>
            </div>
          )}
        </div>
      </section>
      <section className="principles">
        <h2 className="how-it-works-title">How it Works</h2>
        <div>
          <span>01 / BUY ONCHAIN</span>
          <h3>Buy a Display License from the artist</h3>
          <p>
            Buy your display license straight from the artist using the Global Art Market (GAM)
            smart contract on Tezos. The Tezos blockchain records your license so it is secure and
            verifiable.
          </p>
        </div>
        <div>
          <span>02 / DOWNLOAD</span>
          <h3>Download the artwork files</h3>
          <p>
            Download your artworks from the artist’s website. It checks your license on Tezos before
            delivering your downloads.
          </p>
        </div>
        <div>
          <span>03 / DISPLAY</span>
          <h3>Display art!</h3>
          <p>
            Discover new perspectives and enjoy art with family and friends. An Exhibition Display
            license lets you bring that experience to a wider audience.
          </p>
        </div>
      </section>
    </>
  );
}
type LicenseCounts = Record<Tier, string>;
type LibraryEntry = Work & { license: LicenseCounts; viaCollection: boolean };

function LicenseBadges({ license }: { license: LicenseCounts }) {
  return (
    <dl className="license-badges" aria-label="Your display licenses">
      {(['personal', 'exhibition'] as const).map((tier) => {
        const count = license[tier];
        const owned = Number(count) > 0;
        return (
          <div key={tier} data-tier={tier} data-owned={owned}>
            <dt>
              <LicenseEmblem tier={tier} plural={Number(count) > 1} />
            </dt>
            <dd>{owned ? <span data-digits={count.length}>{count}</span> : <em>None</em>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function Card({
  inLibrary = false,
  work: w,
  index = 0,
  braked,
}: {
  work: Work;
  inLibrary?: boolean;
  index?: number;
  braked: Catalog['braked'];
}) {
  const price = BigInt(w.personal_price) > 0n ? w.personal_price : w.exhibition_price;
  return (
    <a className="card" href={href(w)}>
      <div className={`art art-${index % 4}`}>
        {w.preview ? (
          <img src={w.preview} alt={w.title} loading="lazy" />
        ) : (
          <span className="art-placeholder">{w.kind === 'collection' ? '✷' : '✳'}</span>
        )}
        <span className="view-art">View work ↗</span>
      </div>
      <div className="card-meta">
        <span>{w.item_type ?? 'Collection'}</span>
        <span>
          {inLibrary
            ? 'In your library'
            : braked === null
              ? 'Status unavailable'
              : w.active && !braked
                ? 'Available'
                : 'Sale closed'}
        </span>
      </div>
      <div className="card-title">
        <h3>{w.title}</h3>
        {!inLibrary && <span>{BigInt(price) > 0n ? `${tez(price)} ꜩ` : 'Not for sale'}</span>}
      </div>
      <p>{w.description}</p>
    </a>
  );
}
export interface Common {
  data: Catalog;
  user: { address: string | null; role: string | null };
  busy: boolean;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  signIn: (role?: 'buyer' | 'admin') => Promise<void>;
  setNotice: (s: string) => void;
}
function Detail({ work: w, data, user, busy, act, signIn, setNotice }: Common & { work?: Work }) {
  const [tier, setTier] = useState<Tier>('personal'),
    [quantity, setQuantity] = useState('1'),
    [rating, setRating] = useState(''),
    [comment, setComment] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState('');
  const terms = data.licenseTerms ?? '';
  const tierName = tier === 'personal' ? 'Personal Display' : 'Exhibition Display';
  const termsKey = JSON.stringify([w?.kind, w?.id, tier, terms]);
  const termsAccepted = Boolean(terms.trim() && acceptedTerms === termsKey);
  const [ownership, setOwnership] = useState<{
    key: string;
    access: boolean;
    viaCollection: boolean;
    license: LicenseCounts;
  } | null>(null);
  const [confirmedPurchase, setConfirmedPurchase] = useState('');
  const ownershipKey = JSON.stringify([
    user.address,
    data.config.chainId,
    data.config.contract,
    data.config.artist,
    w?.kind,
    w?.id,
  ]);
  useEffect(() => {
    if (!user.address || !w) return;
    let cancelled = false;
    api<any>(`/api/ownership/${w.kind}/${w.id}`)
      .then((result) => {
        if (!cancelled) setOwnership({ ...result, key: ownershipKey });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ownershipKey, data.sync.updated]);
  const currentOwnership = ownership?.key === ownershipKey ? ownership : null;
  const purchaseConfirmed = Boolean(user.address && confirmedPurchase === ownershipKey);
  const hasAccess = Boolean(user.address && (purchaseConfirmed || currentOwnership?.access));
  if (!w)
    return (
      <section className="empty">
        <h1>Work not found.</h1>
        <p>The catalog may still be syncing. Return to the shop and try again.</p>
        <a href="/">Back to works</a>
      </section>
    );
  const price = tier === 'personal' ? w.personal_price : w.exhibition_price;
  const collections = data.works.filter(
    (c) => c.kind === 'collection' && c.members?.includes(w.id) && c.active,
  );
  const reviews = data.reviews.filter((r) => r.kind === w.kind && r.id === w.id);
  return (
    <>
      <a className="back" href="/">
        ← All works
      </a>
      <section className="detail">
        <div className="detail-art">
          <PromoGallery work={w} />
        </div>
        <div>
          <p className="eyebrow">
            {w.kind === 'collection'
              ? `${w.members?.length ?? 0} WORKS · ${data.braked ? 'CLOSED COLLECTION' : 'GROWING COLLECTION'}`
              : (w.item_type ?? 'ORIGINAL WORK')}
          </p>
          <h1>{w.title}</h1>
          <p className="description">{w.long_description || w.description}</p>
          {hasAccess && (
            <section className="purchase-confirmed" aria-label="Your purchase" role="status">
              <p className="eyebrow">
                {purchaseConfirmed ? 'PURCHASE CONFIRMED' : 'IN YOUR LIBRARY'}
              </p>
              <h2>
                {currentOwnership?.viaCollection && !purchaseConfirmed
                  ? 'Included in your collection.'
                  : w.kind === 'collection'
                    ? 'Your collection is ready to download.'
                    : 'The artwork is yours to download and display.'}
              </h2>
              {purchaseConfirmed && (
                <p>All sales are final, except where otherwise required by law.</p>
              )}
              {currentOwnership && !currentOwnership.viaCollection && (
                <LicenseBadges license={currentOwnership.license} />
              )}
              <a
                className="button download-action full"
                href={`/download/${w.kind === 'collection' ? 'collection/' : ''}${w.id}`}
              >
                Open Download Page ↓
              </a>
              <p className="fine">
                No additional purchase is needed to download your artwork
                {w.kind === 'collection' ? 's' : ''}.
              </p>
            </section>
          )}
          <details
            className="purchase-options"
            open={!hasAccess && data.braked === false}
            key={`${ownershipKey}:${hasAccess}`}
          >
            <summary>
              {data.braked !== false
                ? 'License terms and prices · checkout closed'
                : hasAccess
                  ? 'Buy additional display licenses'
                  : 'Purchase a display license'}
            </summary>
            <div className="license-tabs">
              <button
                className={tier === 'personal' ? 'active' : ''}
                onClick={() => setTier('personal')}
              >
                Personal Display
              </button>
              <button
                className={tier === 'exhibition' ? 'active' : ''}
                onClick={() => setTier('exhibition')}
              >
                Exhibition Display
              </button>
            </div>
            <div id="license-terms">
              <h3>{tierName}</h3>
              <p>
                {tier === 'personal'
                  ? 'Enjoy artwork on screens you personally control, at home or elsewhere. Your household and personal guests may enjoy it with you. Incidental viewing by others is permitted.'
                  : 'Exhibit artwork on screens in physical spaces you operate, including offices, shops, galleries, museums, plazas and parks. Both free and ticketed exhibitions are covered. Includes Personal Display rights.'}
              </p>
              <p>
                <strong>Both licenses are for in-person viewing.</strong> Each license covers one
                screen at a time. Neither permits publishing the artwork itself online, exhibiting
                it in a virtual gallery, broadcasting or streaming it to remote viewers, or
                incorporating it into other works, advertising, or products. Sales are final. Your
                statutory rights are unaffected.
              </p>
              <details>
                <summary>Read the full display license</summary>
                <LicenseText terms={terms} />
              </details>
              <p className="fine">
                <a href="/terms" target="_blank" rel="noreferrer">
                  Open the display license in a new tab
                </a>
              </p>
              <p>
                <strong>All sales are final.</strong> No returns, exchanges or refunds for a change
                of mind. Your statutory rights are unaffected.
              </p>
              {terms.trim() && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setAcceptedTerms(e.target.checked ? termsKey : '')}
                  />
                  I agree to the Shared License Terms and the {tierName} Tier for this purchase.
                </label>
              )}
            </div>
            <div className="purchase-row">
              <strong>
                {tez(price)} ꜩ <small>per license</small>
              </strong>
              <label>
                Quantity
                <input
                  aria-label="License quantity"
                  type="number"
                  min="1"
                  max="1000"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </label>
            </div>
            <button
              className="primary full"
              disabled={
                busy ||
                data.braked !== false ||
                !data.config.ready ||
                !w.active ||
                BigInt(price) === 0n ||
                (Boolean(user.address) && !termsAccepted)
              }
              onClick={() =>
                !user.address
                  ? signIn('buyer')
                  : act(async () => {
                      if (!termsAccepted)
                        throw new Error('Review and accept the license terms first.');
                      const current = await api<Catalog>('/api/catalog');
                      if (current.braked !== false) throw new Error(saleStatus(current.braked));
                      if (current.licenseTerms !== terms) {
                        setAcceptedTerms('');
                        location.reload();
                        throw new Error(
                          'The license terms have changed. Review them again before purchasing.',
                        );
                      }
                      await send(
                        data.config,
                        [purchase(data.config.artist, w.kind, w.id, tier, quantity, price)],
                        setNotice,
                      );
                      setConfirmedPurchase(ownershipKey);
                      setNotice('Purchase confirmed. Your downloads are ready.');
                      api<any>(`/api/ownership/${w.kind}/${w.id}`)
                        .then((result) => setOwnership({ ...result, key: ownershipKey }))
                        .catch(() => {});
                    })
              }
            >
              {data.braked === null
                ? 'Checkout unavailable'
                : data.braked || !w.active
                  ? 'Sale closed'
                  : BigInt(price) === 0n
                    ? 'This tier is unavailable'
                    : !user.address
                      ? 'Sign in to purchase ↗'
                      : hasAccess
                        ? 'Purchase additional licenses ↗'
                        : 'Purchase this ' + w.kind + ' ↗'}
            </button>
            <p className="fine">
              Wallet fees are additional. A non-transferable display license and download. No
              edition limit. Repeat purchases are charged in full. No change-of-mind refunds.
            </p>
          </details>
          {data.braked === false && !w.active && collections.length > 0 && (
            <p>
              Available in{' '}
              {collections.map((c) => (
                <a key={c.id} href={href(c)}>
                  {c.title} ↗{' '}
                </a>
              ))}
            </p>
          )}
          {!hasAccess && (
            <a
              className="button secondary full"
              href={`/download/${w.kind === 'collection' ? 'collection/' : ''}${w.id}`}
            >
              Already purchased? Open downloads ↓
            </a>
          )}
          {w.kind === 'collection' && (
            <p className="fine">
              {data.braked
                ? 'Collection membership is permanently frozen.'
                : 'Includes works added later. Download access follows current membership.'}
            </p>
          )}
          {w.file_hash && (
            <div className="hash">
              <span>SHA-256 · ORIGINAL FILE</span>
              <code>{w.file_hash}</code>
            </div>
          )}
          {w.replaced_by && (
            <p>
              A newer version is available:{' '}
              <a href={`/listing/${w.replaced_by}`}>view replacement ↗</a>. A replacement is a
              separate listing.
            </p>
          )}
        </div>
      </section>
      {w.kind === 'collection' && (
        <section>
          <div className="section-head">
            <h2>Inside this collection</h2>
          </div>
          <div className="grid">
            {(w.members ?? [])
              .map((id) => data.works.find((x) => x.kind === 'listing' && x.id === id))
              .filter((x): x is Work => !!x)
              .map((x, i) => (
                <Card braked={data.braked} key={x.id} work={x} index={i} />
              ))}
          </div>
        </section>
      )}
      <section className="reviews">
        <div>
          <p className="eyebrow">FROM REAL BUYERS</p>
          <h2>Notes on the work.</h2>
          <p className="muted">
            Reviews are public on Tezos. You need a direct license for this {w.kind}; reviews open
            in the block after your first purchase.
          </p>
        </div>
        <div>
          {reviews.length ? (
            reviews.map((r) => (
              <article key={r.buyer}>
                <strong>
                  {r.rating ? `${r.rating}/10 · ` : ''}
                  {short(r.buyer)}
                </strong>
                <p>{r.comment}</p>
                <small>
                  {new Date(r.posted_at).toLocaleDateString()}
                  {r.posted_at !== r.updated_at ? ' · Edited' : ''}
                </small>
              </article>
            ))
          ) : (
            <p className="muted">No reviews yet.</p>
          )}
          {user.address ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(async () => {
                  await send(
                    data.config,
                    [
                      review(
                        data.config.artist,
                        w.kind,
                        w.id,
                        rating ? Number(rating) : null,
                        comment,
                      ),
                    ],
                    setNotice,
                  );
                });
              }}
            >
              <label>
                Rating (optional)
                <select value={rating} onChange={(e) => setRating(e.target.value)}>
                  <option value="">No rating</option>
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} / 10
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Your review
                <textarea
                  value={comment}
                  maxLength={300}
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
              <button disabled={busy} className="secondary">
                Publish or update review ↗
              </button>
            </form>
          ) : (
            <button onClick={() => signIn()} disabled={!data.config.ready}>
              Sign in to review ↗
            </button>
          )}
        </div>
      </section>
    </>
  );
}
function Library({ data, user, busy, signIn, act }: Omit<Common, 'setNotice'>) {
  const [entries, setEntries] = useState<LibraryEntry[]>([]),
    [next, setNext] = useState<number | null>(0),
    [loaded, setLoaded] = useState(false);
  const load = async (offset = 0) => {
    const d = await api<{ entries: LibraryEntry[]; next: number | null }>(
      `/api/library?offset=${offset}`,
    );
    setEntries((old) => (offset ? [...old, ...d.entries] : d.entries));
    setNext(d.next);
    setLoaded(true);
  };
  useEffect(() => {
    if (user.address) {
      const nextPath = new URLSearchParams(location.search).get('next');
      if (nextPath && /^\/download\/(?:collection\/)?\d+$/.test(nextPath)) {
        location.assign(nextPath);
        return;
      }
      act(() => load());
    }
  }, [user.address]);
  return (
    <section className="page">
      <p className="eyebrow">YOURS TO KEEP</p>
      <h1>Your library.</h1>
      <p>Return to your artworks. New works in your collections are included.</p>
      {!user.address ? (
        <div className="empty">
          <h2>A wallet is your library card.</h2>
          <a className="button primary" href="/#works">
            Browse artworks ↗
          </a>{' '}
          <button
            className="secondary"
            disabled={!data.config.ready || busy}
            onClick={() => signIn()}
          >
            Sign in with your wallet ↗
          </button>
        </div>
      ) : (
        <>
          {loaded && !entries.length && (
            <div className="empty">
              <p>
                {next === null
                  ? 'Your purchased artworks will appear here.'
                  : 'No licenses found on this page of the catalog.'}{' '}
                A recent purchase may still be confirming.
              </p>
              <a className="button primary" href="/#works">
                Browse artworks ↗
              </a>
            </div>
          )}
          <div className="grid">
            {entries.map((w, i) => (
              <div key={`${w.kind}:${w.id}`}>
                <Card inLibrary braked={data.braked} work={w} index={i} />
                {w.viaCollection ? (
                  <p>Included in your collection.</p>
                ) : (
                  <LicenseBadges license={w.license} />
                )}
                <a
                  className="button download-action full"
                  href={`/download/${w.kind === 'collection' ? 'collection/' : ''}${w.id}`}
                >
                  Open Download Page ↓
                </a>
              </div>
            ))}
          </div>
          {next !== null && (
            <button className="secondary" disabled={busy} onClick={() => act(() => load(next))}>
              Check more works
            </button>
          )}
        </>
      )}
    </section>
  );
}
function Downloads({
  kind,
  id,
  data,
  user,
  signIn,
}: {
  kind: Kind;
  id: string;
  data: Catalog;
  user: Common['user'];
  signIn: Common['signIn'];
}) {
  const [result, setResult] = useState<any>(null),
    [error, setError] = useState<{ message: string; status?: number } | null>(null),
    [progress, setProgress] = useState('');
  const [attempt, setAttempt] = useState(0);
  const load = () => api(`/api/download/${kind === 'collection' ? 'collection/' : ''}${id}`);
  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError(null);
    setProgress('');
    if (user.address)
      load()
        .then((value) => {
          if (!cancelled) setResult(value);
        })
        .catch((e) => {
          if (!cancelled)
            setError({ message: e.message, status: e instanceof ApiError ? e.status : undefined });
        });
    return () => {
      cancelled = true;
    };
  }, [user.address, kind, id, attempt]);
  async function allNew() {
    setError(null);
    try {
      for (const w of result.members.filter((w: Work) => !result.downloaded.includes(w.id))) {
        setProgress(`Downloading ${w.title}…`);
        // Native navigation streams to the browser download manager; never buffer artwork files.
        const a = document.createElement('a');
        a.href = `/download/${w.id}/file`;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      setProgress(
        'Downloads requested. Check your browser’s downloads; it may ask to allow multiple files.',
      );
      setResult(await load());
    } catch (e) {
      setError({
        message: (e as Error).message,
        status: e instanceof ApiError ? e.status : undefined,
      });
    }
  }
  return (
    <section className="page">
      <a className="back" href="/library">
        ← Your library
      </a>
      <p className="eyebrow">YOUR ARTWORK</p>
      <h1>{result?.work.title ?? 'Your downloads.'}</h1>
      {!user.address || error ? (
        <DownloadProblem
          contactEmail={contactEmail(data.config)}
          kind={kind}
          id={id}
          status={!user.address ? 401 : error?.status}
          message={error?.message}
          signIn={() => signIn()}
          retry={() => setAttempt((n) => n + 1)}
          ready={data.config.ready}
        />
      ) : !result ? (
        <p>Checking your license on Tezos…</p>
      ) : kind === 'collection' ? (
        <>
          <p>Current collection contents. Each artwork is delivered as a separate file.</p>
          <button
            className="primary"
            disabled={Boolean(progress.startsWith('Downloading'))}
            onClick={allNew}
          >
            Download all new ↓
          </button>
          <p role="status">{progress}</p>
          <div className="download-list">
            {result.members.map((w: Work) => (
              <a key={w.id} href={`/download/${w.id}`}>
                <strong>{w.title}</strong>
                <span>
                  {result.downloaded.includes(w.id)
                    ? 'Previously requested'
                    : 'New to your library'}{' '}
                  ↓
                </span>
              </a>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>
            {result.file.name} · {(result.file.size / 1024 / 1024).toFixed(2)} MB
          </p>
          <a className="button primary" href={`/download/${id}/file`}>
            Download artwork ↓
          </a>
          <div className="verify">
            <h2>Verify your artwork.</h2>
            <p>Compare the output below with the hash published onchain.</p>
            <code className="hash">{result.file.hash}</code>
            {contractUrl(data.config) && (
              <p>
                <a target="_blank" rel="noreferrer" href={contractUrl(data.config)}>
                  Open the contract explorer ↗
                </a>
              </p>
            )}
            <label>
              macOS<code>shasum -a 256 -- '{result.file.name.replace(/'/g, "'\\''")}' </code>
            </label>
            <label>
              Linux<code>sha256sum -- '{result.file.name.replace(/'/g, "'\\''")}' </code>
            </label>
            <label>
              Windows PowerShell
              <code>
                Get-FileHash -Algorithm SHA256 -LiteralPath '{result.file.name.replace(/'/g, "''")}'
              </code>
            </label>
            <p className="fine">
              Your browser saves the artwork file exactly as published by the artist, without
              resizing or conversion.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
