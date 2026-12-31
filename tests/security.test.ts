import checksumMigration from '../migrations/0006_export_checksums.sql?raw';
import priceMigration from '../migrations/0005_exhibition_prices.sql?raw';
import termsMigration from '../migrations/0004_site_license_terms.sql?raw';
import promoMigration from '../migrations/0003_promo_files.sql?raw';
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { InMemorySigner } from '@taquito/signer';
import { b58Encode, PrefixV2 } from '@taquito/utils';
import worker from '../src/worker/index';
import migration from '../migrations/0001_initial.sql?raw';
import sourceMigration from '../migrations/0002_catalog_sources.sql?raw';
import type { Env } from '../src/worker/env';
import { utf8Hex } from '../src/shared/model';
let signer: InMemorySigner, address: string, publicKey: string, live: Env;
const origin = 'https://studio.example';
const request = (path: string, body?: unknown, cookie?: string, requestOrigin = origin) =>
  new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json', Origin: requestOrigin }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const call = (path: string, body?: unknown, cookie?: string) =>
  worker.fetch(request(path, body, cookie), live);
async function signIn(role = 'buyer') {
  const challenge = (await (await call('/api/auth/challenge', { address, role })).json()) as any;
  const sig = await signer.sign(challenge.payload);
  const r = await call('/api/auth/verify', {
    id: challenge.id,
    publicKey,
    signature: sig.prefixSig,
  });
  expect(r.status).toBe(200);
  return { cookie: r.headers.get('Set-Cookie')!.split(';')[0], challenge, sig };
}
beforeAll(async () => {
  signer = await InMemorySigner.fromSecretKey(
    b58Encode(new Uint8Array(32).fill(7), PrefixV2.Ed25519Seed),
  );
  address = await signer.publicKeyHash();
  publicKey = await signer.publicKey();
  live = {
    ...env,
    SESSION_SECRET: 'test-secret-at-least-32-characters-long',
    SITE_CONFIG: JSON.stringify({
      name: 'Test studio',
      artist: address,
      contract: 'KT1test',
      chainId: 'NetTest',
      rpc: 'https://rpc.example',
      indexer: 'https://api.indexer.example',
      origin,
      websiteId: '0',
      inventoryPage: '/private-stockroom',
    }),
  } as Env;
  await live.DB.exec(migration);
  await live.DB.exec(sourceMigration);
  await live.DB.exec(promoMigration);
  await live.DB.exec(termsMigration);
  await live.DB.exec(checksumMigration);
});
beforeEach(async () => {
  await live.DB.batch(
    [
      'export_checksums',
      'site_license_terms',
      'work_promo_files',
      'promo_files',
      'challenges',
      'sessions',
      'events',
      'files',
      'downloads',
      'drafts',
      'rate_limits',
    ].map((t) => live.DB.prepare(`DELETE FROM ${t}`)),
  );
  vi.restoreAllMocks();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network disabled in tests'));
});
describe('authentication and routing', () => {
  it('requires authentication before any direct original request', async () => {
    expect((await call('/download/0/file')).status).toBe(401);
    expect((await call('/private-stockroom/api/status')).status).toBe(401);
  });
  it('verifies a real Tezos signature, consumes nonce once and revokes logout', async () => {
    const { cookie, challenge, sig } = await signIn();
    expect(((await (await call('/api/session', undefined, cookie)).json()) as any).address).toBe(
      address,
    );
    expect(
      (await call('/api/auth/verify', { id: challenge.id, publicKey, signature: sig.prefixSig }))
        .status,
    ).toBe(401);
    expect((await call('/api/auth/logout', {}, cookie)).headers.get('Set-Cookie')).toContain(
      'Max-Age=0',
    );
    expect((await call('/api/library', undefined, cookie)).status).toBe(401);
  });
  it('rejects cross-origin sign-in and forged cookies', async () => {
    expect(
      (
        await worker.fetch(
          request(
            '/api/auth/challenge',
            { address, role: 'buyer' },
            undefined,
            'https://other.example',
          ),
          live,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          '/private-stockroom/api/status',
          undefined,
          'gam_session=' + 'a'.repeat(64) + '.' + 'b'.repeat(64),
        )
      ).status,
    ).toBe(401);
  });
  it('rejects a changed signed payload and concurrent nonce replay', async () => {
    const challenge = (await (
      await call('/api/auth/challenge', { address, role: 'buyer' })
    ).json()) as any;
    const bad = await signer.sign(challenge.payload + '00');
    expect(
      (await call('/api/auth/verify', { id: challenge.id, publicKey, signature: bad.prefixSig }))
        .status,
    ).toBe(401);
    const good = await signer.sign(challenge.payload);
    const responses = await Promise.all([
      call('/api/auth/verify', { id: challenge.id, publicKey, signature: good.prefixSig }),
      call('/api/auth/verify', { id: challenge.id, publicKey, signature: good.prefixSig }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 401]);
  });
  it('buyer sessions do not confer artist admin, even for the artist address', async () => {
    const { cookie } = await signIn();
    expect((await call('/private-stockroom/api/status', undefined, cookie)).status).toBe(403);
  });
  it('does not allow public route fallback to hide unknown API/download paths', async () => {
    expect((await call('/api/missing')).status).toBe(404);
    expect((await call('/download/not-a-number')).status).toBe(404);
  });
  it('keeps public metadata CORS separate from private routes', async () => {
    const r = await call('/listings.json');
    expect(r.status).toBe(200);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await call('/api/session')).headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
function rpcLicense(personal = '1', exhibition = '0', braked = false) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/chain_id')) return Response.json('NetTest');
    if (url.endsWith('/header')) return Response.json({ level: 100 });
    if (url.endsWith('/run_script_view') && JSON.parse(String(init?.body)).view === 'is_braked')
      return Response.json({ data: { prim: braked ? 'True' : 'False' } });
    if (url.endsWith('/run_script_view'))
      return Response.json({
        data: { prim: 'Pair', args: [{ int: personal }, { int: exhibition }, { int: '80' }] },
      });
    throw new Error('Unexpected RPC request ' + url);
  });
}
async function seedWork() {
  const hash = 'ab'.repeat(32);
  await live.DB.prepare('INSERT INTO events(id,level,tag,payload) VALUES(1,1,?,?)')
    .bind(
      'listed',
      JSON.stringify({
        artist: address,
        listing_id: 0,
        title: utf8Hex('Original'),
        description: '',
        item_type: utf8Hex('image'),
        personal_price: 1000000,
        exhibition_price: 0,
        website_id: 0,
        active: false,
        file_hash: hash,
      }),
    )
    .run();
  await live.ART_BUCKET.put('private/original', new TextEncoder().encode('the exact original'));
  await live.DB.prepare('INSERT INTO files VALUES(?,?,?,?,?,?,?)')
    .bind('0', 'private/original', '夜.png', 'image/png', 18, hash, Date.now())
    .run();
}
describe('private delivery', () => {
  it('reports current ownership for the signed-in buyer, including closed sales and repeat purchases', async () => {
    await seedWork();
    expect((await call('/api/ownership/listing/0')).status).toBe(401);
    const { cookie } = await signIn();
    rpcLicense('2', '1');
    const owned = await call('/api/ownership/listing/0', undefined, cookie);
    expect(owned.status).toBe(200);
    expect(await owned.json()).toMatchObject({
      access: true,
      viaCollection: false,
      license: { personal: '2', exhibition: '1' },
    });
    rpcLicense('0', '0');
    expect(await (await call('/api/ownership/listing/0', undefined, cookie)).json()).toMatchObject({
      access: false,
    });
  });
  it('lets the authenticated artist inspect and download their own original without a purchase', async () => {
    await seedWork();
    const { cookie } = await signIn('admin');
    rpcLicense('0', '0');
    const page = await call('/api/download/0', undefined, cookie);
    expect(page.status).toBe(200);
    expect(((await page.json()) as any).file.name).toBe('夜.png');
    const file = await call('/download/0/file', undefined, cookie);
    expect(file.status).toBe(200);
    expect(await file.text()).toBe('the exact original');
  });
  it('serves exact bytes for an existing license even when the listing is closed', async () => {
    await seedWork();
    const { cookie } = await signIn();
    rpcLicense();
    const r = await call('/download/0/file', undefined, cookie);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('the exact original');
    expect(r.headers.get('Cache-Control')).toBe('private, no-store, no-transform');
    expect(r.headers.get('Content-Disposition')).toContain("filename*=UTF-8''");
  });
  it('keeps active snapshots and direct licensed downloads when the artist is braked', async () => {
    await seedWork();
    await live.DB.prepare(
      "UPDATE events SET payload=json_set(payload,'$.active',json('true')) WHERE id=1",
    ).run();
    const { cookie } = await signIn();
    rpcLicense('1', '0', true);
    expect(await (await call('/api/catalog')).json()).toMatchObject({
      braked: true,
      works: [{ id: '0', active: true }],
    });
    expect(await (await call('/api/ownership/listing/0', undefined, cookie)).json()).toMatchObject({
      access: true,
      viaCollection: false,
    });
    const file = await call('/download/0/file', undefined, cookie);
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe('the exact original');
    rpcLicense('0', '0', true);
    expect((await call('/download/0/file', undefined, cookie)).status).toBe(403);
  });
  it('rejects an unlicensed wallet and keeps object keys out of metadata', async () => {
    await seedWork();
    const { cookie } = await signIn();
    rpcLicense('0');
    expect((await call('/download/0/file', undefined, cookie)).status).toBe(403);
    const r = await call('/listing/0/listing.json');
    expect(await r.text()).not.toContain('private/original');
  });
  it('fails closed when the RPC is unavailable', async () => {
    await seedWork();
    const { cookie } = await signIn();
    expect((await call('/download/0/file', undefined, cookie)).status).toBe(503);
  });
});

describe('collection authorization', () => {
  async function collection() {
    await seedWork();
    await live.DB.prepare('INSERT INTO events VALUES(2,1,?,?)')
      .bind(
        'collection_set',
        JSON.stringify({
          artist: address,
          collection_id: 0,
          title: utf8Hex('Collection'),
          description: '',
          personal_price: 1000,
          exhibition_price: 0,
          website_id: 0,
          active: false,
        }),
      )
      .run();
    await live.DB.prepare('INSERT INTO events VALUES(3,1,?,?)')
      .bind(
        'collection_item_set',
        JSON.stringify({ artist: address, collection_id: 0, listing_id: 0, included: true }),
      )
      .run();
  }
  function views(isMember: boolean) {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/chain_id')) return Response.json('NetTest');
      if (url.endsWith('/header')) return Response.json({ level: 100 });
      const req = JSON.parse(String(init?.body));
      if (req.view === 'is_braked') return Response.json({ data: { prim: 'True' } });
      if (req.view === 'in_collection')
        return Response.json({ data: { prim: isMember ? 'True' : 'False' } });
      const isCollection = req.input.args[2].prim === 'Right';
      return Response.json({
        data: {
          prim: 'Pair',
          args: [{ int: isCollection ? '1' : '0' }, { int: '0' }, { int: '80' }],
        },
      });
    });
  }
  it('grants a collection holder access to a current member, including a closed collection', async () => {
    await collection();
    const { cookie } = await signIn();
    views(true);
    const r = await call('/download/0/file', undefined, cookie);
    expect(r.status).toBe(200);
    await r.arrayBuffer();
  });
  it('retains library, collection and exact file access after retirement', async () => {
    await collection();
    const { cookie } = await signIn();
    views(true);
    expect(await (await call('/api/catalog')).json()).toMatchObject({ braked: true });
    const owned = await call('/api/ownership/listing/0', undefined, cookie);
    expect(await owned.json()).toMatchObject({ access: true, viaCollection: true });
    const library = await call('/api/library', undefined, cookie);
    const { entries } = (await library.json()) as any;
    expect(entries.find((e: any) => e.kind === 'listing')).toMatchObject({ viaCollection: true });
    expect(entries.find((e: any) => e.kind === 'collection')).toMatchObject({
      viaCollection: false,
    });
    expect(entries.map((e: any) => e.kind).sort()).toEqual(['collection', 'listing']);
    const page = await call('/api/download/collection/0', undefined, cookie);
    expect(await page.json()).toMatchObject({ members: [{ id: '0' }] });
    const file = await call('/download/0/file', undefined, cookie);
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe('the exact original');
    views(false);
    expect((await call('/download/0/file', undefined, cookie)).status).toBe(403);
  });
  it('a stale local membership mirror never grants access after onchain removal', async () => {
    await collection();
    const { cookie } = await signIn();
    views(false);
    expect((await call('/download/0/file', undefined, cookie)).status).toBe(403);
  });
});
describe('artist file publishing', () => {
  it('requires an artist session and checks origin for mutations', async () => {
    const { cookie } = await signIn('admin');
    expect(
      (
        await worker.fetch(
          request('/private-stockroom/api/preview', {}, cookie, 'https://other.example'),
          live,
        )
      ).status,
    ).toBe(403);
  });
  it('uploads multipart originals, computes SHA-256 on the server and prevents replacement', async () => {
    const { cookie } = await signIn('admin');
    const start = (await (
      await call(
        '/private-stockroom/api/upload/start',
        { id: '7', name: 'original.bin', type: 'application/octet-stream' },
        cookie,
      )
    ).json()) as any;
    const bytes = new TextEncoder().encode('original file bytes');
    const part = await worker.fetch(
      new Request(`${origin}/private-stockroom/api/upload/${start.token}/part?number=1`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie },
        body: bytes,
      }),
      live,
    );
    expect(part.status).toBe(200);
    const done = await call(
      `/private-stockroom/api/upload/${start.token}/complete`,
      { parts: [await part.json()] },
      cookie,
    );
    expect(done.status).toBe(200);
    const expected = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    expect(((await done.json()) as any).hash).toBe(expected);
    expect(
      (
        await call(
          '/private-stockroom/api/upload/start',
          { id: '7', name: 'changed.bin', type: 'application/octet-stream' },
          cookie,
        )
      ).status,
    ).toBe(409);
  });
  it('rejects active preview content and invalid IDs', async () => {
    const { cookie } = await signIn('admin');
    const r = await worker.fetch(
      new Request(origin + '/private-stockroom/api/preview', {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'image/svg+xml' },
        body: '<svg/>',
      }),
      live,
    );
    expect(r.status).toBe(400);
    expect(
      (
        await call(
          '/private-stockroom/api/upload/start',
          { id: '-1', name: 'x', type: 'image/png' },
          cookie,
        )
      ).status,
    ).toBe(400);
  });
  it('serves a public HTML download page while keeping metadata and bytes authenticated', async () => {
    const pageEnv = {
      ...live,
      ASSETS: {
        fetch: async () =>
          new Response(
            '<html><head><title>Shop</title></head><body><div id="root">Website</div></body></html>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      },
    } as unknown as Env;
    for (const path of ['/download/0', '/download/collection/0']) {
      const r = await worker.fetch(
        new Request(origin + path, { headers: { Accept: 'text/html' } }),
        pageEnv,
      );
      expect(r.status).toBe(200);
      expect(r.headers.get('Content-Type')).toContain('text/html');
      expect(r.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await r.text()).not.toContain('private/original');
    }
    expect((await call('/api/download/0')).status).toBe(401);
    expect((await call('/download/0/file')).status).toBe(401);
    await seedWork();
    const { cookie } = await signIn();
    rpcLicense('0');
    const page = await worker.fetch(request('/download/0', undefined, cookie), pageEnv);
    expect(page.headers.get('Content-Type')).toContain('text/html');
    expect((await call('/api/download/0', undefined, cookie)).status).toBe(403);
    expect((await call('/download/0/file', undefined, cookie)).status).toBe(403);
  });
});

describe('custom Inventory routing', () => {
  const pageEnv = () =>
    ({
      ...live,
      ASSETS: {
        fetch: async () =>
          new Response(
            '<!doctype html><html><head><title>Shop</title></head><body>Public shop</body></html>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      },
    }) as unknown as Env;
  it.each(
    [
      '',
      '/account',
      '/new-art',
      '/new-art/collection',
      '/promo-photos',
      '/website',
      '/edit/listing/1',
      '/edit/collection/1',
    ].map((path) => '/private-stockroom' + path),
  )('serves %s without indexing or caching', async (path) => {
    const response = await worker.fetch(request(path), pageEnv());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(await response.text()).toContain('name="gam-inventory-page" content="true"');
  });
  it('returns 404 for conventional pages and the old fixed admin APIs', async () => {
    for (const path of [
      '/admin',
      '/admin/',
      '/inventory',
      '/api/admin/status',
      '/private-stockroom/other',
      '/private-stockroom/edit/listing/abc',
      '/private-stockroom/edit/unknown/1',
      '/private-stockroom/website/other',
      '/private-stockroom/account/api/status',
    ]) {
      expect((await worker.fetch(request(path), pageEnv())).status).toBe(404);
    }
    expect((await call('/api/admin/sync', {})).status).toBe(404);
  });
  it('does not expose Inventory paths in public catalog, session, index or shop HTML', async () => {
    for (const path of ['/api/catalog', '/api/session', '/listings.json', '/']) {
      const response = await worker.fetch(request(path), pageEnv());
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toContain('/private-stockroom');
      expect(text).not.toContain('inventoryPage');
      expect(text).not.toContain('gam-inventory-page');
    }
  });
  it('changing inventoryPage disables the old page and API routes', async () => {
    const moved = {
      ...pageEnv(),
      SITE_CONFIG: JSON.stringify({
        ...JSON.parse(live.SITE_CONFIG),
        inventoryPage: '/new-stockroom-42',
      }),
    };
    const oldPage = await worker.fetch(request('/private-stockroom'), moved);
    expect(await oldPage.text()).not.toContain('gam-inventory-page');
    expect((await worker.fetch(request('/private-stockroom/api/status'), moved)).status).toBe(404);
    const newPage = await worker.fetch(request('/new-stockroom-42'), moved);
    expect(await newPage.text()).toContain('gam-inventory-page');
    expect((await worker.fetch(request('/new-stockroom-42/api/status'), moved)).status).toBe(401);
  });
  it('requires artist authorization even when someone knows the Inventory path', async () => {
    const { cookie } = await signIn();
    expect((await call('/private-stockroom/api/status', undefined, cookie)).status).toBe(403);
    const admin = await signIn('admin');
    expect((await call('/private-stockroom/api/status', undefined, admin.cookie)).status).toBe(200);
  });
});

it.each([undefined, null, ''])(
  'Inventory disabled (%s) preserves buyer sign-in and hides management',
  async (inventoryPage) => {
    const isolated = {
      ...live,
      SITE_CONFIG: JSON.stringify({ ...JSON.parse(live.SITE_CONFIG), inventoryPage }),
    };
    const invoke = (path: string, body?: unknown) => worker.fetch(request(path, body), isolated);
    expect((await invoke('/private-stockroom/api/status')).status).toBe(404);
    expect((await invoke('/api/admin/status')).status).toBe(404);
    const admin = await invoke('/api/auth/challenge', { address, role: 'admin' });
    expect(admin.status).toBe(404);
    const challenge = (await (
      await invoke('/api/auth/challenge', { address, role: 'buyer' })
    ).json()) as any;
    const signature = await signer.sign(challenge.payload);
    expect(
      (
        await invoke('/api/auth/verify', {
          id: challenge.id,
          publicKey,
          signature: signature.prefixSig,
        })
      ).status,
    ).toBe(200);
    const catalog = await invoke('/api/catalog');
    expect(catalog.status).toBe(200);
    const data = (await catalog.json()) as any;
    expect(data.config.ready).toBe(true);
    expect(data.config.inventoryPage).toBeUndefined();
  },
);
it('rejects a challenge from another execution origin sharing the same database', async () => {
  const challenge = (await (
    await call('/api/auth/challenge', { address, role: 'buyer' })
  ).json()) as any;
  const signature = await signer.sign(challenge.payload);
  const localOrigin = 'http://localhost:5173';
  const local = {
    ...live,
    SITE_CONFIG: JSON.stringify({ ...JSON.parse(live.SITE_CONFIG), requestOrigin: localOrigin }),
  };
  const response = await worker.fetch(
    new Request(localOrigin + '/api/auth/verify', {
      method: 'POST',
      headers: { Origin: localOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: challenge.id, publicKey, signature: signature.prefixSig }),
    }),
    local,
  );
  expect(response.status).toBe(401);
});

describe('optional onchain artist name', () => {
  it('shows the current name and follows independent name changes without listing events', async () => {
    let name: string | null = 'Night Studio ✓';
    let timestamp: { string: string } | { int: string } | null = null;
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/chain_id')) return Response.json('NetTest');
      if (url.endsWith('/head/header')) return Response.json({ level: 100, hash: 'B100' });
      if (url.endsWith('/storage'))
        return Response.json({ prim: 'Pair', args: [{ int: '4' }, { int: '5' }] });
      if (url.endsWith('/pack_data'))
        return Response.json({
          packed: '050a000000160000b2e19a9e74440d86c59f13dab8a18ff873e889ea',
        });
      if (url.includes('/blocks/B100/context/big_maps/4/expr'))
        return name === null
          ? new Response(null, { status: 404 })
          : Response.json(
              timestamp
                ? { prim: 'Pair', args: [{ bytes: utf8Hex(name) }, timestamp] }
                : { bytes: utf8Hex(name) },
            );
      throw new Error('Unexpected RPC request');
    });
    const read = async () => (await call('/api/catalog')).json();
    expect(await read()).toMatchObject({
      artistName: name,
      artistNameUpdatedAt: null,
      artistNameUnavailable: false,
    });
    name = "fg&3😍'!";
    timestamp = { string: '2026-06-11T19:05:00-05:00' };
    expect(await read()).toMatchObject({
      artistName: name,
      artistNameUpdatedAt: '2026-06-12T00:05:00.000Z',
      artistNameUnavailable: false,
    });
    timestamp = { int: '1781222700' };
    expect(await read()).toMatchObject({
      artistName: name,
      artistNameUpdatedAt: '2026-06-12T00:05:00.000Z',
    });
    timestamp = { string: 'invalid' };
    expect(await read()).toMatchObject({
      artistName: null,
      artistNameUpdatedAt: null,
      artistNameUnavailable: true,
    });
    name = null;
    expect(await (await call('/api/catalog')).json()).toMatchObject({
      artistName: null,
      artistNameUnavailable: false,
    });
  });
  it('keeps the catalog available when the optional name cannot be read', async () => {
    const response = await call('/api/catalog');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ artistName: null, artistNameUnavailable: true });
  });
});

describe('independent promotional library', () => {
  async function upload(cookie: string) {
    const r = await worker.fetch(
      new Request(origin + '/private-stockroom/api/promo/upload?name=promo.png', {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'image/png' },
        body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      }),
      live,
    );
    expect(r.status).toBe(200);
    return (await r.json()) as any;
  }
  it('requires artist authorization and same origin for promotional writes', async () => {
    expect((await call('/private-stockroom/api/promo/list', {})).status).toBe(401);
    const buyer = await signIn();
    expect((await call('/private-stockroom/api/promo/list', {}, buyer.cookie)).status).toBe(403);
    const artist = await signIn('admin');
    expect(
      (
        await worker.fetch(
          request('/private-stockroom/api/promo/list', {}, artist.cookie, 'https://other.example'),
          live,
        )
      ).status,
    ).toBe(403);
  });
  it('uploads without a work or sale, reuses images, updates cover and captions, and unlinks without deleting', async () => {
    const { cookie } = await signIn('admin');
    const first = await upload(cookie),
      second = await upload(cookie);
    expect((await call(first.url)).status).toBe(200);
    expect(
      ((await (await call('/private-stockroom/api/promo/list', {}, cookie)).json()) as any).files,
    ).toHaveLength(2);
    for (const [kind, work_id, id] of [
      ['listing', '0', first.id],
      ['listing', '0', second.id],
      ['collection', '4', first.id],
    ]) {
      expect(
        (await call('/private-stockroom/api/promo/link', { kind, work_id, id }, cookie)).status,
      ).toBe(200);
    }
    await call(
      '/private-stockroom/api/promo/cover',
      { kind: 'listing', work_id: '0', id: second.id },
      cookie,
    );
    await call(
      '/private-stockroom/api/promo/caption',
      { id: second.id, alt: 'Studio detail' },
      cookie,
    );
    await seedWork();
    const r = await call('/api/promos/listing/0');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const page = (await r.json()) as any;
    expect(page.files.map((f: any) => f.id)).toEqual([second.id, first.id]);
    expect(page.files[0].alt).toBe('Studio detail');
    expect(JSON.stringify(page)).not.toContain('object_key');
    const catalog = (await (await call('/api/catalog')).json()) as any;
    expect(catalog.works[0].preview).toBe(second.url);
    expect(
      (await call('/private-stockroom/api/promo/delete', { id: first.id }, cookie)).status,
    ).toBe(409);
    await call(
      '/private-stockroom/api/promo/unlink',
      { kind: 'listing', work_id: '0', id: second.id },
      cookie,
    );
    expect((await call(second.url)).status).toBe(200);
    expect(((await (await call('/api/catalog')).json()) as any).works[0].preview).toBe(first.url);
    expect((await call('/api/promos/collection/4')).status).toBe(404);
  });
  it('pages through more than 100 linked files without truncation or private references', async () => {
    await seedWork();
    for (let i = 0; i < 130; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      await live.DB.batch([
        live.DB.prepare('INSERT INTO promo_files VALUES(?,?,?,?,?,?,?)').bind(
          id,
          id,
          'promo.png',
          'image/png',
          8,
          '',
          i,
        ),
        live.DB.prepare(
          "INSERT INTO work_promo_files(kind,work_id,promo_id) VALUES('listing','0',?)",
        ).bind(id),
      ]);
    }
    let after: string | null = null;
    const ids: string[] = [];
    do {
      const r = await call(`/api/promos/listing/0${after ? `?after=${after}` : ''}`);
      expect(r.status).toBe(200);
      const p = (await r.json()) as any;
      expect(p.files.length).toBeLessThanOrEqual(25);
      ids.push(...p.files.map((f: any) => f.id));
      after = p.next;
    } while (after);
    expect(ids).toHaveLength(130);
    expect(new Set(ids).size).toBe(130);
    expect((await call('/api/promos/listing/0?after=nope')).status).toBe(400);
  });
  it('migrates legacy previews once and does not resurrect removed images', async () => {
    const preview = '/previews/00000000-0000-4000-8000-000000000000';
    await live.DB.prepare("INSERT INTO drafts VALUES('listing','8',?)")
      .bind(JSON.stringify({ preview, title: 'Legacy' }))
      .run();
    await live.DB.exec(promoMigration);
    const link = (await live.DB.prepare(
      "SELECT * FROM work_promo_files WHERE work_id='8'",
    ).first()) as any;
    expect(link.promo_id).toBe(preview.slice(10));
    await live.DB.prepare("DELETE FROM work_promo_files WHERE work_id='8'").run();
    await live.DB.exec(promoMigration);
    expect(
      await live.DB.prepare("SELECT * FROM work_promo_files WHERE work_id='8'").first(),
    ).toBeNull();
    const draft = (await live.DB.prepare("SELECT data FROM drafts WHERE id='8'").first()) as any;
    expect(JSON.parse(draft.data)).toEqual({ title: 'Legacy' });
  });
});

it('migrates saved draft and sample event prices once without replacing current values', async () => {
  const old = JSON.stringify({ commercial_price: '9007199254740995', title: 'Saved' });
  await live.DB.prepare("INSERT INTO drafts(kind,id,data) VALUES('listing','0',?)").bind(old).run();
  await live.DB.prepare("INSERT INTO events(id,level,tag,payload) VALUES(1,0,'collection_set',?)")
    .bind(old)
    .run();
  await live.DB.exec(priceMigration);
  await live.DB.exec(priceMigration);
  const expected = { exhibition_price: '9007199254740995', title: 'Saved' };
  for (const query of [
    "SELECT data FROM drafts WHERE id='0'",
    'SELECT payload FROM events WHERE id=1',
  ]) {
    const row = await live.DB.prepare(query).first();
    expect(JSON.parse(String(Object.values(row!)[0]))).toEqual(expected);
  }
});

describe('static display license', () => {
  it('publishes the source unchanged and ignores legacy database wording', async () => {
    const { default: terms } = await import('../public/terms.md?raw');
    await live.DB.prepare('INSERT INTO site_license_terms VALUES(?,?,?)')
      .bind('legacy-site', 'Old personal terms', 'Old second-tier terms')
      .run();
    await seedWork();
    await live.DB.prepare("INSERT INTO drafts(kind,id,data) VALUES('listing','0',?)")
      .bind(JSON.stringify({ terms: 'Legacy per-artwork terms', long_description: 'Still shown' }))
      .run();
    const data = (await (await call('/api/catalog')).json()) as any;
    expect(data.licenseTerms).toBe(terms);
    expect(terms).toContain('## Shared License Terms');
    expect(terms).toContain('#### A. Personal Display Tier');
    expect(terms).toContain('#### B. Exhibition Display Tier');
    expect(data.works[0].long_description).toBe('Still shown');
    expect(data.works[0]).not.toHaveProperty('terms');
    const { metadata } = await import('../src/worker/catalog');
    for (const kind of ['listing', 'collection'] as const) {
      expect(metadata(data, { kind, id: '1' } as any).license_terms).toBe(origin + '/terms');
    }
    const raw = await call('/terms.md');
    expect(raw.status).toBe(200);
    expect(raw.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(raw.headers.get('Cache-Control')).toBe('no-store');
    const date = terms.match(/^Last updated: (\d{4}-\d{2}-\d{2})$/m)?.[1];
    expect(date).toBeDefined();
    expect(raw.headers.get('Content-Disposition')).toContain(
      `filename="Test-studio-display-license-terms-${date}.md"`,
    );
    expect(await raw.text()).toBe(terms);
    const head = await worker.fetch(new Request(origin + '/terms.md', { method: 'HEAD' }), live);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    const page = await worker.fetch(request('/terms'), {
      ...live,
      ASSETS: {
        fetch: async () => new Response('<html><head></head><body>Website</body></html>'),
      } as unknown as Fetcher,
    });
    expect(page.status).toBe(200);
    expect(page.headers.get('Cache-Control')).toBe('private, no-store');
    const old = await call('/license-terms');
    expect(old.status).toBe(308);
    expect(old.headers.get('Location')).toBe('/terms');
  });
  it('has no Inventory write endpoint', async () => {
    const { cookie } = await signIn('admin');
    expect(
      (
        await call(
          '/private-stockroom/api/license-terms',
          {
            personal: 'Replacement terms',
            exhibition: 'Replacement terms',
          },
          cookie,
        )
      ).status,
    ).toBe(404);
  });
});

it('keeps international site names without unsafe filename characters', async () => {
  const { termsDisposition } = await import('../src/worker/license-terms');
  const header = termsDisposition('../"東京 / Art"\r\n');
  expect(decodeURIComponent(header)).toContain("filename*=UTF-8''東京-Art-display-license-terms-");
  expect(header).not.toMatch(/[\/\r\n]/);
});

it('streams an admin-only catalog with relative file paths and full content checksums', async () => {
  const path = '/private-stockroom/api/export';
  expect((await call(path)).status).toBe(401);
  expect((await call(path, undefined, (await signIn()).cookie)).status).toBe(403);
  const { cookie } = await signIn('admin');
  await live.ART_BUCKET.put('private-key', 'abc');
  await live.PREVIEWS.put('preview-key', 'abc');
  await live.DB
    .exec(`INSERT INTO files VALUES('7','private-key','photo.jpg','image/jpeg',3,'digest',1);
INSERT INTO promo_files VALUES('abc','preview-key','cover.jpg','image/jpeg',0,'cover',1);
INSERT INTO work_promo_files(kind,work_id,promo_id) VALUES('collection','2','abc');
INSERT INTO drafts VALUES('collection','2','{"members":["7"]}');
INSERT INTO events VALUES(1,1,'listed','{"listing_id":"7","website_id":"0","title":"41","active":false}');
INSERT INTO events VALUES(2,1,'collection_set','{"collection_id":"2","website_id":"0","title":"42"}');`);
  const response = await call(path, undefined, cookie);
  expect(response.headers.get('Content-Disposition')).toMatch(
    /attachment; filename="Test-studio-.*Z.json"/,
  );
  const raw = await response.text();
  expect(raw).not.toMatch(/private-key|preview-key|private-stockroom|rpc.example/);
  const data = JSON.parse(raw);
  expect(data).toMatchObject({
    version: 1,
    listings: [{ id: '7', title: 'A', active: false }],
    collections: [{ id: '2', title: 'B' }],
    drafts: [{ kind: 'collection', id: '2', members: ['7'] }],
  });
  expect(data.config).toBeUndefined();
  expect(data.files[0]).toMatchObject({
    path: 'originals/7/photo.jpg',
    sha256: 'digest',
    listing_id: '7',
  });
  expect(data.files[1]).toMatchObject({ alt: 'cover', links: [{ kind: 'collection', id: '2' }] });
  for (const file of data.files)
    expect(file).toMatchObject({ size: 3, md5: '900150983cd24fb0d6963f7d28e17f72' });
});
