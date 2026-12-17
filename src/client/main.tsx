import { SiteLicenseTerms, LicenseText } from './license-terms';
import { DownloadProblem } from './download-problem';
import { WebsiteRegistration } from './website-registration';
import { PromoGallery, PromoLibrary } from './promos';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, api, inventoryApi, inventoryRoot, uploadOriginal } from './api';
import { login, disconnect, send } from './wallet';
import { EmergencyBrake, saleStatus } from './emergency-brake';
import { emergencyBrake, purchase, review } from '../chain/parameters';
import { mutez, short, tez, type Catalog, type Work, type Kind, type Tier } from '../shared/model';
import './style.css';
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
          <Inventory {...{ data, user, busy, act, reload, signIn, setNotice }} />
        ) : path === '/terms' ? (
          <SiteLicenseTerms terms={data.licenseTerms} />
        ) : path === '/library' ? (
          <Library {...{ data, user, busy, signIn, act }} />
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
          <p>Art belongs in your everyday.</p>
        </div>
        <div>
          Owned by the artist. Displayed by you.
          <br />
          <small>Display licenses on Tezos · Downloads delivered here.</small>
          <br />
          <a href="/terms">Personal and commercial use terms</a>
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
          <span>PERSONAL & COMMERCIAL LICENSES</span>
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
          <h3>Display art in your home!</h3>
          <p>Display artworks in your home and add new perspectives to your life.</p>
        </div>
      </section>
    </>
  );
}
function Card({
  work: w,
  index = 0,
  braked,
}: {
  work: Work;
  index?: number;
  braked: Catalog['braked'];
}) {
  const price = BigInt(w.personal_price) > 0n ? w.personal_price : w.commercial_price;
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
          {braked === null
            ? 'Status unavailable'
            : w.active && !braked
              ? 'Available'
              : 'Sale closed'}
        </span>
      </div>
      <div className="card-title">
        <h3>{w.title}</h3>
        <span>{BigInt(price) > 0n ? `${tez(price)} ꜩ` : 'Not for sale'}</span>
      </div>
      <p>{w.description}</p>
    </a>
  );
}
interface Common {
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
  const termsKey = JSON.stringify([w?.kind, w?.id, tier, terms]);
  const termsAccepted = Boolean(terms.trim() && acceptedTerms === termsKey);
  const [ownership, setOwnership] = useState<{
    key: string;
    access: boolean;
    viaCollection: boolean;
    license: { personal: string; commercial: string };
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
  const price = tier === 'personal' ? w.personal_price : w.commercial_price;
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
              {currentOwnership && !currentOwnership.viaCollection && (
                <p>
                  Your display licenses: {currentOwnership.license.personal} personal ·{' '}
                  {currentOwnership.license.commercial} commercial.
                </p>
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
                Personal display
              </button>
              <button
                className={tier === 'commercial' ? 'active' : ''}
                onClick={() => setTier('commercial')}
              >
                Commercial display
              </button>
            </div>
            <div id="license-terms">
              <h3>{tier === 'personal' ? 'Personal' : 'Commercial'} use terms</h3>
              <p>
                The Shared License Terms and the {tier === 'personal' ? 'Personal' : 'Commercial'}{' '}
                Use Tier apply to this purchase.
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
              {terms.trim() && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setAcceptedTerms(e.target.checked ? termsKey : '')}
                  />
                  I agree to the Shared License Terms and the {tier} Use Tier for this purchase.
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
                !termsAccepted
              }
              onClick={() =>
                act(async () => {
                  if (!termsAccepted) throw new Error('Review and accept the use terms first.');
                  const current = await api<Catalog>('/api/catalog');
                  if (current.braked !== false) throw new Error(saleStatus(current.braked));
                  if (current.licenseTerms !== terms) {
                    setAcceptedTerms('');
                    location.reload();
                    throw new Error(
                      'The use terms have changed. Review them again before purchasing.',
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
                    : hasAccess
                      ? 'Purchase additional licenses ↗'
                      : 'Purchase this ' + w.kind + ' ↗'}
            </button>
            <p className="fine">
              Wallet fees are additional. A non-transferable display license and download. No
              edition limit. Repeat purchases are charged in full.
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
  const [entries, setEntries] = useState<Work[]>([]),
    [next, setNext] = useState<number | null>(0),
    [loaded, setLoaded] = useState(false);
  const load = async (offset = 0) => {
    const d = await api(`/api/library?offset=${offset}`);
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
          <button
            className="primary"
            disabled={!data.config.ready || busy}
            onClick={() => signIn()}
          >
            Sign in with your wallet ↗
          </button>
        </div>
      ) : (
        <>
          {loaded && !entries.length && (
            <p className="empty">
              No licenses found on this page of the catalog. A recent purchase may still be
              confirming.
            </p>
          )}
          <div className="grid">
            {entries.map((w, i) => (
              <div key={`${w.kind}:${w.id}`}>
                <Card braked={data.braked} work={w} index={i} />
                <a
                  className="button secondary full"
                  href={`/download/${w.kind === 'collection' ? 'collection/' : ''}${w.id}`}
                >
                  Open downloads ↓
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
            <p>Compare the output below with the hash published on-chain.</p>
            <code className="hash">{result.file.hash}</code>
            {(data.config.explorer || data.config.indexer) && (
              <p>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={`${data.config.explorer || data.config.indexer.replace(/\/api\./, '/')}/${data.config.contract}`}
                >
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
function ArtistAccount({
  data,
  busy,
  act,
  reload,
  setNotice,
}: Pick<Common, 'data' | 'busy' | 'act' | 'setNotice'> & { reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const locked = data.braked !== false;
  return (
    <div className="artist-account">
      <section className="setup-card">
        <h2>Artist display name</h2>
        <p>
          Your on-chain artist name belongs to your wallet across its websites. It is editable until
          retirement and does not change the storefront heading.
        </p>
        <label>
          New display name
          <input
            placeholder={data.artistName || undefined}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button
          disabled={busy || locked || !name.trim()}
          onClick={() =>
            act(async () => {
              const r = await api(inventoryApi('prepare/name'), { name });
              await send(data.config, r.transactions, setNotice, 'publish');
              await reload();
              setNotice('Artist display name updated on-chain.');
            })
          }
        >
          Update artist name in wallet ↗
        </button>
      </section>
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

function Inventory({
  data,
  user,
  busy,
  act,
  reload,
  signIn,
  setNotice,
}: Common & { reload: () => Promise<void> }) {
  const root = inventoryRoot(location.pathname);
  const account = location.pathname === `${root}/account`;
  const publishing = !account && user.role === 'admin';
  const empty = (kind: Kind = 'listing'): Work => ({
    id: '',
    kind,
    title: '',
    description: '',
    item_type: 'Digital art',
    personal_price: '1000000',
    commercial_price: '5000000',
    website_id: data.config.websiteId,
    active: true,
    members: [],
  });
  const [w, setW] = useState<Work>(empty()),
    [file, setFile] = useState<File | null>(null),
    [progress, setProgress] = useState(0),
    [status, setStatus] = useState<any>(null),
    [publishError, setPublishError] = useState(''),
    [publishProgress, setPublishProgress] = useState(''),
    [selectedWork, setSelectedWork] = useState<string | null>(null),
    [editorVersion, setEditorVersion] = useState(0);
  const editor = useRef<HTMLFormElement>(null);
  const selectWork = (work: Work, published = false) => {
    setW({ ...work });
    setSelectedWork(published ? `${work.kind}:${work.id}` : null);
    setEditorVersion((version) => version + 1);
    setFile(null);
    setProgress(0);
    setPublishError('');
    setPublishProgress('');
    requestAnimationFrame(() =>
      editor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };
  const newWork = (kind: Kind) =>
    act(async () => {
      const { id } = await api<{ id: string }>(inventoryApi('next-id'), { kind });
      selectWork({ ...empty(kind), id });
    });
  const refresh = async () => {
    setStatus(await api(inventoryApi('status')));
    await reload();
  };
  useEffect(() => {
    if (publishing) act(refresh);
  }, [publishing]);
  useEffect(() => {
    if (!publishing) return;
    let cancelled = false;
    api(inventoryApi('status'))
      .then(async (next) => {
        if (!cancelled) setStatus(next);
        // A fresh Inventory page already shows a new form. Give that form an ID too,
        // preserving anything typed or selected while its chain status was loading.
        if (!cancelled && !selectedWork && !w.id && data.sync.complete && data.braked === false) {
          const { id } = await api<{ id: string }>(inventoryApi('next-id'), { kind: w.kind });
          if (!cancelled)
            setW((current) =>
              !current.id && current.kind === w.kind ? { ...current, id } : current,
            );
        }
      })
      .catch((error) => {
        if (!cancelled)
          setPublishError(
            error instanceof Error
              ? error.message
              : 'Could not assign the next ID. Use Sync chain to retry.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [publishing, data.sync.updated, data.sync.complete, data.braked]);
  const websiteRegistered = Boolean(status?.website?.registered);
  const locked = data.braked !== false;
  const publicationReady = !locked && data.sync.complete && websiteRegistered;
  const change = (field: keyof Work, value: unknown) => setW((old) => ({ ...old, [field]: value }));
  return (
    <section className="page admin">
      <p className="eyebrow">BEHIND THE WORK</p>
      <h1>{account ? 'Account' : 'Inventory'}</h1>
      <nav className="admin-nav" aria-label="Artist tools">
        <a href={root} aria-current={!account ? 'page' : undefined}>
          Inventory
        </a>
        <a href={`${root}/account`} aria-current={account ? 'page' : undefined}>
          Account
        </a>
      </nav>
      {!account && (
        <p>Publish your originals, shape your collections, and keep your own storefront.</p>
      )}
      {!data.config.ready ? (
        <div className="setup-card">
          <h2>Set up your shop.</h2>
          <ol>
            <li>
              Set your name, artist address, network, shared GAM contract, RPC, catalog source,
              canonical origin, and website ID in <code>site.config.json</code>.
            </li>
            <li>
              Set a random <code>SESSION_SECRET</code> and apply the D1 migration. Follow the
              repository’s deployment guide.
            </li>
            <li>Deploy, return here, and sign in with the configured artist wallet.</li>
            <li>
              Register your website, upload an original and a public preview, then approve its
              listing in your wallet.
            </li>
          </ol>
          <p>
            No wallet keys are stored on this site. Your account owns the files and infrastructure.
          </p>
        </div>
      ) : user.role !== 'admin' ? (
        <div className="empty">
          <h2>Your wallet opens your {account ? 'account' : 'inventory'}.</h2>
          <p>Sign in with {short(data.config.artist)} to manage this deployment.</p>
          <button className="primary" disabled={busy} onClick={() => signIn('admin')}>
            Sign in as artist ↗
          </button>
        </div>
      ) : account ? (
        <ArtistAccount {...{ data, busy, act, reload, setNotice }} />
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
          <PromoLibrary onChange={reload} />
          <div className="admin-layout">
            <aside>
              <h3>Your catalog</h3>
              <button
                className="secondary full"
                disabled={busy || locked}
                onClick={() => newWork('listing')}
              >
                + New work
              </button>
              <button
                className="secondary full"
                disabled={busy || locked}
                onClick={() => newWork('collection')}
              >
                + New collection
              </button>
              {data.works.length > 0 && (
                <>
                  <h3>Edit</h3>
                  <p className="fine">Select a published item to change it.</p>
                </>
              )}
              {data.works.map((x) => (
                <button
                  className={`catalog-item${selectedWork === `${x.kind}:${x.id}` ? ' selected' : ''}`}
                  aria-pressed={selectedWork === `${x.kind}:${x.id}`}
                  key={`${x.kind}:${x.id}`}
                  onClick={() => selectWork(x, true)}
                >
                  <span>{x.title}</span>
                  <small>
                    {x.kind} #{x.id} · {selectedWork === `${x.kind}:${x.id}` ? 'Editing' : 'Edit'}
                  </small>
                </button>
              ))}
              {status?.files.length > 0 && (
                <p className="fine">{status.files.length} verified original(s) stored.</p>
              )}
            </aside>
            <form
              ref={editor}
              key={editorVersion}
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
                  setPublishError('Choose + New work or + New collection first to assign an ID.');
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
                    setPublishProgress('Checking your artwork before opening the wallet…');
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
                      ? 'Edit work'
                      : 'Edit collection'
                    : w.kind === 'listing'
                      ? 'New work'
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
                      {w.kind === 'listing' ? 'View Artwork Page' : 'View Collection Page'}
                    </a>
                  </p>
                  <p className="fine">
                    You are editing a published item. Saving updates this item. To add another
                    artwork, choose + New work.
                  </p>
                </div>
              ) : (
                <p className="fine">
                  Create a new {w.kind === 'listing' ? 'artwork' : 'collection'}. An unused ID is
                  assigned automatically.
                </p>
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
                  <input
                    value={w.item_type}
                    onChange={(e) => change('item_type', e.target.value)}
                  />
                </label>
              )}
              <label>
                Short description (up to 300 UTF-8 bytes)
                <textarea
                  value={w.description}
                  onChange={(e) => change('description', e.target.value)}
                />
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
                  Personal price · tez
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
                  Commercial price · tez
                  <input
                    key={`c-${w.kind}-${w.id}`}
                    defaultValue={tez(w.commercial_price)}
                    inputMode="decimal"
                    onInput={(e) => e.currentTarget.setCustomValidity('')}
                    onBlur={(e) => {
                      try {
                        change('commercial_price', mutez(e.target.value));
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
                    <a href={`/download/${w.id}`}>View Artwork Download Page</a>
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
                      aria-label="Original artwork file"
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
                    {progress > 0 && (
                      <progress max={100} value={progress} aria-label="Upload progress" />
                    )}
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
                    Existing collection owners receive additions automatically. Removing a work
                    removes collection-derived access.
                  </p>
                </fieldset>
              )}
              <PromoLibrary key={`${w.kind}:${w.id}`} work={w} onChange={reload} />
              <p className="fine">
                The display license at /terms applies across all artworks and collections.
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
                {!locked &&
                  !websiteRegistered &&
                  'Website registration must be confirmed before publishing. You can prepare files and details now. '}
                On-chain writes require wallet approval and network fees. Public pages update after
                confirmed events are indexed.
              </p>
            </form>
          </div>
        </>
      )}
    </section>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
