import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';

export const dynamic = 'force-dynamic';

const javascript = 'text/javascript; charset=utf-8';
const types = {
  'wordcraft.js': javascript,
  'wordcraft_bg.wasm': 'application/wasm',
  'wordcraft.ico': 'image/vnd.microsoft.icon',
};
const encodings = [
  { name: 'br', extension: '.br' },
  { name: 'gzip', extension: '.gz' },
  { name: 'identity', extension: '' },
] as const;

function acceptedEncodings(header: string | null, compressed: boolean) {
  const weights = new Map<string, number>();
  for (const entry of header?.toLowerCase().split(',') ?? []) {
    const [name, ...parameters] = entry.trim().split(';');
    const quality = parameters.map((part) => part.trim()).find((part) => part.startsWith('q='));
    const value = quality === undefined ? 1 : quality.slice(2).trim();
    if (name && (typeof value === 'number' || /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(value)))
      weights.set(name.trim(), Number(value));
  }
  const wildcard = weights.get('*');
  // Identity is the fallback unless explicitly preferred or excluded.
  return encodings
    .filter(({ name }) => compressed || name === 'identity')
    .map((encoding) => ({
      ...encoding,
      quality:
        weights.get(encoding.name) ??
        (encoding.name === 'identity' ? (wildcard === 0 ? 0 : Number.MIN_VALUE) : (wildcard ?? 0)),
    }))
    .filter(({ quality }) => quality > 0)
    .sort((first, second) => second.quality - first.quality);
}

async function serve(
  request: Request,
  { params }: { params: Promise<{ release: string; asset: string[] }> },
) {
  const { release, asset } = await params;
  const failure = (status: number) =>
    new Response(null, {
      status,
      headers: { 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' },
    });
  if (!/^[0-9a-f]{64}$/.test(release)) return failure(404);
  const [first] = asset;
  const core = asset.length === 1 && first && Object.hasOwn(types, first);
  const snippet =
    first === 'snippets' &&
    asset.length >= 3 &&
    asset.slice(1, -1).every((part) => /^[a-z0-9_-]+$/i.test(part)) &&
    /^[a-z0-9_.-]+\.js$/i.test(asset.at(-1) ?? '');
  if (!core && !snippet) return failure(404);
  const contentType = core ? types[first as keyof typeof types] : javascript;
  const base = join(process.cwd(), 'public/wordcraft/releases', release, ...asset);
  const choices = acceptedEncodings(
    request.headers.get('accept-encoding'),
    first !== 'wordcraft.ico',
  );
  if (!choices.length) return failure(406);
  for (const { name, extension } of choices) {
    const file = await open(base + extension, 'r').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!file) continue;
    try {
      const { size } = await file.stat();
      const headers = new Headers({
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Type': contentType,
        'Content-Length': String(size),
        'X-Content-Type-Options': 'nosniff',
        Vary: 'Accept-Encoding',
      });
      if (name !== 'identity') headers.set('Content-Encoding', name);
      if (request.method === 'HEAD') {
        await file.close();
        return new Response(null, { headers });
      }
      // Node's stream and the DOM stream use the same runtime API but different TS declarations.
      const body = Readable.toWeb(file.createReadStream()) as unknown as ReadableStream<Uint8Array>;
      return new Response(body, { headers });
    } catch (error) {
      await file.close();
      throw error;
    }
  }
  return failure(404);
}

export const GET = serve;
export const HEAD = serve;
