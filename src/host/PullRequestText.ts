import { createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff';
import { redact } from './process';
import { lineOffsets, MAX_TEXT_BYTES } from './textFiles';

export type PrFile = {
  path: string;
  previousPath?: string;
  status: string;
  objectType?: string;
};

/** Only the provider's inventory can identify an absent side. A failed read is never an empty file. */
export function diffPaths(file: PrFile) {
  if (file.objectType && file.objectType.toLowerCase() !== 'blob')
    throw new Error('Diff réservé aux fichiers de la PR, hors dossiers et sous-modules.');
  const flags = file.status.toLowerCase().split(/[,\s]+/);
  const renamed = flags.some((flag) => flag.includes('rename'));
  if (renamed && !file.previousPath)
    throw new Error('Ancien chemin du renommage inconnu. Vérifier les versions avec read.');
  const added = !renamed && flags.some((flag) => flag === 'add' || flag === 'added');
  const removed = !renamed && flags.some((flag) => flag === 'delete' || flag === 'removed');
  if (added && removed) throw new Error('Statut de fichier ambigu dans la PR.');
  return {
    before: added ? undefined : (file.previousPath ?? file.path),
    after: removed ? undefined : file.path,
  };
}

export function prDiff(paths: ReturnType<typeof diffPaths>, before: string, after: string) {
  // Limit both tokenization and the edit search on very large rewrites.
  for (const text of [before, after]) {
    if (Buffer.byteLength(text) > MAX_TEXT_BYTES)
      throw new Error('Diff limité à 4 Mio par version. Utiliser read par pages.');
    let lines = text.endsWith('\n') ? 0 : 1;
    for (let i = 0; i < text.length; i++)
      if (text[i] === '\n' && ++lines > 100_000)
        throw new Error('Diff limité à 100 000 lignes par version. Utiliser read par pages.');
  }
  const diff = createTwoFilesPatch(
    paths.before ? 'a/' + paths.before : '/dev/null',
    paths.after ? 'b/' + paths.after : '/dev/null',
    before,
    after,
    undefined,
    undefined,
    { context: 3, headerOptions: FILE_HEADERS_ONLY, timeout: 500 },
  );
  if (diff === undefined)
    throw new Error('Calcul du diff trop long. Comparer les versions avec read par pages.');
  return diff;
}

// Copilot CLI saves larger results to a temporary file. PR agents cannot open that file.
export const PR_RESULT_BYTES = 20 * 1024;
export const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

type View = 'overview' | 'diff' | 'source' | 'base';
type Range = [number, number];
type Document = { path: string; raw: string; display?: { text: string; offsets: number[] } };

function lineAt(offsets: number[], index: number) {
  let lo = 0,
    hi = offsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid] <= index) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Prefer whole lines. A single oversized line can resume at a UTF-16 column. */
function fitPage(text: string, from: number, end: number, budget: number) {
  if (budget < 8) throw new Error('Chemin trop long pour une page de relecture.');
  if (end - from <= budget && jsonBytes(text.slice(from, end)) <= budget) return end;
  let lo = from,
    hi = Math.min(end, from + budget);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (jsonBytes(text.slice(from, mid)) <= budget) lo = mid;
    else hi = mid - 1;
  }
  const newline = text.slice(from, lo).lastIndexOf('\n');
  if (newline >= 0) return from + newline + 1;
  return /[\uD800-\uDBFF]/.test(text[lo - 1]) ? lo - 1 : lo;
}

/** One pinned PR per attempt. Retain the last document per view and the unread ranges per path. */
export class PullRequestText {
  private cache = new Map<View, Document>();
  private gaps = new Map<string, Range[]>();

  async load(view: View, path: string, fetch: () => Promise<string>) {
    const cached = this.cache.get(view);
    if (cached?.path === path) return cached;
    const doc: Document = { path, raw: await fetch() };
    this.cache.set(view, doc);
    return doc;
  }

  page(
    view: View,
    doc: Document,
    metadata: Record<string, unknown>,
    {
      startLine = 1,
      endLine = startLine + 1999,
      startColumn = 1,
    }: { startLine?: number; endLine?: number; startColumn?: number },
  ) {
    // Redact the whole document before slicing it, including across page boundaries.
    if (!doc.display) {
      const text = redact(doc.raw);
      doc.display = { text, offsets: lineOffsets(text) };
    }
    const { text, offsets } = doc.display;
    const path = doc.path || undefined;
    if (startLine > offsets.length || endLine < startLine || endLine - startLine >= 2000)
      throw new Error(
        `Plage invalide. ${offsets.length} lignes disponibles, 2 000 lignes par page au maximum.`,
      );
    const from = offsets[startLine - 1] + startColumn - 1;
    if (
      startColumn > 1 &&
      (from >= (offsets[startLine] ?? text.length) || /[\uDC00-\uDFFF]/.test(text[from]))
    )
      throw new Error('Colonne invalide. Reprendre les paramètres next.');
    // Include both copies of the path, plus room for line numbers, flags and continuation keys.
    const budget = PR_RESULT_BYTES - jsonBytes({ ...metadata, path, next: { path } }) - 384;
    const to = fitPage(text, from, offsets[endLine] ?? text.length, budget);
    const key = view + ':' + path;
    const gaps = this.gaps.get(key) ?? [[0, text.length]];
    const remaining: Range[] = [];
    for (const [first, last] of gaps) {
      if (first < from) remaining.push([first, Math.min(last, from)]);
      if (last > to) remaining.push([Math.max(first, to), last]);
    }
    this.gaps.set(key, remaining);
    const gap = remaining[0];
    const nextStartLine = gap && lineAt(offsets, gap[0]);
    const next = gap && {
      ...(view === 'diff' || view === 'overview'
        ? { operation: view }
        : { operation: 'read', side: view }),
      path,
      startLine: nextStartLine,
      startColumn: gap[0] - offsets[nextStartLine - 1] + 1,
      endLine: Math.min(lineAt(offsets, gap[1] - 1), nextStartLine + 1999),
    };
    return {
      ...metadata,
      path,
      startLine,
      startColumn,
      endLine: lineAt(offsets, Math.max(to - 1, 0)),
      totalLines: offsets.length,
      complete: !gap,
      truncated: !!gap,
      nextStartLine,
      next,
      [view === 'diff' ? 'diff' : view === 'overview' ? 'description' : 'content']: text.slice(
        from,
        to,
      ),
    };
  }
}
