import type { ProductionObservation, ProductionProbe } from '../shared/devopsOperations';
import { productionProbeSchema } from '../core/devopsOperationsSchemas';

export async function inspectProduction(
  input: ProductionProbe,
  buildId: number,
  expectedCommit: string,
  http: typeof fetch = fetch,
): Promise<ProductionObservation> {
  const probe = productionProbeSchema.parse(input);
  const result: ProductionObservation = {
    environmentId: probe.environmentId,
    buildId,
    url: probe.url,
    expectedCommit,
    status: 'unknown',
    detail: 'Version servie non établie.',
    fetchedAt: new Date().toISOString(),
  };
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(expectedCommit))
    throw new Error('Le commit attendu est absent du build.');
  try {
    const response = await http(probe.url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      result.detail = `Point de contrôle inaccessible (HTTP ${response.status}).`;
      return result;
    }
    if (!response.headers.get('content-type')?.toLowerCase().includes('json')) {
      result.detail = 'Le point de contrôle ne renvoie pas de JSON.';
      return result;
    }
    const reader = response.body?.getReader();
    if (!reader) return result;
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 128000) {
          await reader.cancel();
          throw new Error('oversize');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const json: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const field = (path: string) =>
      path
        .split('.')
        .reduce<unknown>(
          (value, key) =>
            value && typeof value === 'object' && Object.hasOwn(value, key)
              ? (value as Record<string, unknown>)[key]
              : undefined,
          json,
        );
    const commit = field(probe.commitPath),
      version = field(probe.versionPath);
    if (typeof version === 'string')
      result.version = version.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120);
    if (typeof commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(commit)) {
      result.detail =
        'Le champ de commit doit contenir une empreinte complète. Vérifie le chemin JSON configuré.';
      return result;
    }
    result.reportedCommit = commit.toLowerCase();
    result.status = commit.toLowerCase() === expectedCommit.toLowerCase() ? 'matches' : 'differs';
    result.detail =
      result.status === 'matches'
        ? 'Le point de contrôle annonce le commit du build sélectionné.'
        : 'Le point de contrôle annonce un autre commit.';
  } catch {
    result.detail =
      'Lecture impossible : vérifie l’URL, son certificat et son accès. Les redirections ne sont pas suivies.';
  }
  return result;
}
