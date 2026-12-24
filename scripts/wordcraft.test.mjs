import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  readdirSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import {
  makeLauncher,
  pruneReleases,
  publishRelease,
  readBrotliQuality,
  readRetention,
  versionAssets,
} from './wordcraft-assets.mjs';
import { prepare, publishAssets, build } from './wordcraft-build.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'delayance-wordcraft-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const upstream = join(root, 'vendor/wordcraft');
  const integration = join(root, 'integrations/wordcraft');
  mkdirSync(upstream, { recursive: true });
  mkdirSync(integration, { recursive: true });
  const git = (...args) => {
    const result = spawnSync(
      'git',
      ['-c', 'commit.gpgSign=false', '-c', `core.hooksPath=${join(root, 'no-hooks')}`, ...args],
      { cwd: upstream, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q');
  for (const path of ['apps/wordcraft-web/src/web', 'crates/ui-egui/src']) {
    mkdirSync(join(upstream, path), { recursive: true });
    writeFileSync(join(upstream, path, 'upstream.rs'), '// untouched upstream\n');
  }
  writeFileSync(join(upstream, 'example.txt'), 'upstream\n');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'upstream');
  const revision = git('rev-parse', 'HEAD');
  writeFileSync(join(upstream, 'example.txt'), 'embedded\n');
  writeFileSync(join(integration, 'upstream.patch'), git('diff') + '\n');
  git('restore', 'example.txt');
  writeFileSync(join(integration, 'delayance.rs'), '// bridge v1\n');
  writeFileSync(join(integration, 'embedded.rs'), '// layout v1\n');
  writeFileSync(join(integration, 'actions.rs'), '// actions v1\n');
  return { root, upstream, integration, git, config: { revision } };
}

test('preparation uses committed bytes and preserves all local changes and the current branch', (t) => {
  const f = fixture(t);
  writeFileSync(join(f.upstream, 'example.txt'), 'local unsaved work\n');
  writeFileSync(join(f.upstream, 'untracked.txt'), 'keep me\n');
  const before = f.git('status', '--porcelain');
  const branch = f.git('symbolic-ref', 'HEAD');
  const prepared = prepare(f);
  assert.equal(readFileSync(join(prepared.source, 'example.txt'), 'utf8'), 'embedded\n');
  assert.equal(
    readFileSync(join(prepared.source, 'apps/wordcraft-web/src/web/delayance.rs'), 'utf8'),
    '// bridge v1\n',
  );
  assert.equal(f.git('status', '--porcelain'), before);
  assert.equal(f.git('symbolic-ref', 'HEAD'), branch);
  assert.equal(readFileSync(join(f.upstream, 'example.txt'), 'utf8'), 'local unsaved work\n');
  assert.equal(prepare(f).directory, prepared.directory);
  writeFileSync(join(f.integration, 'delayance.rs'), '// bridge v2\n');
  assert.notEqual(prepare(f).directory, prepared.directory);
});

test('pulling a new upstream commit does not change the pinned snapshot', (t) => {
  const f = fixture(t);
  const pinned = prepare(f);
  writeFileSync(join(f.upstream, 'new.txt'), 'upstream improvement\n');
  f.git('add', '.');
  f.git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'next');
  assert.equal(prepare(f).directory, pinned.directory);
  const candidate = prepare({ ...f, revision: 'HEAD' });
  assert.notEqual(candidate.directory, pinned.directory);
  assert.equal(readFileSync(join(candidate.source, 'new.txt'), 'utf8'), 'upstream improvement\n');
  assert.equal(f.git('status', '--porcelain'), '');
});

test('incompatible upstream fails without changing published assets or the checkout', (t) => {
  const f = fixture(t);
  const destination = join(f.root, 'apps/web/public/wordcraft');
  mkdirSync(destination, { recursive: true });
  writeFileSync(join(destination, 'editor.wasm'), 'working editor');
  writeFileSync(join(f.upstream, 'example.txt'), 'breaking upstream change\n');
  f.git('add', '.');
  f.git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'breaking');
  const before = f.git('rev-parse', 'HEAD');
  assert.throws(
    () => prepare({ ...f, revision: 'HEAD' }),
    /incompatible with the Delayance overlay/,
  );
  assert.equal(readFileSync(join(destination, 'editor.wasm'), 'utf8'), 'working editor');
  assert.equal(f.git('rev-parse', 'HEAD'), before);
  assert.equal(f.git('status', '--porcelain'), '');
});

test('publication replaces complete output and restores the working editor on a failed swap', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'delayance-wordcraft-publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const destination = join(root, 'published');
  const candidate = join(root, 'candidate');
  mkdirSync(destination);
  writeFileSync(join(destination, 'editor.wasm'), 'old');
  assert.throws(() => publishAssets(candidate, destination));
  assert.equal(readFileSync(join(destination, 'editor.wasm'), 'utf8'), 'old');
  mkdirSync(candidate);
  writeFileSync(join(candidate, 'editor.wasm'), 'new');
  publishAssets(candidate, destination);
  assert.equal(readFileSync(join(destination, 'editor.wasm'), 'utf8'), 'new');
  assert.equal(existsSync(destination + '.previous'), false);
});

test('an unpinned candidate cannot publish and concurrent builds cannot share compiled bytes', (t) => {
  const f = fixture(t);
  const prepared = prepare(f);
  assert.throws(
    () => build({ ...prepared, revision: '0'.repeat(40) }, { publish: true }),
    /Only the pinned Wordcraft revision can be published/,
  );
  mkdirSync(join(f.root, '.wordcraft/build.lock'));
  assert.throws(() => build(prepared), /Another Wordcraft build holds/);
  assert.equal(existsSync(join(f.root, '.wordcraft/build.lock')), true);
});

test('a failed build releases its lock and retains the published editor', (t) => {
  const f = fixture(t);
  const prepared = prepare(f);
  const destination = join(f.root, 'apps/web/public/wordcraft');
  mkdirSync(destination, { recursive: true });
  writeFileSync(join(destination, 'editor.wasm'), 'working editor');
  const previous = process.env.WORDCRAFT_WASM_BINDGEN;
  process.env.WORDCRAFT_WASM_BINDGEN = join(f.root, 'missing-wasm-bindgen');
  try {
    assert.throws(() => build(prepared, { publish: true }), /ENOENT/);
    assert.equal(existsSync(join(f.root, '.wordcraft/build.lock')), false);
    assert.equal(readFileSync(join(destination, 'editor.wasm'), 'utf8'), 'working editor');
  } finally {
    if (previous === undefined) delete process.env.WORDCRAFT_WASM_BINDGEN;
    else process.env.WORDCRAFT_WASM_BINDGEN = previous;
  }
});

test('release IDs pair the glue and WASM and older launchers retain their payloads', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'delayance-wordcraft-releases-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const destination = join(root, 'published');
  const pack = (glue, snippet = 'snippet module') => {
    const staged = mkdtempSync(join(root, 'build-'));
    const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
    writeFileSync(join(staged, 'wordcraft.js'), glue);
    writeFileSync(join(staged, 'wordcraft_bg.wasm'), wasm);
    writeFileSync(join(staged, 'wordcraft.ico'), 'icon');
    mkdirSync(join(staged, 'snippets/web-library'), { recursive: true });
    writeFileSync(join(staged, 'snippets/web-library/inline0.js'), snippet);
    const release = versionAssets(staged);
    const payload = join(staged, 'releases', release);
    assert.deepEqual(
      brotliDecompressSync(readFileSync(join(payload, 'wordcraft_bg.wasm.br'))),
      wasm,
    );
    assert.deepEqual(gunzipSync(readFileSync(join(payload, 'wordcraft_bg.wasm.gz'))), wasm);
    const launcher = makeLauncher('<head></head><body></body>', release);
    writeFileSync(join(staged, 'index.html'), launcher);
    writeFileSync(join(staged, 'build.json'), JSON.stringify({ release }));
    publishRelease(staged, destination, release, ['build.json', 'index.html']);
    return { release, launcher };
  };
  const first = pack('first glue');
  assert.equal(pack('first glue').release, first.release);
  const second = pack('different glue');
  const third = pack('different glue', 'updated snippet');
  assert.notEqual(second.release, third.release);
  assert.equal(
    readFileSync(
      join(destination, 'releases', first.release, 'snippets/web-library/inline0.js'),
      'utf8',
    ),
    'snippet module',
  );
  assert.notEqual(first.release, second.release);
  assert.match(first.launcher, new RegExp(`./assets/${first.release}/wordcraft_bg.wasm`));
  assert.match(first.launcher, new RegExp(`./assets/${first.release}/wordcraft.js`));
  assert.equal(readFileSync(join(destination, 'index.html'), 'utf8'), third.launcher);
  assert.equal(
    readFileSync(join(destination, 'releases', first.release, 'wordcraft.js'), 'utf8'),
    'first glue',
  );
  assert.equal(
    readFileSync(join(destination, 'releases', second.release, 'wordcraft.js'), 'utf8'),
    'different glue',
  );
});

const DAY = 24 * 3_600_000;
const id = (n) => n.toString(16).padStart(64, '0');

function releasesFixture(t, ages) {
  const root = mkdtempSync(join(tmpdir(), 'delayance-wordcraft-retention-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const now = Date.now();
  ages.forEach((age, index) => {
    const directory = join(root, 'releases', id(index + 1));
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'wordcraft.js'), String(index));
    const when = new Date(now - age * DAY);
    utimesSync(directory, when, when);
  });
  return { root, now };
}
const remaining = (root) => readdirSync(join(root, 'releases')).sort();

test('retention reads valid limits and rejects invalid ones', () => {
  assert.deepEqual(readRetention({}), { keep: 3, minAgeHours: 168 });
  assert.deepEqual(
    readRetention({ WORDCRAFT_RELEASE_KEEP: '5', WORDCRAFT_RELEASE_MIN_AGE_HOURS: '0' }),
    {
      keep: 5,
      minAgeHours: 0,
    },
  );
  for (const bad of ['0', '-1', '1.5', 'abc', '1e3'])
    assert.throws(() => readRetention({ WORDCRAFT_RELEASE_KEEP: bad }), /WORDCRAFT_RELEASE_KEEP/);
  assert.throws(
    () => readRetention({ WORDCRAFT_RELEASE_MIN_AGE_HOURS: '-2' }),
    /WORDCRAFT_RELEASE_MIN_AGE_HOURS/,
  );
});

test('pruning keeps the active, newest and recently published releases and removes the rest', (t) => {
  // Ages in days: release 1 is oldest. Release 5 is active but not the newest.
  const { root, now } = releasesFixture(t, [60, 40, 30, 20, 10, 2]);
  const removed = pruneReleases(root, id(5), { keep: 2, minAgeHours: 24 * 7 }, now);
  // Kept: newest two (6, 5), active (5), and release 6 is also within seven days.
  assert.deepEqual(remaining(root), [id(5), id(6)]);
  assert.deepEqual(removed.sort(), [id(1), id(2), id(3), id(4)]);
  assert.equal(readFileSync(join(root, 'releases', id(5), 'wordcraft.js'), 'utf8'), '4');
});

test('pruning never removes a release inside the minimum age window', (t) => {
  const { root, now } = releasesFixture(t, [30, 5, 4, 3, 2, 1]);
  pruneReleases(root, id(6), { keep: 1, minAgeHours: 24 * 7 }, now);
  assert.deepEqual(remaining(root), [id(2), id(3), id(4), id(5), id(6)]);
  pruneReleases(root, id(6), { keep: 1, minAgeHours: 0 }, now);
  assert.deepEqual(remaining(root), [id(6)]);
});

test('pruning protects the active release even when it is the oldest', (t) => {
  const { root, now } = releasesFixture(t, [90, 80, 70]);
  pruneReleases(root, id(1), { keep: 1, minAgeHours: 0 }, now);
  assert.deepEqual(remaining(root), [id(1), id(3)]);
});

test('pruning deletes nothing when the active release is missing or invalid', (t) => {
  const { root, now } = releasesFixture(t, [90, 80, 70]);
  assert.deepEqual(pruneReleases(root, id(99), { keep: 1, minAgeHours: 0 }, now), []);
  assert.deepEqual(pruneReleases(root, '../' + id(1), { keep: 1, minAgeHours: 0 }, now), []);
  assert.deepEqual(remaining(root), [id(1), id(2), id(3)]);
});

test('pruning ignores entries that are not release directories', (t) => {
  const { root, now } = releasesFixture(t, [90, 80]);
  mkdirSync(join(root, 'releases', 'release-abc123'));
  mkdirSync(join(root, 'releases', id(7).toUpperCase()));
  writeFileSync(join(root, 'releases', id(8)), 'a file, not a release');
  pruneReleases(root, id(2), { keep: 1, minAgeHours: 0 }, now);
  assert.deepEqual(
    remaining(root)
      .filter((name) => name !== id(7).toUpperCase())
      .sort(),
    [id(2), id(8), 'release-abc123'],
  );
  assert.equal(existsSync(join(root, 'releases', id(7).toUpperCase())), true);
});

test('publishing prunes only after success, and a failed publish or build keeps every release', (t) => {
  const { root, now } = releasesFixture(t, [90, 80, 70]);
  void now;
  const staged = mkdtempSync(join(root, 'stage-'));
  const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
  writeFileSync(join(staged, 'wordcraft.js'), 'new glue');
  writeFileSync(join(staged, 'wordcraft_bg.wasm'), wasm);
  writeFileSync(join(staged, 'wordcraft.ico'), 'icon');
  const release = versionAssets(staged);
  writeFileSync(join(staged, 'index.html'), 'launcher');
  const policy = { keep: 1, minAgeHours: 0 };
  // Missing metadata makes the launcher swap fail, so nothing may be pruned.
  assert.throws(() => publishRelease(staged, root, release, ['missing.json'], policy));
  assert.deepEqual(remaining(root), [id(1), id(2), id(3), release].sort());
  const removed = publishRelease(staged, root, release, ['index.html'], policy);
  assert.deepEqual(remaining(root), [release]);
  assert.equal(removed.length, 3);
  assert.equal(readFileSync(join(root, 'index.html'), 'utf8'), 'launcher');
  // Republishing the same release is idempotent and keeps its payload.
  const again = mkdtempSync(join(root, 'stage-'));
  writeFileSync(join(again, 'index.html'), 'launcher');
  assert.deepEqual(publishRelease(again, root, release, ['index.html'], policy), []);
  assert.deepEqual(remaining(root), [release]);
});

test('an invalid retention setting fails the build before compilation or locking', (t) => {
  const f = fixture(t);
  const prepared = prepare(f);
  process.env.WORDCRAFT_RELEASE_KEEP = '0';
  t.after(() => delete process.env.WORDCRAFT_RELEASE_KEEP);
  assert.throws(() => build(prepared, { publish: true }), /WORDCRAFT_RELEASE_KEEP/);
  assert.equal(existsSync(join(f.root, '.wordcraft/build.lock')), false);
});

test('Brotli quality is configurable, defaults to 11, and rejects invalid values', () => {
  assert.equal(readBrotliQuality({}), 11);
  assert.equal(readBrotliQuality({ WORDCRAFT_BROTLI_QUALITY: '9' }), 9);
  for (const bad of ['12', '-1', 'x', '5.5'])
    assert.throws(() => readBrotliQuality({ WORDCRAFT_BROTLI_QUALITY: bad }), /BROTLI_QUALITY/);
});

test('versioned packaging honours the Brotli quality and still round-trips', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'delayance-wordcraft-brotli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wasm = Buffer.concat([Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]), Buffer.alloc(4096, 7)]);
  writeFileSync(join(dir, 'wordcraft.js'), 'glue');
  writeFileSync(join(dir, 'wordcraft_bg.wasm'), wasm);
  writeFileSync(join(dir, 'wordcraft.ico'), 'icon');
  const release = versionAssets(dir, { quality: 11 });
  assert.deepEqual(
    brotliDecompressSync(readFileSync(join(dir, 'releases', release, 'wordcraft_bg.wasm.br'))),
    wasm,
  );
});
