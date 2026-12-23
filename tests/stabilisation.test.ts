import { it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

it('keeps unavailable, abandoned and measured-zero runs distinct and rejects text and invalid times', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kerai-journal-'));
  const run = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      [resolve('scripts/benchmark-stabilisation.mjs'), ...args],
      { cwd },
    );
  try {
    await writeFile(join(cwd, 'package.json'), JSON.stringify({ version: '2.11.0' }));
    const template = JSON.parse((await run('--template')).stdout);
    expect(template).toHaveLength(18);
    const measured = {
      ...template[0],
      activeMs: 1000,
      totalMs: 2000,
      decisions: 1,
      corrections: 0,
      nanoAiu: 0,
      status: 'abandoned',
    };
    const save = async (value: unknown) => {
      await writeFile(join(cwd, 'data.json'), JSON.stringify(value));
      return run('--record', 'data.json');
    };
    const output = await save([measured, template[7]]);
    const result = JSON.parse(await readFile(output.stdout.trim().split('\n').at(-1)!, 'utf8'));
    expect(result.results).toEqual([measured, template[7]]);
    expect(result.results[1].nanoAiu).toBeNull();
    for (const invalid of [
      { prompt: 'private' },
      { requestedModel: 'private text' },
      { activeMs: 3000 },
      { status: 'skipped' },
    ]) {
      await expect(save([{ ...measured, ...invalid }])).rejects.toThrow(/Journal invalide/);
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
