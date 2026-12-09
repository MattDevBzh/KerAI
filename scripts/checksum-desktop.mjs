import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const directory = path.resolve(process.argv[2] || 'releases/desktop');
const files = (await readdir(directory))
  .filter(
    (file) =>
      /^KerAI-.+\.(?:dmg|exe|zip|blockmap)$/.test(file) || /^latest(?:-mac)?\.yml$/.test(file),
  )
  .sort();
if (!files.length) throw new Error('No desktop installer or archive found.');
const lines = [];
for (const file of files) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path.join(directory, file))) hash.update(chunk);
  lines.push(`${hash.digest('hex')}  ${file}`);
}
await writeFile(path.join(directory, 'SHA256SUMS'), lines.join('\n') + '\n');
const info = JSON.parse(await readFile('dist/desktop-app/build-info.json', 'utf8'));
await writeFile(
  path.join(directory, 'BUILD.json'),
  JSON.stringify(
    {
      ...info,
      platform: process.platform,
      architecture: process.arch,
    },
    null,
    2,
  ) + '\n',
);
console.log(`Checksums saved for ${files.length} artifacts.`);
