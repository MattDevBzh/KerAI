import * as assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DiagnosticService } from '../src/host/DiagnosticService';
import {
  emptyLogQuery,
  type DiagnosticCommand,
  type DiagnosticResult,
} from '../src/shared/diagnostic';

// Run the worker from the installed VSIX in the real extension host, with isolated synthetic logs.
export async function diagnosticExtensionSmoke(appPath: string) {
  const root = await mkdtemp(join(tmpdir(), 'kerai-vscode-diagnostic-'));
  const replies = new Map<string, DiagnosticResult>();
  const service = new DiagnosticService(
    {
      appPath,
      storagePath: join(root, 'storage'),
      showOpenDialog: async () => undefined,
      showSaveDialog: async () => undefined,
    },
    (result) => {
      if (!result.progress) replies.set(result.requestId, result);
    },
  );
  const call = async (command: DiagnosticCommand) => {
    const requestId = randomUUID();
    await service.handle({ type: 'diagnostic', requestId, command });
    const result = replies.get(requestId);
    assert.ok(result);
    assert.equal(result.error, undefined);
    return result;
  };
  try {
    const paths = [join(root, 'api-08.jsonl'), join(root, 'worker-09.jsonl')];
    await writeFile(
      paths[0],
      '{"timestamp":"2026-12-08T10:00:00Z","level":"error","server":"api-01","message":"Failure","traceId":9223372036854775807}',
    );
    await writeFile(
      paths[1],
      '{"timestamp":"2026-12-09T10:00:00Z","level":"info","server":"worker-02","message":"Recovered","traceId":9223372036854775807}',
    );
    await call({
      action: 'import',
      name: 'Smoke',
      mode: 'import',
      inputs: paths.map((path) => ({ path })),
      mapping: {},
      offsetMinutes: 0,
      recursive: false,
    });
    const result = await call({
      action: 'query',
      query: {
        ...emptyLogQuery,
        filters: [{ field: 'traceId', operator: 'equals', value: '9223372036854775807' }],
      },
    });
    assert.equal(result.search?.total, 2);
    assert.equal(result.search?.serverCount, 2);
    console.log(
      'PASS: packaged Diagnostic worker in VS Code; two days, two servers, exact correlation identifiers.',
    );
  } finally {
    await service.dispose();
    await rm(root, { recursive: true, force: true });
  }
}
