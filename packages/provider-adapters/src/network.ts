import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { ProviderError } from '@delayance/ai-core';

export interface NetworkPolicy {
  /** Allow loopback and private network addresses, for servers such as a local Ollama. */
  allowPrivate?: boolean;
  /** Refuse anything public: the project keeps its content local. */
  requirePrivate?: boolean;
}

const local = new BlockList();
for (const [address, prefix] of [
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10],
] as const)
  local.addSubnet(address, prefix, 'ipv4');
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');

/** Never reachable, whatever the policy: cloud metadata, link-local, multicast and reserved. */
const forbidden = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['169.254.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  forbidden.addSubnet(address, prefix, 'ipv4');
forbidden.addAddress('::', 'ipv6');
forbidden.addSubnet('fe80::', 10, 'ipv6');
forbidden.addSubnet('ff00::', 8, 'ipv6');
forbidden.addSubnet('64:ff9b::', 96, 'ipv6');

export function addressAllowed(address: string, policy: NetworkPolicy): boolean {
  const family = isIP(address) === 6 ? 'ipv6' : 'ipv4';
  if (forbidden.check(address, family)) return false;
  return local.check(address, family) ? Boolean(policy.allowPrivate) : !policy.requirePrivate;
}

const refused = () =>
  new ProviderError(
    'network',
    'This server address is not allowed. Private addresses need AI_ALLOW_PRIVATE_BASE_URLS on the API server, and local-only projects accept nothing else.',
  );

/** Checks the address actually connected to, so a changing DNS answer cannot slip past. */
function guardedLookup(policy: NetworkPolicy): LookupFunction {
  return (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 4);
      const first = addresses[0];
      if (!first || !addresses.every((item) => addressAllowed(item.address, policy)))
        return callback(refused(), '', 4);
      if (options.all) return (callback as (e: null, a: typeof addresses) => void)(null, addresses);
      callback(null, first.address, first.family);
    });
  };
}

export function parseBaseUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ProviderError('request', 'Enter a full server URL, such as https://host/v1.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search)
    throw new ProviderError('request', 'The server URL must be plain http or https.');
  return url;
}

export type HttpRequest = (
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<Response>;

const LIMIT = 10 * 1024 * 1024;

/** A fetch for user-supplied servers: address-checked, size-limited and without redirects. */
export function guardedRequest(policy: NetworkPolicy): HttpRequest {
  return (value, init) =>
    new Promise((resolve, reject) => {
      const url = parseBaseUrl(value.split('?')[0]!);
      const host = url.hostname.replace(/^\[|\]$/g, '');
      if (isIP(host) && !addressAllowed(host, policy)) return reject(refused());
      const request = (url.protocol === 'https:' ? https : http).request(
        url,
        {
          method: init.method ?? 'GET',
          headers: init.headers,
          signal: init.signal,
          lookup: guardedLookup(policy),
          // A pooled connection would skip the lookup, and with it the address check.
          agent: false,
        },
        (incoming) => {
          const status = incoming.statusCode ?? 502;
          const headers = new Headers();
          for (const name of ['content-type', 'retry-after'] as const) {
            const header = incoming.headers[name];
            if (header) headers.set(name, header);
          }
          // Passed on as it arrives, so a streamed reply reaches the caller at once.
          let open = true;
          let size = 0;
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              const fail = (error: Error) => {
                if (open) controller.error(error);
                open = false;
              };
              incoming.on('data', (chunk: Buffer) => {
                if (!open) return;
                size += chunk.length;
                if (size > LIMIT) {
                  fail(new Error('Reply too large'));
                  request.destroy();
                } else controller.enqueue(chunk);
              });
              incoming.on('error', fail);
              incoming.on('end', () => {
                if (open) controller.close();
                open = false;
              });
            },
            cancel() {
              open = false;
              request.destroy();
            },
          });
          // A Response cannot carry a body with these, and redirects are never followed.
          const empty = [204, 205, 304].includes(status);
          if (empty) incoming.resume();
          resolve(
            new Response(empty ? null : body, { status: status < 200 ? 502 : status, headers }),
          );
        },
      );
      request.on('error', (error) =>
        reject(init.signal.aborted ? (init.signal.reason as Error) : error),
      );
      request.end(init.body);
    });
}
