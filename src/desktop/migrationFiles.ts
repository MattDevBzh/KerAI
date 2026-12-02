import { createHash } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import path from 'node:path';

export interface SnapshotFile {
  path: string;
  info: Stats;
}

export function within(root: string, value: string): boolean {
  const relative = path.relative(root, value);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export const overlaps = (a: string, b: string): boolean => within(a, b) || within(b, a);
export const absent = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

export async function inspectEntry(file: string): Promise<Stats | undefined> {
  try {
    const info = await lstat(file);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1))
      throw new Error(
        `Lien symbolique ou physique refusé pour la migration. Dossier ou fichier : ${path.basename(file)}.`,
      );
    if (!info.isFile() && !info.isDirectory())
      throw new Error(`Objet de stockage irrégulier refusé : ${path.basename(file)}.`);
    return info;
  } catch (error) {
    if (!absent(error)) throw error;
  }
}

export async function canonicalPathIfMissing(file: string): Promise<string> {
  if (!path.isAbsolute(file) || file.includes('\0'))
    throw new Error('Un chemin absolu est requis.');
  file = path.resolve(file);
  if (await inspectEntry(file)) return realpath(file);
  const parent = path.dirname(file);
  if (parent === file) throw new Error('Le volume sélectionné est introuvable.');
  return path.join(await canonicalPathIfMissing(parent), path.basename(file));
}

/** Before approaching a file, check every component below the approved directory. */
export async function scopedEntry(root: string, relative: string): Promise<Stats | undefined> {
  let current = root;
  for (const component of relative.split('/')) {
    if (!component || component === '..' || component === '.' || /[\\:\0]/.test(component))
      throw new Error('Chemin de migration invalide.');
    current = path.join(current, component);
    const info = await inspectEntry(current);
    if (!info) return;
    if (current === path.join(root, relative)) return info;
    if (!info.isDirectory()) throw new Error(`Dossier de stockage invalide : ${component}.`);
  }
}

export function sameFile(a: Stats, b: Stats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs
  );
}

async function openSnapshot(file: SnapshotFile) {
  const current = await inspectEntry(file.path);
  if (
    !current?.isFile() ||
    !sameFile(current, file.info) ||
    path.relative(file.path, await realpath(file.path)) !== ''
  )
    throw new Error('La source a changé pendant la migration. Ferme VS Code et réessaie.');
  const handle = await open(file.path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1 || !sameFile(info, file.info))
      throw new Error('La source a changé pendant la migration. Ferme VS Code et réessaie.');
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function readSnapshot(file: SnapshotFile, limit: number): Promise<Buffer> {
  if (file.info.size > limit)
    throw new Error(`Fichier de migration trop volumineux : ${path.basename(file.path)}.`);
  const handle = await openSnapshot(file);
  try {
    const bytes = await handle.readFile();
    if (bytes.length !== file.info.size || !sameFile(await handle.stat(), file.info))
      throw new Error('La source a changé pendant la migration. Ferme VS Code et réessaie.');
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function describeFile(file: SnapshotFile, destination?: string) {
  const input = await openSnapshot(file);
  try {
    if (destination) await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    const output = destination ? await open(destination, 'wx', 0o600) : undefined;
    const hash = createHash('sha256');
    let bytes = 0;
    try {
      for await (const chunk of input.createReadStream({ autoClose: false })) {
        hash.update(chunk);
        bytes += chunk.length;
        await output?.writeFile(chunk);
      }
      if (bytes !== file.info.size || !sameFile(await input.stat(), file.info))
        throw new Error('La source a changé pendant la migration. Ferme VS Code et réessaie.');
      await output?.sync();
      return { bytes, sha256: hash.digest('hex') };
    } finally {
      await output?.close();
    }
  } finally {
    await input.close();
  }
}

export async function writeSnapshot(file: string, bytes: string | Buffer, replace = false) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const handle = await open(file, replace ? 'w' : 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}
