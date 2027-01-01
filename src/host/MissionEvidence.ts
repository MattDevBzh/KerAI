import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { nativeTestSnapshot } from './NativeTestEvidence';
import type { Feature, TestEvidence } from '../shared/types';
import type { Evidence, Mission } from '../shared/supervisor';
import { gitRead } from './gitRead';
import { gitHead } from './ToolHost';
export const fingerprint = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function classifyTest(t: TestEvidence, base: boolean) {
  const text = (t.stdout + '\n' + t.stderr).replace(/\x1b\[[0-9;]*m/g, '');
  const matches = [
    ...text.matchAll(
      /(?:^|\n)\s*(?:Tests?\s*:?\s*|# tests\s+)(\d+)\s*(?:passed|failed|$)|(?:^|\n)\s*(\d+) (?:passed|failed)\b/gim,
    ),
  ];
  const cases = matches.length === 1 ? Number(matches[0][1] ?? matches[0][2]) : undefined;
  if (
    !cases ||
    t.error ||
    t.truncated ||
    t.exitCode === null ||
    /compil(?:ation|e) (?:error|failed)|error TS\d+|cannot find module|no tests|test suites failed to run/i.test(
      text,
    )
  )
    return { cases, result: 'Non concluant' };
  if (base)
    return {
      cases,
      result:
        t.exitCode !== 0 && /\b(?:AssertionError|expect\(|assertion failed)\b/i.test(text)
          ? 'Échec observé · confirmer le cas attendu'
          : 'Reproduction non établie',
    };
  return {
    cases,
    result:
      t.exitCode === 0 && !/\b[1-9]\d* failed\b/i.test(text)
        ? 'Exécution réussie'
        : 'Contrôle en échec',
  };
}
/** Artifacts live outside the checkout. Never accept an agent declaration as a test receipt. */
export async function collectEvidence(root: string, folder: string, m: Mission, f: Feature) {
  const snap = await nativeTestSnapshot(
    root,
    f.projects?.map(({ id }) => ({ id, path: root })),
  );
  const head = await gitHead(root);
  const status =
    head !== m.head
      ? await gitRead(root, ['status', '--porcelain=v1', '--untracked-files=all'], {
          rawOutput: true,
        })
      : undefined;
  const clean =
    !!status &&
    !status.code &&
    !status.truncated &&
    !status.stdout &&
    (await gitHead(root)) === head;
  const results: Evidence[] = [];
  await mkdir(folder, { recursive: true });
  for (const step of f.steps)
    for (const a of step.attempts)
      for (const t of a.evidence ?? []) {
        if (t.source !== 'host') continue;
        const base =
          step.policy === 'read-only' &&
          f.steps.findIndex((s) => s.policy !== 'read-only') > f.steps.indexOf(step);
        const contract = fingerprint([m.id, m.head, m.need, m.criteria, m.exclusions, m.team]);
        const artifact = fingerprint({
          id: m.id,
          attempt: a.id,
          command: t.command,
          args: t.args,
          receipt: t,
          contract,
        });
        const file = join(folder, artifact + '.json'),
          data = JSON.stringify({
            id: m.id,
            attempt: a.id,
            command: t.command,
            args: t.args,
            receipt: t,
            contract,
          });
        try {
          await writeFile(file, data, { flag: 'wx', mode: 0o600 });
        } catch (err) {
          if (
            (err as NodeJS.ErrnoException).code !== 'EEXIST' ||
            (await readFile(file, 'utf8')) !== data
          )
            throw err;
        }
        const commit =
          clean &&
          t.native &&
          t.fileHashes &&
          Object.keys(t.fileHashes).length &&
          fingerprint(t.fileHashes) === fingerprint(snap.files)
            ? head
            : undefined;
        const current =
          !!t.native &&
          !t.error &&
          !!(commit || (t.native.snapshot === snap.digest && head === m.head)) &&
          a === step.attempts.at(-1) &&
          !['stale', 'pending'].includes(step.status);
        results.push({
          artifact,
          commit,
          at: t.finishedAt,
          attempt: a.id,
          test: t.name,
          head: m.head,
          purpose: base ? 'base' : 'validation',
          digest: t.native?.snapshot ?? fingerprint(t.fileHashes),
          current,
          ...classifyTest(t, base),
        });
      }
  return results;
}
