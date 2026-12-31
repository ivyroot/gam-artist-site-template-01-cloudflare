import { createHash } from 'node:crypto';
import { catalog } from './catalog';
import { config, type Env } from './env';

interface FileRow {
  role: 'original' | 'preview';
  id: string;
  object_key: string;
  name: string;
  content_type: string;
  size: number;
  created: number;
  sha256: string | null;
  alt: string | null;
  md5: string | null;
}

// Original keys include an upload UUID. Preview keys are also immutable UUIDs.
export async function saveChecksum(env: Env, key: string, md5: string, size: number) {
  await env.DB.prepare('INSERT OR REPLACE INTO export_checksums(object_key,md5,size) VALUES(?,?,?)')
    .bind(key, md5, size)
    .run();
}

async function fileInfo(env: Env, row: FileRow) {
  let { md5, size } = row;
  if (!md5) {
    // Multipart ETags are not whole-file checksums.
    const bucket = row.role === 'original' ? env.ART_BUCKET : env.PREVIEWS;
    const object = await bucket.get(row.object_key);
    if (object) {
      const hash = createHash('md5');
      const reader = object.body.getReader();
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        hash.update(chunk.value);
      }
      md5 = hash.digest('hex');
      size = object.size;
      await saveChecksum(env, row.object_key, md5, size);
    }
  }
  const { role, id, name, content_type, created } = row;
  const basename = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '') || 'file';
  const path = (role === 'original' ? 'originals/' : 'previews/') + id + '/' + basename;
  return { role, path, name, content_type, created, size, md5 };
}

export async function websiteExport(env: Env, now = new Date()) {
  const exported_at = now.toISOString();
  const name =
    config(env)
      .name.replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'website';
  const { works } = await catalog(env);
  const drafts = await env.DB.prepare('SELECT kind,id,data FROM drafts ORDER BY kind,id').all<{
    kind: string;
    id: string;
    data: string;
  }>();
  const links = await env.DB.prepare(
    'SELECT promo_id,kind,work_id,position FROM work_promo_files ORDER BY position',
  ).all<{ promo_id: string; kind: string; work_id: string; position: number }>();
  const galleries = new Map<string, { kind: string; id: string; position: number }[]>();
  for (const { promo_id, kind, work_id, position } of links.results) {
    const list = galleries.get(promo_id) ?? [];
    list.push({ kind, id: work_id, position });
    galleries.set(promo_id, list);
  }
  const files = await env.DB.prepare(
    `
    SELECT role,id,object_key,name,content_type,COALESCE(c.size,f.size) AS size,created,sha256,alt,c.md5
    FROM (
      SELECT 'original' AS role, listing_id AS id,object_key,name,content_type,size,created,hash AS sha256,NULL AS alt FROM files
      UNION ALL
      SELECT 'preview',id,object_key,name,content_type,size,created,NULL,alt FROM promo_files
    ) f LEFT JOIN export_checksums c USING(object_key) ORDER BY role,id`,
  ).all<FileRow>();
  async function* chunks() {
    yield '{"version":1,"exported_at":' + JSON.stringify(exported_at);
    for (const kind of ['listing', 'collection']) {
      yield ',"' + kind + 's":[';
      let comma = '';
      for (const work of works) {
        if (work.kind !== kind) continue;
        yield comma + JSON.stringify(work);
        comma = ',';
      }
      yield ']';
    }
    yield ',"drafts":[';
    for (const [i, row] of drafts.results.entries()) {
      yield (i ? ',' : '') +
        JSON.stringify({ ...JSON.parse(row.data), kind: row.kind, id: row.id });
    }
    yield '],"files":[';
    for (const [i, row] of files.results.entries()) {
      const info = await fileInfo(env, row);
      const file =
        row.role === 'original'
          ? { ...info, listing_id: row.id, sha256: row.sha256 }
          : { ...info, id: row.id, alt: row.alt, links: galleries.get(row.id) ?? [] };
      yield (i ? ',' : '') + JSON.stringify(file);
    }
    yield ']}';
  }
  const iterator = chunks();
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const chunk = await iterator.next();
        if (chunk.done) controller.close();
        else controller.enqueue(encoder.encode(chunk.value));
      },
      async cancel() {
        await iterator.return(undefined);
      },
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${name}-${exported_at.replace(/[:.]/g, '-')}.json"`,
      },
    },
  );
}
