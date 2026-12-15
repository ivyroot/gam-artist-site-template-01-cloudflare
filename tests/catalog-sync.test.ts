import termsMigration from '../migrations/0004_site_license_terms.sql?raw';
import promoMigration from '../migrations/0003_promo_files.sql?raw';
import { beforeEach, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { InMemorySigner } from '@taquito/signer';
import { b58Encode, PrefixV2 } from '@taquito/utils';
import { Schema } from '@taquito/michelson-encoder';
import { config, type Env } from '../src/worker/env';
import { sync, syncStatus } from '../src/worker/sync';
import { catalog, project, websiteRegistration } from '../src/worker/catalog';
import { rpcEvents } from '../src/chain/events';
import worker from '../src/worker/index';
import { utf8Hex } from '../src/shared/model';
import initial from '../migrations/0001_initial.sql?raw';
import migration from '../migrations/0002_catalog_sources.sql?raw';
const artist = 'tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb';
let live: Env, head: number, blocks: Map<number, any>, calls: string[];
const settings = {
  name: 'Test',
  artist,
  contract: 'KT1gam',
  chainId: 'NetTest',
  rpc: 'https://rpc.example',
  indexer: '',
  catalogSource: 'rpc',
  catalogStartLevel: 1,
  origin: 'https://studio.example',
  websiteId: '0',
};
const field = (prim: string, name: string) => ({ prim, annots: [`%${name}`] });
function event(
  tag = 'website_set',
  payload: any = { artist, website_id: '0', url: settings.origin },
) {
  const fields =
    tag === 'emergency_braked'
      ? [field('address', 'artist'), field('timestamp', 'timestamp')]
      : tag === 'website_set'
        ? [field('address', 'artist'), field('nat', 'website_id'), field('string', 'url')]
        : [
            field('address', 'artist'),
            field('nat', 'listing_id'),
            field('bytes', 'title'),
            field('bytes', 'description'),
            field('bytes', 'item_type'),
            field('mutez', 'personal_price'),
            field('mutez', 'commercial_price'),
            field('nat', 'website_id'),
            field('bool', 'active'),
            field('bytes', 'file_hash'),
          ];
  const type = { prim: 'pair', args: fields };
  return {
    kind: 'event',
    source: settings.contract,
    tag,
    type,
    payload: new Schema(type).Encode(payload),
    result: { status: 'applied' },
  };
}
function block(level: number, events: any[] = []) {
  return {
    hash: `B${level}`,
    header: { level, predecessor: `B${level - 1}` },
    operations: [
      [],
      [],
      [],
      [
        {
          hash: `op${level}`,
          contents: [
            {
              kind: 'transaction',
              metadata: {
                operation_result: { status: 'applied' },
                internal_operation_results: events,
              },
            },
          ],
        },
      ],
    ],
  };
}
function setConfig(extra: any) {
  live.SITE_CONFIG = JSON.stringify({ ...JSON.parse(live.SITE_CONFIG), ...extra });
}
function rpc(input: RequestInfo | URL) {
  const url = String(input);
  calls.push(url);
  if (url.endsWith('/chain_id')) return Response.json('NetTest');
  if (url.endsWith('/head/header')) return Response.json({ level: head, hash: `B${head}` });
  if (url.endsWith('/run_script_view')) return Response.json({ data: { prim: 'False' } });
  const match = url.match(/\/blocks\/(B?\d+)(\/hash)?(?:\?.*)?$/);
  if (match) {
    const level = Number(match[1].replace('B', ''));
    const value =
      (match[1].startsWith('B')
        ? [...blocks.values()].find((b) => b.hash === match[1])
        : undefined) ??
      blocks.get(level) ??
      block(level);
    return Response.json(match[2] ? value.hash : value);
  }
  throw new Error(`Unexpected fetch ${url}`);
}
beforeEach(async () => {
  live = { ...env, SITE_CONFIG: JSON.stringify(settings) } as Env;
  await live.DB.exec(initial);
  await live.DB.exec(migration);
  await live.DB.exec(promoMigration);
  await live.DB.exec(termsMigration);
  await live.DB.batch(
    [
      'work_promo_files',
      'promo_files',
      'event_origins',
      'events',
      'catalog_state',
      'locks',
      'drafts',
      'files',
    ].map((t) => live.DB.prepare(`DELETE FROM ${t}`)),
  );
  await live.DB.prepare(
    'UPDATE sync SET cursor=0,level=0,block_hash=NULL,updated=NULL WHERE id=1',
  ).run();
  head = 8;
  blocks = new Map([[1, block(1, [event()])]]);
  calls = [];
  vi.restoreAllMocks();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => rpc(input));
});
it('recognizes website registration when SDK number constructors are minified', async () => {
  vi.spyOn(Schema.prototype, 'Execute').mockReturnValue({
    artist,
    website_id: { _isBigNumber: true, constructor: { name: 't' }, toFixed: () => '0' },
    url: settings.origin,
    timestamp: '2026-11-19T04:23:07.000Z',
  });
  await sync(live);
  expect(await websiteRegistration(live)).toEqual({
    registered: true,
    url: settings.origin,
    registeredAt: '2026-11-19T04:23:07.000Z',
  });
  const row = await live.DB.prepare("SELECT payload FROM events WHERE tag='website_set'").first<{
    payload: string;
  }>();
  expect(JSON.parse(row!.payload).website_id).toBe('0');
});
it('RPC readiness requires no TzKT and legacy configurations still require it', () => {
  expect(config(live).ready).toBe(true);
  setConfig({ catalogSource: 'tzkt' });
  expect(config(live).ready).toBe(false);
  setConfig({ catalogSource: undefined });
  expect(config(live).ready).toBe(false);
  setConfig({ indexer: 'https://indexer.example' });
  expect(config(live).ready).toBe(true);
});
it('scans empty blocks, resumes without duplicates and uses the same normalized projection as TzKT', async () => {
  const payload = {
    artist,
    listing_id: '9007199254740993',
    title: utf8Hex('Original ✓'),
    description: '',
    item_type: utf8Hex('image'),
    personal_price: '9007199254740995',
    commercial_price: '0',
    website_id: '0',
    active: true,
    file_hash: 'ab'.repeat(32),
  };
  blocks.set(2, block(2, [event('listed', payload)]));
  const result = await sync(live);
  expect(result).toMatchObject({
    level: 6,
    targetLevel: 6,
    complete: true,
    source: 'rpc',
    cursor: 2,
  });
  expect(calls.some((c) => c.includes('metadata=always'))).toBe(true);
  const fromRpc = await catalog(live);
  expect(fromRpc.works).toEqual(
    project([{ id: 2, level: 2, tag: 'listed', payload }], '0').works.map((w) => ({
      ...w,
      members: undefined,
      preview: undefined,
      long_description: undefined,
      order: undefined,
      replaces: undefined,
      replaced_by: undefined,
      tags: undefined,
      file_summary: undefined,
    })),
  );
  await sync(live);
  expect((await live.DB.prepare('SELECT COUNT(*) AS n FROM events').first<any>()).n).toBe(2);
  // Rebuild the same catalog using the existing TzKT endpoint contract.
  setConfig({ catalogSource: 'tzkt', indexer: 'https://indexer.example' });
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/v1/head')) return Response.json({ level: head, chainId: 'NetTest' });
    if (url.includes('/v1/contracts/events'))
      return Response.json([{ id: 200, level: 2, tag: 'listed', payload }]);
    return rpc(input);
  });
  expect(await sync(live)).toMatchObject({ source: 'tzkt', complete: true, cursor: 200 });
  expect((await catalog(live)).works).toEqual(fromRpc.works);
});
it('bounds RPC scans and resumes at the next block', async () => {
  head = 20;
  const r = await sync(live);
  expect(r).toMatchObject({ level: 6, targetLevel: 18, complete: false });
  calls = [];
  await sync(live);
  expect(calls.some((url) => url.includes('/blocks/7/hash'))).toBe(true);
  expect(calls.some((url) => url.includes('/blocks/1/hash'))).toBe(false);
  expect(await sync(live)).toMatchObject({ level: 18, complete: true });
});
it('does not consume failed/backtracked operations, other contracts or other artists', () => {
  const b = block(1, [
    event(),
    { ...event(), source: 'KT1other' },
    { ...event(), result: { status: 'backtracked' } },
    event('website_set', {
      artist: 'tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6',
      website_id: '0',
      url: 'https://other.example',
    }),
  ]);
  b.operations[3].push({
    hash: 'failed',
    contents: [
      {
        kind: 'transaction',
        metadata: {
          operation_result: { status: 'backtracked' },
          internal_operation_results: [event()],
        },
      },
    ],
  });
  expect(rpcEvents(b, config(live), 0)).toHaveLength(1);
});
it('missing receipts or interrupted reads leave an atomic checkpoint and retry safely', async () => {
  const bad = block(3);
  bad.operations[3][0].contents[0].metadata = 'too large';
  blocks.set(3, bad);
  await expect(sync(live)).rejects.toThrow(/receipts are unavailable/);
  expect(await syncStatus(live)).toMatchObject({
    level: 2,
    complete: false,
    error: expect.stringContaining('receipts'),
  });
  blocks.set(3, block(3));
  await sync(live);
  expect((await live.DB.prepare('SELECT COUNT(*) AS n FROM events').first<any>()).n).toBe(1);
  expect(await syncStatus(live)).toMatchObject({ level: 6, complete: true, error: null });
});
it('reorgs rebuild derived events while preserving drafts and originals', async () => {
  await sync(live);
  await live.DB.prepare("INSERT INTO drafts VALUES('listing','0','{}')").run();
  await live.ART_BUCKET.put('preserved', 'original');
  blocks.set(6, { ...block(6), hash: 'B6006' });
  blocks.set(
    1,
    block(1, [
      event('website_set', { artist, website_id: '0', url: 'https://replacement.example' }),
    ]),
  );
  await sync(live);
  const rows = await live.DB.prepare('SELECT payload FROM events').all<any>();
  expect(JSON.parse(rows.results[0].payload).url).toBe('https://replacement.example');
  expect(await live.DB.prepare('SELECT * FROM drafts').first()).toBeTruthy();
  expect(await (await live.ART_BUCKET.get('preserved'))?.text()).toBe('original');
});
it('chain reset to a lower head rebuilds and a wrong chain is rejected', async () => {
  await sync(live);
  head = 5;
  await sync(live);
  expect(await syncStatus(live)).toMatchObject({ level: 3, complete: true });
  setConfig({ chainId: 'NetWrong' });
  await expect(sync(live)).rejects.toThrow(/RPC network/);
});
it('changing source identity hides stale history then rebuilds, retaining off-chain metadata', async () => {
  blocks.set(
    2,
    block(2, [
      event('listed', {
        artist,
        listing_id: '0',
        title: utf8Hex('Old artist'),
        description: '',
        item_type: '',
        personal_price: '1',
        commercial_price: '0',
        website_id: '0',
        active: true,
        file_hash: 'ab'.repeat(32),
      }),
    ]),
  );
  await sync(live);
  expect((await catalog(live)).works).toHaveLength(1);
  setConfig({ artist: 'tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6' });
  expect((await catalog(live)).works).toEqual([]);
  await sync(live);
  expect((await live.DB.prepare('SELECT COUNT(*) AS n FROM events').first<any>()).n).toBe(0);
});
it('retains existing TzKT cursors on migration and validates the indexer chain', async () => {
  setConfig({ catalogSource: 'tzkt', catalogStartLevel: 0, indexer: 'https://indexer.example' });
  await live.DB.prepare("INSERT INTO events VALUES(123,1,'website_set',?)")
    .bind(JSON.stringify({ artist, website_id: '0', url: settings.origin }))
    .run();
  await live.DB.prepare("UPDATE sync SET cursor=123,level=1,block_hash='B1' WHERE id=1").run();
  let wrong = false;
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/v1/head'))
      return Response.json({ level: head, chainId: wrong ? 'Wrong' : 'NetTest' });
    if (url.includes('/v1/contracts/events')) {
      expect(new URL(url).searchParams.get('id.gt')).toBe('123');
      return Response.json([]);
    }
    return rpc(input);
  });
  await sync(live);
  expect((await live.DB.prepare('SELECT COUNT(*) AS n FROM events').first<any>()).n).toBe(1);
  wrong = true;
  await expect(sync(live)).rejects.toThrow(/indexer network/);
});
it('a full TzKT page remains incomplete and its next request uses the saved cursor', async () => {
  setConfig({ catalogSource: 'tzkt', indexer: 'https://indexer.example' });
  let pages = 0;
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/v1/head')) return Response.json({ level: head, chainId: 'NetTest' });
    if (url.includes('/v1/contracts/events')) {
      const cursor = Number(new URL(url).searchParams.get('id.gt'));
      pages++;
      return Response.json(
        pages <= 5
          ? Array.from({ length: 200 }, (_, i) => ({
              id: cursor + i + 1,
              level: 1,
              tag: 'website_set',
              payload: { artist, website_id: '0', url: settings.origin },
            }))
          : [],
      );
    }
    return rpc(input);
  });
  expect(await sync(live)).toMatchObject({ cursor: 1000, complete: false });
  expect(await sync(live)).toMatchObject({ cursor: 1000, complete: true });
});
it('a mid-scan reorganization invalidates derived history instead of advancing the checkpoint', async () => {
  let changed = false;
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/blocks/B1?')) changed = true;
    if (url.endsWith('/blocks/1/hash') && changed) return Response.json('replacement');
    return rpc(input);
  });
  await expect(sync(live)).rejects.toThrow(/reorganized/);
  expect((await live.DB.prepare('SELECT COUNT(*) AS n FROM events').first<any>()).n).toBe(0);
});
it('concurrent sync attempts respect the existing lease', async () => {
  await live.DB.prepare("INSERT INTO locks VALUES('sync','other',?)")
    .bind(Date.now() + 60000)
    .run();
  await expect(sync(live)).rejects.toThrow(/already running/);
});

async function artistSession() {
  const signer = await InMemorySigner.fromSecretKey(
    b58Encode(new Uint8Array(32).fill(9), PrefixV2.Ed25519Seed),
  );
  const address = await signer.publicKeyHash();
  setConfig({ artist: address, inventoryPage: '/test-stockroom' });
  live.SESSION_SECRET = 'catalog-test-session-secret-at-least-32-characters';
  const call = (path: string, body: any, cookie = '') =>
    worker.fetch(
      new Request(settings.origin + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: settings.origin, Cookie: cookie },
        body: JSON.stringify(body),
      }),
      live,
    );
  const challenge = (await (
    await call('/api/auth/challenge', { address, role: 'admin' })
  ).json()) as any;
  const verified = await call('/api/auth/verify', {
    id: challenge.id,
    publicKey: await signer.publicKey(),
    signature: (await signer.sign(challenge.payload)).prefixSig,
  });
  expect(verified.status).toBe(200);
  const cookie = verified.headers.get('Set-Cookie')!.split(';')[0];
  return { call, cookie, address };
}

it('website registration and publication cannot prepare against incomplete history, but artist names can', async () => {
  const { call, cookie } = await artistSession();
  head = 200;
  const named = await call('/test-stockroom/api/prepare/name', { name: 'Artist' }, cookie);
  expect(named.status).toBe(200);
  expect(((await named.json()) as any).transactions.map((tx: any) => tx.entrypoint)).toEqual([
    'set_name',
  ]);
  for (const action of ['website', 'work']) {
    const response = await call(
      `/test-stockroom/api/prepare/${action}`,
      { websiteId: '0', name: 'Artist' },
      cookie,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('catching up') });
  }
});

it('only confirmed registration for this artist, website ID and origin unlocks publishing', async () => {
  const { call, cookie, address } = await artistSession();
  blocks.clear();
  const work = {
    kind: 'collection',
    id: '0',
    website_id: '0',
    title: 'Collection',
    description: '',
    personal_price: '1',
    commercial_price: '0',
    active: false,
    members: [],
  };
  const publish = () => call('/test-stockroom/api/prepare/work', work, cookie);
  let response = await publish();
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: expect.stringContaining('Register this website'),
  });
  const registration = await call(
    '/test-stockroom/api/prepare/website',
    { websiteId: '0', name: 'Must not be applied' },
    cookie,
  );
  expect(registration.status).toBe(200);
  expect(((await registration.json()) as any).transactions.map((tx: any) => tx.entrypoint)).toEqual(
    ['set_website'],
  );
  // A different artist's registration must not unlock this artist's publishing.
  expect(await websiteRegistration(live)).toEqual({
    registered: false,
    url: null,
    registeredAt: null,
  });
  blocks.set(
    7,
    block(7, [event('website_set', { artist, website_id: '0', url: settings.origin })]),
  );
  head = 9; // The artist's own event below is not confirmed yet.
  blocks.set(
    8,
    block(8, [event('website_set', { artist: address, website_id: '0', url: settings.origin })]),
  );
  expect((await publish()).status).toBe(409);
  head = 10;
  expect((await publish()).status).toBe(200);
  expect(await websiteRegistration(live)).toEqual({
    registered: true,
    url: settings.origin,
    registeredAt: null,
  });
  // A later URL change must lock this deployment again.
  blocks.set(
    9,
    block(9, [
      event('website_set', { artist: address, website_id: '0', url: 'https://elsewhere.example' }),
    ]),
  );
  head = 11;
  response = await publish();
  expect(response.status).toBe(409);
  expect(await websiteRegistration(live)).toEqual({
    registered: false,
    url: 'https://elsewhere.example',
    registeredAt: null,
  });
  expect(
    (await call('/test-stockroom/api/prepare/website', { websiteId: '0' }, cookie)).status,
  ).toBe(409);
});

it('calculates next IDs across the artist websites and reserved originals without losing integer precision', async () => {
  const { call, cookie, address } = await artistSession();
  blocks.clear();
  const next = async (kind: string) => {
    const response = await call('/test-stockroom/api/next-id', { kind }, cookie);
    expect(response.status).toBe(200);
    return ((await response.json()) as any).id;
  };
  expect(await next('listing')).toBe('0');
  await live.DB.prepare("INSERT INTO events VALUES(100,1,'listed',?)")
    .bind(JSON.stringify({ artist: address, listing_id: '9007199254740993', website_id: '99' }))
    .run();
  expect(await next('listing')).toBe('9007199254740994');
  await live.DB.prepare('INSERT INTO files VALUES(?,?,?,?,?,?,?)')
    .bind(
      '9007199254740995',
      'reserved-original',
      'art.png',
      'image/png',
      10,
      'ab'.repeat(32),
      Date.now(),
    )
    .run();
  expect(await next('listing')).toBe('9007199254740996');
  expect(await next('collection')).toBe('0');
  await live.DB.prepare("INSERT INTO drafts VALUES('collection','7','{}')").run();
  expect(await next('collection')).toBe('8');
});

it('retains the recorded website registration date while newer chain history is catching up', async () => {
  vi.spyOn(Schema.prototype, 'Execute').mockReturnValue({
    artist,
    website_id: '0',
    url: settings.origin,
    timestamp: '2026-11-19T04:23:07.000Z',
  });
  await sync(live);
  await live.DB.prepare('UPDATE catalog_state SET complete=0').run();
  expect((await syncStatus(live)).complete).toBe(false);
  expect(await websiteRegistration(live)).toEqual({
    registered: true,
    url: settings.origin,
    registeredAt: '2026-11-19T04:23:07.000Z',
  });
});

it('ingests only confirmed brakes for this artist across websites and blocks all preparation', async () => {
  const { call, cookie, address } = await artistSession();
  const brake = (who: string) =>
    event('emergency_braked', { artist: who, timestamp: '1767225600' });
  blocks.set(
    2,
    block(2, [brake(artist), { ...brake(address), result: { status: 'backtracked' } }]),
  );
  blocks.set(7, block(7, [brake(address), brake(address)]));
  await sync(live);
  expect((await catalog(live)).braked).toBe(false);
  head = 9;
  await sync(live);
  setConfig({ websiteId: '9' });
  expect((await catalog(live)).braked).toBe(true);
  for (const action of ['name', 'website', 'work']) {
    const r = await call(`/test-stockroom/api/prepare/${action}`, {}, cookie);
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: expect.stringContaining('permanently retired') });
  }
  setConfig({ artist });
  expect((await catalog(live)).braked).toBe(false);
});

it('checks the confirmed view during catch-up and leaves status unknown on a missing view', async () => {
  const { address, call, cookie } = await artistSession();
  let malformed = false;
  const inputs: any[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (!String(input).endsWith('/run_script_view')) return rpc(input);
    inputs.push([String(input), JSON.parse(String(init?.body))]);
    return Response.json({ data: { prim: malformed ? 'Unit' : 'True' } });
  });
  const data = await catalog(live);
  expect(data.sync.complete).toBe(false);
  expect(data.braked).toBe(true);
  expect(inputs[0][0]).toContain('/blocks/6/');
  expect(inputs[0][1]).toMatchObject({
    contract: settings.contract,
    view: 'is_braked',
    input: { string: address },
  });
  malformed = true;
  expect((await catalog(live)).braked).toBeNull();
  expect((await call('/test-stockroom/api/prepare/name', { name: 'A' }, cookie)).status).toBe(503);
});

it('retains a confirmed TzKT brake through partial history and clears it on rebuild', async () => {
  setConfig({ catalogSource: 'tzkt', indexer: 'https://indexer.example' });
  let retired = true;
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/v1/head')) return Response.json({ level: head, chainId: 'NetTest' });
    if (url.includes('/v1/contracts/events'))
      return Response.json(
        retired
          ? [
              {
                id: 5,
                level: 4,
                tag: 'emergency_braked',
                payload: { artist, timestamp: '2026-01-01T00:00:00Z' },
              },
            ]
          : [],
      );
    return rpc(input);
  });
  await sync(live);
  await live.DB.prepare('UPDATE catalog_state SET complete=0').run();
  expect((await catalog(live)).braked).toBe(true);
  retired = false;
  blocks.set(6, { ...block(6), hash: 'B6006' });
  await sync(live);
  expect((await catalog(live)).braked).toBe(false);
});
