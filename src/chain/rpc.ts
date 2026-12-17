import type { Kind, SiteConfig } from '../shared/model';
import { target, type Micheline } from './parameters';
import { HttpError } from '../worker/env';
import { fromHex } from '../shared/model';
import { Schema } from '@taquito/michelson-encoder';
import { encodeExpr } from '@taquito/utils';
class RpcResponseError extends HttpError {
  constructor(readonly rpcStatus: number) {
    super(503, `The chain service returned ${rpcStatus}. Please retry.`);
  }
}
export async function remote<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new HttpError(503, 'The chain service is unavailable. Please retry.');
  }
  if (!response.ok) throw new RpcResponseError(response.status);
  // Preserve integer lexemes for nats/mutez above JavaScript's safe range.
  return JSON.parse(await response.text(), (_key, value, context?: { source?: string }) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
      if (!context?.source)
        throw new HttpError(503, 'The chain returned an integer that cannot be decoded safely.');
      return context.source;
    }
    return value;
  }) as T;
}
export async function chainHead(c: SiteConfig) {
  const chain = await remote<string>(`${c.rpc}/chains/main/chain_id`);
  if (chain !== c.chainId)
    throw new HttpError(503, 'The RPC network does not match this site configuration.');
  return remote<{ level: number; hash: string }>(`${c.rpc}/chains/main/blocks/head/header`);
}
function nameTimestamp(value: Micheline): string {
  if ('int' in value && /^-?\d+$/.test(value.int))
    return new Date(Number(value.int) * 1000).toISOString();
  if (
    'string' in value &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value.string)
  )
    return new Date(value.string).toISOString();
  throw new HttpError(503, 'Unexpected Artist Name timestamp.');
}

export async function artistName(c: SiteConfig) {
  const head = await chainHead(c);
  const block = `${c.rpc}/chains/main/blocks/${head.hash ?? head.level}`;
  // GAM's first storage field is its names big map. Resolve its ID on this chain;
  // the deprecated contract big_map_get endpoint can return null for this layout.
  const storage = await remote<Micheline>(`${block}/context/contracts/${c.contract}/storage`);
  const names = 'prim' in storage && storage.prim === 'Pair' ? storage.args?.[0] : null;
  if (!names || !('int' in names)) throw new HttpError(503, 'Unexpected GAM names storage.');
  const schema = new Schema({
    prim: 'big_map',
    args: [{ prim: 'address' }, { prim: 'pair', args: [{ prim: 'bytes' }, { prim: 'timestamp' }] }],
  });
  const { key, type } = schema.EncodeBigMapKey(c.artist);
  const { packed } = await remote<{ packed: string }>(`${block}/helpers/scripts/pack_data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: key, type }),
  });
  const value = await remote<Micheline>(
    `${block}/context/big_maps/${names.int}/${encodeExpr(packed)}`,
  ).catch((error) => {
    // Only a missing name key means this artist has no registered name.
    if (error instanceof RpcResponseError && error.rpcStatus === 404) return null;
    throw error;
  });
  if (value === null) return null;
  // Earlier deployments store only the name bytes, without a change date.
  const profile =
    'prim' in value && value.prim === 'Pair' && value.args?.length === 2 ? value.args : null;
  const raw = profile ? profile[0] : value;
  if (!('bytes' in raw) || !/^(?:[a-f0-9]{2})*$/i.test(raw.bytes))
    throw new HttpError(503, 'Unexpected Artist Name data.');
  const name = fromHex(raw.bytes).trim();
  return name ? { name, updatedAt: profile ? nameTimestamp(profile[1]) : null } : null;
}
export async function view(c: SiteConfig, name: string, input: Micheline, block = 'head') {
  const result = await remote<{ data: Micheline }>(
    `${c.rpc}/chains/main/blocks/${block}/helpers/scripts/run_script_view`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contract: c.contract,
        view: name,
        input,
        chain_id: c.chainId,
        unparsing_mode: 'Readable',
      }),
    },
  );
  return result.data;
}
const nats = (v: Micheline): string[] =>
  'int' in v ? [v.int] : 'prim' in v ? (v.args ?? []).flatMap(nats) : [];
export async function licenses(
  c: SiteConfig,
  buyer: string,
  kind: Kind,
  id: string,
  block: string,
) {
  const result = await view(
    c,
    'has_license',
    { prim: 'Pair', args: [{ string: buyer }, { string: c.artist }, target(kind, id)] },
    block,
  );
  const values = nats(result);
  if (values.length !== 3) throw new HttpError(503, 'Unexpected GAM license view response.');
  return { personal: values[0], commercial: values[1], purchased_at_level: values[2] };
}
export async function isBraked(c: SiteConfig, block: string) {
  const r = await view(c, 'is_braked', { string: c.artist }, block);
  if (!r || !('prim' in r) || !['True', 'False'].includes(r.prim))
    throw new HttpError(503, 'Unexpected GAM brake view response.');
  return r.prim === 'True';
}
export async function member(c: SiteConfig, cid: string, lid: string, block: string) {
  const r = await view(
    c,
    'in_collection',
    { prim: 'Pair', args: [{ string: c.artist }, { int: cid }, { int: lid }] },
    block,
  );
  if (!('prim' in r) || !['True', 'False'].includes(r.prim))
    throw new HttpError(503, 'Unexpected GAM membership view response.');
  return r.prim === 'True';
}
