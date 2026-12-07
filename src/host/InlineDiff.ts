import { PolicyEngine } from './PolicyEngine';
import { readHeadFile } from './GitFileContent';
import { readTextFile } from './textFiles';

/** A bounded live comparison; it is deliberately not labelled as the attempt's frozen diff. */
export async function inlineFileDiff(root: string, file: string) {
  const absolute = await new PolicyEngine(root, 'read-only', []).resolve(file);
  const before = await readHeadFile(root, absolute, 256_000);
  let after: string;
  try {
    after = (await readTextFile(absolute, new AbortController().signal)).text;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (before === undefined)
      throw new Error('Ce fichier est absent de HEAD et du dossier courant.');
    after = '';
  }
  if (Buffer.byteLength(after) > 256_000)
    throw new Error('Ce diff dépasse 256 ko. Ouvre-le dans l’éditeur pour le lire intégralement.');
  return { before: before ?? '', after };
}
