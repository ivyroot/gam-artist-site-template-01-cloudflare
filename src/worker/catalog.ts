import { licenseTerms } from './license-terms';
import { fromHex, type Work, type Review, type Catalog } from '../shared/model';
import { config, ensure, type Env } from './env';
import { syncStatus, catalogIdentity, confirmedBrake } from './sync';
export { sync } from './sync';
import type { ChainEvent as Event } from '../chain/events';
import { artistName } from '../chain/rpc';
const text = (v: unknown) => (typeof v === 'string' ? fromHex(v) : '');
const option = (v: any) => (v && typeof v === 'object' && 'Some' in v ? v.Some : v);
export function project(
  events: Event[],
  websiteId: string,
): { works: Work[]; reviews: Review[]; websites: Record<string, string> } {
  const works = new Map<string, Work>(),
    reviews = new Map<string, Review>(),
    websites: Record<string, string> = {};
  for (const ev of events) {
    const p = ev.payload;
    if (ev.tag === 'website_set') websites[String(p.website_id)] = p.url;
    if (ev.tag === 'listed' || ev.tag === 'collection_set') {
      const kind = ev.tag === 'listed' ? 'listing' : 'collection';
      const id = String(kind === 'listing' ? p.listing_id : p.collection_id);
      const old = works.get(`${kind}:${id}`);
      works.set(`${kind}:${id}`, {
        id,
        kind,
        title: text(p.title),
        description: text(p.description),
        item_type: kind === 'listing' ? text(p.item_type) : undefined,
        personal_price: String(p.personal_price),
        commercial_price: String(p.commercial_price),
        active: p.active,
        website_id: String(p.website_id),
        file_hash: p.file_hash,
        members: old?.members ?? [],
      });
    }
    if (ev.tag === 'collection_item_set') {
      const w = works.get(`collection:${p.collection_id}`);
      if (w) {
        const set = new Set(w.members ?? []);
        if (p.included) set.add(String(p.listing_id));
        else set.delete(String(p.listing_id));
        w.members = [...set];
      }
    }
    if (ev.tag === 'reviewed') {
      const kind = 'listing' in p.target ? 'listing' : 'collection';
      const id = String(p.target[kind]);
      const r = option(p.rating),
        comment = option(p.comment);
      reviews.set(`${p.buyer}:${kind}:${id}`, {
        buyer: p.buyer,
        kind,
        id,
        rating: r == null ? null : Number(r),
        comment: comment == null ? null : text(comment),
        posted_at: p.posted_at,
        updated_at: p.updated_at,
      });
    }
  }
  return {
    works: [...works.values()].filter((w) => w.website_id === websiteId),
    reviews: [...reviews.values()].sort((a, b) => b.posted_at.localeCompare(a.posted_at)),
    websites,
  };
}
export async function catalog(env: Env): Promise<Catalog> {
  const c = config(env);
  // The artist's chosen Inventory URL must not be advertised in public JSON.
  const { inventoryPage: _inventoryPage, requestOrigin: _requestOrigin, ...publicConfig } = c;
  const state = await env.DB.prepare('SELECT identity FROM catalog_state WHERE id=1').first<{
    identity: string;
  }>();
  const rows = await env.DB.prepare('SELECT * FROM events ORDER BY id').all<{
    id: number;
    level: number;
    tag: string;
    payload: string;
  }>();
  const usable = state
    ? state.identity === catalogIdentity(c)
    : !c.ready || (c.catalogSource === 'tzkt' && c.catalogStartLevel === 0);
  const projection = project(
    (usable ? rows.results : []).map((r) => ({
      ...r,
      payload: JSON.parse(r.payload),
    })),
    c.websiteId,
  );
  const metadata = await env.DB.prepare('SELECT * FROM drafts').all<{
    kind: string;
    id: string;
    data: string;
  }>();
  const drafts = new Map(metadata.results.map((r) => [`${r.kind}:${r.id}`, JSON.parse(r.data)]));
  // One indexed first-image lookup per published work, independent of gallery size.
  const covers = await env.DB.prepare(
    `SELECT json_extract(w.value,'$.kind') AS kind,
    json_extract(w.value,'$.id') AS work_id,
    (SELECT promo_id FROM work_promo_files l
     WHERE l.kind=json_extract(w.value,'$.kind') AND l.work_id=json_extract(w.value,'$.id')
     ORDER BY l.position LIMIT 1) AS id FROM json_each(?) w`,
  )
    .bind(JSON.stringify(projection.works.map(({ kind, id }) => ({ kind, id }))))
    .all<{ kind: string; work_id: string; id: string | null }>();
  const coverMap = new Map(
    covers.results.filter((r) => r.id).map((r) => [`${r.kind}:${r.work_id}`, r.id]),
  );
  const works = projection.works.map((w) => {
    const d = drafts.get(`${w.kind}:${w.id}`) ?? {};
    return {
      ...w,
      preview: coverMap.has(`${w.kind}:${w.id}`)
        ? `/previews/${coverMap.get(`${w.kind}:${w.id}`)}`
        : !c.ready && d.preview?.startsWith('/samples/')
          ? d.preview
          : undefined,
      long_description: d.long_description,
      order: d.order,
      replaces: d.replaces,
      replaced_by: d.replaced_by,
      tags: d.tags,
      file_summary: d.file_summary,
      members:
        w.kind === 'collection'
          ? [...(w.members ?? [])].sort(
              (a, b) => (d.members ?? []).indexOf(a) - (d.members ?? []).indexOf(b),
            )
          : undefined,
    };
  });
  const [s, braked, profile] = await Promise.all([
    syncStatus(env),
    confirmedBrake(env),
    c.ready ? artistName(c).catch(() => undefined) : null,
  ]);
  return {
    config: publicConfig,
    licenseTerms: licenseTerms(),
    artistName: profile?.name ?? null,
    artistNameUpdatedAt: profile?.updatedAt ?? null,
    artistNameUnavailable: profile === undefined,
    braked,
    works: works.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)),
    reviews: projection.reviews,
    sync: s,
  };
}
// Registration must come from confirmed history for this exact artist/network configuration.
export async function websiteRegistration(env: Env) {
  const c = config(env);
  const state = await env.DB.prepare('SELECT identity FROM catalog_state WHERE id=1').first<{
    identity: string;
  }>();
  const usable = state?.identity === catalogIdentity(c);
  const rows = usable
    ? await env.DB.prepare(
        "SELECT payload FROM events WHERE tag='website_set' ORDER BY id DESC",
      ).all<{ payload: string }>()
    : { results: [] };
  const prior = rows.results
    .map((row) => JSON.parse(row.payload))
    .find((event) => event.artist === c.artist && String(event.website_id) === c.websiteId);
  const url: string | null = prior?.url ?? null;
  // Recorded registration remains visible while newer history is catching up.
  // Publication separately requires complete sync before trusting this state.
  const registered = Boolean(url === c.origin);
  const timestamp = prior?.timestamp;
  const date =
    timestamp == null
      ? null
      : new Date(/^\d+$/.test(String(timestamp)) ? Number(timestamp) * 1000 : timestamp);
  const registeredAt =
    registered && date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  return { url, registered, registeredAt };
}
export const getWork = (data: Catalog, kind: string, id: string) => {
  const w = data.works.find((w) => w.kind === kind && w.id === id);
  ensure(w, 'This work has not been published on this site.', 404);
  return w!;
};
export function metadata(data: Catalog, w: Work) {
  return {
    schema: `art-sale/${w.kind}@1`,
    artist: data.config.artist,
    [`${w.kind}_id`]: w.id,
    previews: w.preview
      ? [{ url: new URL(w.preview, data.config.origin).href, kind: 'image', alt: w.title }]
      : [],
    promotional_images: `${data.config.origin}/api/promos/${w.kind}/${w.id}`,
    long_description: w.long_description ?? '',
    tags: w.tags ?? [],
    // The public description is not an R2 key, download URL or entitlement.
    ...(w.kind === 'listing'
      ? { file_summary: w.file_summary ?? '', replaces: w.replaces, replaced_by: w.replaced_by }
      : { order: w.members ?? [] }),
    license_terms: `${data.config.origin}/terms`,
    updated_at: data.sync.updated,
  };
}
