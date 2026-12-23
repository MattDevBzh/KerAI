import { it, expect } from 'vitest';
import { mkdtemp, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { launchExternal } from '../src/desktop/tools';
it('reports early application crashes and passes literal project arguments with the project cwd', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'kerai launch & ')));
  try {
    const script = path.join(root, 'application.cjs');
    await writeFile(
      script,
      `require('fs').writeFileSync('received.json', JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2)}));process.exit(0)`,
    );
    await launchExternal(process.execPath, [script, 'browse', root], {
      cwd: root,
      visible: true,
      observeMs: 2000,
    });
    expect(JSON.parse(await readFile(path.join(root, 'received.json'), 'utf8'))).toEqual({
      cwd: root,
      args: ['browse', root],
    });
    await writeFile(script, `console.error('Missing runtime');process.exit(7)`);
    await expect(
      launchExternal(process.execPath, [script], { cwd: root, visible: true, observeMs: 2000 }),
    ).rejects.toThrow('code 7');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
