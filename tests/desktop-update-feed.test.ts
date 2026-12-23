import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { parse, stringify } from 'yaml';

it('publishes both Mac architectures and the matching Windows installer, rejecting changed assets', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'kerai-feed-'));
  try {
    const sources: string[] = [];
    for (const [platform, arch, ext] of [
      ['win', 'x64', 'exe'],
      ['mac', 'x64', 'zip'],
      ['mac', 'arm64', 'zip'],
    ]) {
      const directory = path.join(root, `${platform}-${arch}`);
      sources.push(directory);
      await mkdir(directory);
      const file = `KerAI-2.7.0-${platform}-${arch}.${ext}`,
        data = `${platform}-${arch}`;
      await writeFile(path.join(directory, file), data);
      await writeFile(
        path.join(directory, platform === 'win' ? 'latest.yml' : 'latest-mac.yml'),
        stringify({
          version: '2.7.0',
          files: [
            {
              url: file,
              sha512: createHash('sha512').update(data).digest('base64'),
              size: data.length,
            },
          ],
          releaseDate: '2026-12-10T00:00:00.000Z',
        }),
      );
    }
    const output = path.join(root, 'merged');
    const command = () =>
      promisify(execFile)(process.execPath, [
        'scripts/merge-desktop-updates.mjs',
        '2.7.0',
        output,
        ...sources,
      ]);
    await command();
    const mac = parse(await readFile(path.join(output, 'latest-mac.yml'), 'utf8'));
    expect(mac.files.map((file: { url: string }) => file.url)).toEqual([
      'KerAI-2.7.0-mac-arm64.zip',
      'KerAI-2.7.0-mac-x64.zip',
    ]);
    expect(mac.path).toBe('KerAI-2.7.0-mac-x64.zip');
    await writeFile(path.join(sources[0], 'KerAI-2.7.0-win-x64.exe'), 'changed');
    await expect(command()).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
