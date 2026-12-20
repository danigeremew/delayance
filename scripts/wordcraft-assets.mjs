import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const runtimeFiles = ['wordcraft.js', 'wordcraft_bg.wasm', 'wordcraft.ico'];

/** Package the final binding and WASM bytes together, including their encoded representations. */
export const defaultBrotliQuality = 11;

/** Brotli quality 0-11. Quality 11 costs minutes at build time but ships ~20% fewer bytes. */
export function readBrotliQuality(env = process.env) {
  const raw = env.WORDCRAFT_BROTLI_QUALITY;
  if (raw === undefined || raw === '') return defaultBrotliQuality;
  const value = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || value > 11)
    throw new Error(`WORDCRAFT_BROTLI_QUALITY must be an integer from 0 to 11; got "${raw}"`);
  return value;
}

export function versionAssets(directory, { quality = readBrotliQuality() } = {}) {
  const hash = createHash('sha256');
  const staging = mkdtempSync(join(directory, 'release-'));
  try {
    const snippets = join(directory, 'snippets');
    const generatedModules = existsSync(snippets)
      ? readdirSync(snippets, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
          .map((entry) =>
            relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'),
          )
          .sort()
      : [];
    for (const name of [...runtimeFiles, ...generatedModules]) {
      const bytes = readFileSync(join(directory, name));
      mkdirSync(dirname(join(staging, name)), { recursive: true });
      const write = (file, contents) => {
        hash.update(file + '\0' + contents.length + '\0');
        hash.update(contents);
        writeFileSync(join(staging, file), contents);
      };
      write(name, bytes);
      if (!name.endsWith('.ico')) {
        const start = performance.now();
        const gzip = gzipSync(bytes, { level: 9 });
        const gzipMs = performance.now() - start;
        const brotli = brotliCompressSync(bytes, {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: quality,
            // 16 MB window, the largest browsers decode in the standard format.
            [constants.BROTLI_PARAM_LGWIN]: 24,
            [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
          },
        });
        write(name + '.gz', gzip);
        write(name + '.br', brotli);
        console.log(
          `${name}: ${bytes.length} B raw, ${gzip.length} B gzip (${Math.round(gzipMs)} ms), ` +
            `${brotli.length} B Brotli (${Math.round(performance.now() - start - gzipMs)} ms)`,
        );
      }
    }
    const release = hash.digest('hex');
    const releases = join(directory, 'releases');
    mkdirSync(releases, { recursive: true });
    renameSync(staging, join(releases, release));
    for (const name of runtimeFiles) rmSync(join(directory, name));
    rmSync(snippets, { recursive: true, force: true });
    return release;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export function makeLauncher(html, release) {
  const assets = `./assets/${release}`;
  return html
    .replace(/<link data-trunk rel="rust"[^>]*>/, '')
    .replace('../../assets/app-icon/wordcraft.ico', `${assets}/wordcraft.ico`)
    .replace('data-trunk rel="icon"', 'rel="icon"')
    .replace(
      '</head>',
      [
        `<link rel="modulepreload" href="${assets}/wordcraft.js">`,
        `<script>
  const wordcraftWasm = (async () => {
    const url = new URL("${assets}/wordcraft_bg.wasm", document.baseURI);
    if (window.parent !== window && document.referrer &&
        new URL(document.referrer).origin === location.origin) {
      try {
        const warmed = await window.parent.takeWordcraftWasm?.(url.href);
        if (warmed?.ok) {
          return new Response(warmed.body, { headers: warmed.headers, status: warmed.status });
        }
      } catch {
        // Normal fetch below also works in browsers that block access to the parent.
      }
    }
    return fetch(url);
  })().catch(() => null);
</script>`,
        '</head>',
      ].join('\n'),
    )
    .replace(
      '</body>',
      `<script type="module">
  try {
    const { default: init } = await import("${assets}/wordcraft.js");
    const response = await wordcraftWasm;
    if (!response?.ok) throw new Error("Wordcraft WASM unavailable");
    await init({ module_or_path: response });
  } catch {
    document.getElementById("wordcraft_loading").textContent =
      "Wordcraft could not load. Rebuild the editor assets or retry with a browser that supports WebGL2.";
    if (window.parent !== window && document.referrer) {
      window.parent.postMessage(
        { MessageId: "Delayance_StartupError" },
        new URL(document.referrer).origin,
      );
    }
  }
</script></body>`,
    );
}

const releaseId = /^[0-9a-f]{64}$/;
export const defaultRetention = { keep: 3, minAgeHours: 168 };

/** Read retention limits from the environment. Invalid values fail before an expensive build. */
export function readRetention(env = process.env) {
  const read = (name, fallback, minimum) => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(value) || value < minimum)
      throw new Error(`${name} must be an integer of at least ${minimum}; got "${raw}"`);
    return value;
  };
  return {
    keep: read('WORDCRAFT_RELEASE_KEEP', defaultRetention.keep, 1),
    minAgeHours: read('WORDCRAFT_RELEASE_MIN_AGE_HOURS', defaultRetention.minAgeHours, 0),
  };
}

/**
 * Remove old release payloads after a successful publication. Always keeps the active release,
 * the newest `keep` releases (rollback candidates) and any release published within
 * `minAgeHours` (open tabs still request their original assets). Only 64-hex directories under
 * `releases/` are ever considered. Returns the removed release IDs.
 */
export function pruneReleases(
  destination,
  active,
  { keep, minAgeHours } = defaultRetention,
  now = Date.now(),
) {
  const releases = join(destination, 'releases');
  // Without the active payload on disk the state is unexpected; delete nothing.
  if (!releaseId.test(active) || !existsSync(join(releases, active))) return [];
  const known = readdirSync(releases, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && releaseId.test(entry.name))
    .map((entry) => ({ name: entry.name, published: statSync(join(releases, entry.name)).mtimeMs }))
    .sort((a, b) => b.published - a.published || a.name.localeCompare(b.name));
  const protectedIds = new Set([active, ...known.slice(0, keep).map((entry) => entry.name)]);
  const removed = [];
  for (const { name, published } of known) {
    if (protectedIds.has(name) || now - published < minAgeHours * 3_600_000) continue;
    try {
      rmSync(join(releases, name), { recursive: true, force: true });
      removed.push(name);
    } catch (error) {
      console.warn(`Could not remove old Wordcraft release ${name}: ${error.message}`);
    }
  }
  return removed;
}

/** Publish the immutable payload first; old launchers can keep requesting their original release. */
export function publishRelease(staged, destination, release, metadataFiles, retention) {
  mkdirSync(join(destination, 'releases'), { recursive: true });
  const target = join(destination, 'releases', release);
  if (!existsSync(target)) renameSync(join(staged, 'releases', release), target);
  // The directory's modification time records when this release was last published.
  utimesSync(target, new Date(), new Date());
  for (const name of metadataFiles) {
    const temporary = join(staged, name + '.publish');
    copyFileSync(join(staged, name), temporary);
    renameSync(temporary, join(destination, name));
  }
  // Prune only after the launcher points at the new release.
  return retention ? pruneReleases(destination, release, retention) : [];
}
