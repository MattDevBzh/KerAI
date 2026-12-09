import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse, stringify } from 'yaml';

// Electron Builder emits latest-mac.yml once per architecture. Publishing one over the
// other breaks update checks on half the Macs. Merge only manifests verified against assets.
export async function mergeUpdateFeeds(directories, output, version) {
  const feeds = new Map();
  for (const directory of directories) {
    for (const name of ['latest.yml', 'latest-mac.yml']) {
      const text = await readFile(path.join(directory, name), 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      });
      if (!text) continue;
      const manifest = parse(text);
      assert.equal(manifest.version, version, `${name}: unexpected version`);
      assert.ok(Array.isArray(manifest.files) && manifest.files.length, `${name}: no files`);
      const combined = feeds.get(name) ?? { version, files: [], releaseDate: manifest.releaseDate };
      for (const file of manifest.files) {
        assert.match(file.url, /^KerAI-[\w.-]+\.(exe|zip|dmg)$/);
        const source = path.join(directory, file.url);
        const size = (await stat(source)).size;
        if (file.size !== undefined) assert.equal(file.size, size, `${file.url}: size mismatch`);
        const hash = createHash('sha512');
        for await (const chunk of createReadStream(source)) hash.update(chunk);
        assert.equal(file.sha512, hash.digest('base64'), `${file.url}: SHA-512 mismatch`);
        const previous = combined.files.find((item) => item.url === file.url);
        if (previous) assert.deepEqual(previous, file, `${file.url}: conflicting manifests`);
        else combined.files.push(file);
      }
      feeds.set(name, combined);
    }
  }
  assert.ok(
    feeds.has('latest.yml') && feeds.has('latest-mac.yml'),
    'Windows and Mac update feeds are required',
  );
  assert.ok(
    feeds.get('latest.yml').files.some((file) => file.url.endsWith('-win-x64.exe')),
    'Windows installer missing',
  );
  for (const arch of ['x64', 'arm64'])
    assert.ok(
      feeds.get('latest-mac.yml').files.some((file) => file.url.endsWith(`-mac-${arch}.zip`)),
      `Mac ${arch} missing`,
    );
  await mkdir(output, { recursive: true });
  for (const [name, manifest] of feeds) {
    manifest.files.sort((a, b) => a.url.localeCompare(b.url));
    const primary = manifest.files.find((file) =>
      file.url.endsWith(name === 'latest.yml' ? '.exe' : '-mac-x64.zip'),
    );
    manifest.path = primary.url;
    manifest.sha512 = primary.sha512;
    await writeFile(path.join(output, name), stringify(manifest));
  }
  return [...feeds.keys()];
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [version, output, ...directories] = process.argv.slice(2);
  assert.ok(
    version && output && directories.length,
    'Usage: node scripts/merge-desktop-updates.mjs VERSION OUTPUT INPUT...',
  );
  console.log(
    'Verified update feeds: ' + (await mergeUpdateFeeds(directories, output, version)).join(', '),
  );
}
