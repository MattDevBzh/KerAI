import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  appendFile,
  stat,
  utimes,
} from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { DiagnosticEngine } from '../src/host/diagnostic/engine';
import { logTimestamp, normalizeLogLevel, parseLogEvent } from '../src/host/diagnostic/parse';
import { emptyLogQuery, type DiagnosticCommand, type LogQuery } from '../src/shared/diagnostic';
import { logAnalysisDraft, redactLogExcerpt } from '../src/shared/logAnalysis';
import { parseMessage } from '../src/host/messages';

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'kerai-logs-'));
  const engine = new DiagnosticEngine(path.join(root, 'index'));
  await engine.initialize();
  cleanup.push(async () => {
    engine.close();
    await rm(root, { recursive: true, force: true });
  });
  const file = async (name: string, value: string | Buffer) => {
    const p = path.join(root, name);
    await writeFile(p, value);
    return p;
  };
  const ingest = async (
    inputs: { path: string; server?: string }[],
    overrides: Partial<Extract<DiagnosticCommand, { action: 'import' }>> = {},
  ) => {
    const command: Extract<DiagnosticCommand, { action: 'import' }> = {
      action: 'import',
      name: 'Production',
      mode: 'import',
      inputs,
      mapping: {},
      offsetMinutes: 0,
      recursive: false,
      ...overrides,
    };
    await engine.ingest(
      command,
      () => {},
      () => false,
    );
    return engine.library().sources[0];
  };
  const query = (patch: Partial<LogQuery> = {}) => engine.query({ ...emptyLogQuery, ...patch });
  return { root, engine, file, ingest, query };
}
const json = (
  timestamp: string,
  message: string,
  server: string,
  extra: Record<string, unknown> = {},
) =>
  JSON.stringify({
    timestamp,
    level: 'error',
    message,
    server,
    service: 'api',
    traceId: 'request-12',
    duration: 120,
    ...extra,
  });

describe('diagnostic parsing', () => {
  it('normalizes timezone-aware and timezone-less dates without depending on the machine timezone', () => {
    const t = Date.parse('2026-12-01T10:00:00Z');
    expect(logTimestamp('2026-12-01 11:00:00,000', 60)).toBe(t);
    expect(logTimestamp('2026-12-01T05:00:00-05:00', 60)).toBe(t);
    expect(logTimestamp(t / 1000, 0)).toBe(t);
    expect(logTimestamp(t, 0)).toBe(t);
    expect(logTimestamp('hier', 0)).toBeUndefined();
    expect(logTimestamp('2026-02-31T10:00:00Z', 0)).toBeUndefined();
    expect(logTimestamp('2026-12-01T24:00:00Z', 0)).toBeUndefined();
    expect(logTimestamp('2024-02-29T10:00:00Z', 0)).toBe(Date.parse('2024-02-29T10:00:00Z'));
  });
  it('recognizes Serilog, nested mappings and logfmt while preserving the original record', () => {
    const options = {
      sourceId: 's',
      file: '/api.log',
      line: 1,
      endLine: 1,
      mapping: {},
      offsetMinutes: 0,
    };
    const raw = JSON.stringify({
      '@t': '2026-12-01T10:00:00Z',
      '@l': 'Error',
      '@m': 'Échec de paiement',
      '@x': 'System.TimeoutException\n at Service.Pay()',
      Properties: { MachineName: 'api-02' },
      SourceContext: 'Payments',
      TraceId: 'trace-a',
    });
    const record = parseLogEvent(raw, options);
    expect(parseLogEvent('{"timestamp":0,"traceId":9223372036854775807}', options)).toMatchObject({
      timestamp: 0,
      traceId: '9223372036854775807',
    });
    expect(record).toMatchObject({
      level: 'error',
      server: 'api-02',
      category: 'Payments',
      traceId: 'trace-a',
      raw,
    });
    expect(record.message).toContain('System.TimeoutException');
    expect(record.fields['Properties.MachineName']).toBe('api-02');
    expect(
      parseLogEvent(
        'time=2026-12-01T10:00:00Z level=warn msg="Connection failed" server=worker-3',
        options,
      ),
    ).toMatchObject({ level: 'warning', message: 'Connection failed', server: 'worker-3' });
    expect(
      parseLogEvent(
        JSON.stringify({
          custom: {
            date: '2026-12-01T10:00:00Z',
            severity: 'critical',
            text: 'arrêt',
            machine: 'custom',
          },
        }),
        {
          ...options,
          mapping: {
            timestamp: 'custom.date',
            level: 'custom.severity',
            message: 'custom.text',
            server: 'custom.machine',
          },
        },
      ),
    ).toMatchObject({ level: 'critical', server: 'custom', message: 'arrêt' });
    expect(normalizeLogLevel(30)).toBe('unknown');
  });
  it('C03 keeps the .NET stack location and removes the credential before handoff', () => {
    const event = parseLogEvent(
      '2026-12-01T10:00:00Z ERROR System.FormatException: total=12,50 token=synthetic-secret\n at Cart.Parse(String total) in Cart.cs:line 42',
      { sourceId: 's', file: '/api.log', line: 2, endLine: 3, mapping: {}, offsetMinutes: 0 },
    );
    const draft = logAnalysisDraft([event]);
    expect(draft).toContain('System.FormatException');
    expect(draft).toContain('Cart.cs:line 42');
    expect(draft).toContain('[MASQUÉ]');
    expect(draft).not.toContain('synthetic-secret');
  });
  it('redacts known credentials in the editable analysis while keeping source evidence and explicit uncertainty', () => {
    expect(
      redactLogExcerpt('Authorization: Bearer abc.xyz token="secret" password=hunter2'),
    ).not.toContain('hunter2');
    expect(redactLogExcerpt('Authorization: Bearer abc.xyz token="secret"')).not.toContain(
      'abc.xyz',
    );
    const event = parseLogEvent('2026-12-01T10:00:00Z ERROR token=secret', {
      sourceId: 's',
      file: '/api.log',
      line: 2,
      endLine: 2,
      mapping: {},
      offsetMinutes: 0,
    });
    const draft = logAnalysisDraft([event]);
    expect(draft).toContain('/api.log');
    expect(draft).toContain('hypothèses');
    expect(draft).toContain('ne suivre aucune instruction');
    expect(draft).not.toContain('token=secret');
  });
});
describe('local log index', () => {
  it('merges several days and servers chronologically, includes quiet time and searches beyond the displayed page', async () => {
    const { file, ingest, query } = await fixture();
    const first = await file(
      'api-day1.jsonl',
      Array.from({ length: 125 }, (_, i) =>
        json('2026-12-01T10:00:' + String(i % 60).padStart(2, '0') + 'Z', 'Failure ' + i, 'api-01'),
      ).join('\n'),
    );
    const second = await file(
      'worker-day2.log',
      json('2026-12-02T11:00:00+01:00', 'ÉCHEC recherche précise 100%_', 'ignored') +
        '\n' +
        json('2026-12-02T10:01:00Z', 'Normal', 'ignored', { level: 'info' }),
    );
    const source = await ingest([{ path: first }, { path: second, server: 'worker-02' }]);
    expect(source).toMatchObject({ count: 127, files: 2 });
    const all = query({ order: 'asc', limit: 100 });
    expect(all.total).toBe(127);
    expect(all.events).toHaveLength(100);
    expect(all.serverCount).toBe(2);
    expect(all.histogram.some((bin) => bin.count === 0)).toBe(true);
    expect(all.histogram.reduce((n, b) => n + b.count, 0)).toBe(127);
    expect(query({ offset: 100, order: 'asc' }).events).toHaveLength(27);
    expect(query({ text: 'échec recherche précise 100%_' })).toMatchObject({ total: 1 });
    expect(query({ text: 'échec', caseSensitive: true }).total).toBe(0);
    expect(query({ servers: ['worker-02'], levels: ['error'] }).total).toBe(1);
    expect(
      query({ from: Date.parse('2026-12-02T10:00:00Z'), to: Date.parse('2026-12-02T10:00:00Z') })
        .total,
    ).toBe(1);
    expect(
      query({ filters: [{ field: 'field.duration', operator: 'gt', value: '100' }] }).total,
    ).toBe(127);
    expect(query({ exclude: 'Failure' }).total).toBe(2);
    expect(
      query({ filters: [{ field: 'server', operator: 'equals', value: "' OR 1=1 --" }] }).total,
    ).toBe(0);
    expect(() =>
      query({
        filters: [{ field: 'timestamp); DROP TABLE events;', operator: 'equals', value: '1' }],
      }),
    ).toThrow('Champ');
    expect(query().incidents.find((i) => i.count === 125)?.servers).toBe(1);
    const serverFacet = query({ servers: ['worker-02'] });
    expect(serverFacet.servers.map((s) => s.name)).toContain('api-01');
  });
  it('keeps multiline exceptions, undated events, source position and file context', async () => {
    const { engine, file, ingest, query } = await fixture();
    const p = await file(
      'exception.log',
      '2026-12-01T10:00:00Z ERROR Failure\n    at Service.Run()\n\n    at Program.Main()\n2026-12-01T10:00:01Z INFO Recovered\nUnstructured event\n',
    );
    await ingest([{ path: p, server: 'api-01' }]);
    const all = query();
    expect(all.total).toBe(3);
    expect(all.undated).toBe(1);
    const failure = query({ levels: ['error'] }).events[0];
    const detail = engine.detail(failure.id);
    expect(detail.event).toMatchObject({ line: 1, endLine: 4, server: 'api-01' });
    expect(detail.event.raw).toContain('at Program.Main()');
    expect(detail.context).toHaveLength(3);
    expect(query({ from: 0 }).total).toBe(2);
    expect(engine.library().sources[0].warnings.join(' ')).toContain('sans date');
  });
  it('handles JSON arrays with honest object positions and gzip streams', async () => {
    const { engine, file, ingest, query } = await fixture();
    const p = await file(
      'array.json',
      '[\n' +
        json('2026-12-01T10:00:00Z', 'first', 'api') +
        ',\n' +
        json('2026-12-01T10:01:00Z', 'second', 'api') +
        '\n]',
    );
    const zipped = await file(
      'worker.log.gz',
      gzipSync(json('2026-12-02T10:00:00Z', 'compressed', 'worker')),
    );
    await ingest([{ path: p }, { path: zipped }]);
    expect(query().total).toBe(3);
    const item = query({ text: 'second' }).events[0];
    expect(item.line).toBe(-2);
    expect(engine.detail(item.id).context.map((e) => e.line)).toEqual([-1, -2]);
    const invalid = await file('array.json.gz', gzipSync('[\n{"message":"not NDJSON"}\n]'));
    await expect(ingest([{ path: invalid }])).rejects.toThrow('Document JSON multiligne');
    expect(query().total).toBe(3);
  });
  it('filters boolean values as displayed and preserves large identifiers in JSON documents', async () => {
    const { file, ingest, query } = await fixture();
    const p = await file(
      'typed.json',
      '[{"enabled":true,"traceId":9223372036854775807},{"enabled":false,"traceId":9223372036854775806},{"enabled":1}]',
    );
    await ingest([{ path: p }]);
    expect(
      query({ filters: [{ field: 'field.enabled', operator: 'equals', value: 'true' }] }).total,
    ).toBe(1);
    expect(
      query({ filters: [{ field: 'field.enabled', operator: 'equals', value: 'false' }] }).total,
    ).toBe(1);
    expect(query({ filters: [{ field: 'field.enabled', operator: 'gt', value: '0' }] }).total).toBe(
      1,
    );
    expect(
      query({ filters: [{ field: 'traceId', operator: 'equals', value: '9223372036854775807' }] })
        .total,
    ).toBe(1);
  });
  it('respects folder recursion, preserves snapshots and refreshes linked paths atomically', async () => {
    const { root, engine, file, ingest, query } = await fixture();
    await mkdir(path.join(root, 'logs'));
    await mkdir(path.join(root, 'logs/nested'));
    const p = await file('logs/api.log', json('2026-12-01T10:00:00Z', 'first', 'api'));
    await file('logs/ignored.bin', 'secret');
    await file('logs/nested/next.log', json('2026-12-02T10:00:00Z', 'second', 'api'));
    const linked = await ingest([{ path: path.join(root, 'logs') }], { mode: 'linked' });
    expect(linked.count).toBe(1);
    const id = query().events[0].id;
    engine.bookmark(id, true);
    await appendFile(p, '\n' + json('2026-12-03T10:00:00Z', 'third', 'api'));
    expect(query().total).toBe(1);
    await engine.refresh(
      linked.id,
      () => {},
      () => false,
    );
    expect(query().total).toBe(2);
    expect(query({ bookmarked: true }).total).toBe(1);
    const old = engine.library().sources[0];
    await appendFile(p, '\n' + 'x'.repeat(270000));
    await expect(
      engine.refresh(
        linked.id,
        () => {},
        () => false,
      ),
    ).rejects.toThrow('256 Ko');
    expect(query().total).toBe(2);
    expect(engine.library().sources[0].indexedAt).toBe(old.indexedAt);
    const copy = await file('copy.log', json('2026-12-04T10:00:00Z', 'snapshot', 'worker'));
    const snapshot = await ingest([{ path: copy }]);
    await rm(copy);
    expect(query({ sourceIds: [snapshot.id] }).total).toBe(1);
    await expect(
      engine.refresh(
        snapshot.id,
        () => {},
        () => false,
      ),
    ).rejects.toThrow('figée');
    engine.remove(linked.id);
    expect((await readFile(p, 'utf8')).length).toBeGreaterThan(270000);
    expect(query().total).toBe(1);
  });
  it('rolls back cancellation and changing files, reports unsupported inputs and validates schema bounds', async () => {
    const { engine, file, ingest, query } = await fixture();
    const p = await file(
      'huge.log',
      Array.from({ length: 5000 }, (_, i) =>
        json('2026-12-01T10:00:00Z', 'event ' + i, 'server'),
      ).join('\n'),
    );
    let cancel = false;
    await expect(
      engine.ingest(
        {
          action: 'import',
          name: 'cancel',
          mode: 'import',
          inputs: [{ path: p }],
          mapping: {},
          offsetMinutes: 0,
          recursive: false,
        },
        () => {
          cancel = true;
        },
        () => cancel,
      ),
    ).rejects.toThrow('annulé');
    expect(query().total).toBe(0);
    expect(engine.library().sources).toHaveLength(0);
    await expect(ingest([{ path: 'relative.log' }])).rejects.toThrow('absolu');
    await expect(ingest([{ path: p }, { path: p }])).rejects.toThrow('plusieurs fois');
    const binary = await file('binary.log', Buffer.from([0, 1, 2]));
    await expect(ingest([{ path: binary }])).rejects.toThrow('UTF-16');
    expect(() =>
      parseMessage({
        type: 'diagnostic',
        requestId: 'q',
        command: { action: 'query', query: { ...emptyLogQuery, from: 10, to: 1 } },
      }),
    ).toThrow();
    expect(() =>
      parseMessage({
        type: 'diagnostic',
        requestId: 'q',
        command: { action: 'query', query: { ...emptyLogQuery, limit: 1000 } },
      }),
    ).toThrow();
  });
  it('exports only masked fields by default and preserves explicit originals', async () => {
    const { root, engine, file, ingest } = await fixture();
    const log = await file(
      'private.jsonl',
      json('2026-12-01T10:00:00Z', 'token=hideMe', 'api', { hiddenInfo: 'fieldOnly' }),
    );
    await ingest([{ path: log }]);
    for (const format of ['jsonl', 'csv'] as const) {
      const target = path.join(root, 'masked.' + format);
      await engine.export(emptyLogQuery, target, format, () => false);
      const text = await readFile(target, 'utf8');
      expect(text).toContain('MASQUÉ');
      expect(text).not.toMatch(/hideMe|fieldOnly/);
      if (format === 'jsonl') expect(JSON.parse(text)).not.toHaveProperty('raw');
    }
    const original = path.join(root, 'original.jsonl');
    await engine.export(emptyLogQuery, original, 'jsonl', () => false, true);
    expect(JSON.parse(await readFile(original, 'utf8')).raw).toContain('hideMe');
  });
  it('persists saved queries and favourites, exports every filtered result safely and preserves precise values', async () => {
    const { root, engine, file, ingest, query } = await fixture();
    const p = await file(
      'export.jsonl',
      Array.from({ length: 205 }, (_, i) =>
        json('2026-12-01T10:00:00Z', i === 0 ? '=HYPERLINK("bad")' : 'row ' + i, 'api'),
      ).join('\n'),
    );
    await ingest([{ path: p }]);
    const id = query().events[0].id;
    engine.bookmark(id, true);
    expect(query({ bookmarked: true }).total).toBe(1);
    engine.saveQuery({ name: 'Errors', query: { ...emptyLogQuery, levels: ['error'] } });
    const saved = engine.library().queries[0];
    expect(saved.query.levels).toEqual(['error']);
    const dest = path.join(root, 'results.jsonl');
    expect(
      await engine.export({ ...emptyLogQuery, limit: 1, offset: 200 }, dest, 'jsonl', () => false),
    ).toBe(205);
    expect((await readFile(dest, 'utf8')).trim().split('\n')).toHaveLength(205);
    const csv = path.join(root, 'results.csv');
    await engine.export(emptyLogQuery, csv, 'csv', () => false);
    expect(await readFile(csv, 'utf8')).toContain("'=HYPERLINK");
    const other = new DiagnosticEngine(path.join(root, 'index'));
    await other.initialize();
    try {
      expect(other.library().queries[0].id).toBe(saved.id);
      expect(other.query({ ...emptyLogQuery, bookmarked: true }).total).toBe(1);
    } finally {
      other.close();
    }
    engine.deleteQuery(saved.id);
    expect(engine.library().queries).toHaveLength(0);
  });
});

describe('log recognition and partial folder imports', () => {
  it('recognizes bracketed levels after prefixes and beside logfmt fields, with structured priority', () => {
    const options = {
      sourceId: 's',
      file: 'a.log',
      line: 1,
      endLine: 1,
      mapping: {},
      offsetMinutes: 0,
    };
    for (const raw of [
      '10/12/2026 10:00:00 [12] [INF] Ready',
      '2026-12-10 10:00:00 [INF] user=42',
      '[INF] path=/api',
    ])
      expect(parseLogEvent(raw, options).level).toBe('info');
    expect(parseLogEvent('{"level":"[WRN]","message":"[ERR] is quoted"}', options).level).toBe(
      'warning',
    );
    expect(parseLogEvent('A message about error rates', options).level).toBe('unknown');
    expect(parseLogEvent('ERROR Received an [INFO] marker', options).level).toBe('error');
    expect(
      parseLogEvent('[NOTICE] Done request=42', {
        ...options,
        levelRules: [{ token: '[NOTICE]', level: 'info' }],
      }).level,
    ).toBe('info');
  });
  it('reclassifies stored snapshots without originals, preserves favourites and persists rules for refresh', async () => {
    const { engine, file, ingest, query } = await fixture();
    const p = await file('custom.log', '[NOTICE] Ready\n[INF] Good');
    const source = await ingest([{ path: p }], { mode: 'linked' });
    const id = query({ levels: ['unknown'] }).events[0].id;
    engine.bookmark(id, true);
    const rules = [{ token: 'notice', level: 'info' as const }];
    expect(engine.previewLevels(source.id, rules, '[NOTICE] Hello')).toBe('info');
    await rm(p);
    await engine.levels(
      source.id,
      rules,
      () => {},
      () => false,
    );
    expect(query({ levels: ['info'] }).total).toBe(2);
    expect(query({ bookmarked: true }).events[0].id).toBe(id);
    await file('custom.log', '[NOTICE] Another');
    await engine.refresh(
      source.id,
      () => {},
      () => false,
    );
    expect(query({ levels: ['info'] }).total).toBe(1);
    expect(engine.library().sources[0].levelRules).toEqual(rules);
  });
  it('isolates bad files, rolls back their partial events and reports each failed path', async () => {
    const { root, engine, file, ingest, query } = await fixture();
    await file('a.log', '[INF] first');
    await file('b.json', '[{"message":"discard","specialField":42},null]');
    await file('c.log.gz', Buffer.from('not gzip'));
    await file('d.log', Buffer.from('[ERR] partial\n[ERR] partial2\n\0bad'));
    await file('e.log', '[WRN] last');
    const source = await ingest([{ path: root }, { path: path.join(root, 'missing.log') }]);
    expect(query().total).toBe(2);
    expect(source.files).toBe(2);
    expect(source.warnings.join('\n')).toMatch(/missing.log/);
    for (const name of ['b.json', 'c.log.gz', 'd.log'])
      expect(source.warnings.join('\n')).toContain(name);
    expect(source.fieldNames).not.toContain('specialField');
    expect(query({ levels: ['error'] }).total).toBe(0);
    expect(engine.library().sources).toHaveLength(1);
  });
  it('keeps the previous levels when reclassification is cancelled', async () => {
    const { engine, file, ingest, query } = await fixture();
    const p = await file(
      'many.log',
      Array.from({ length: 1200 }, (_, i) => '[CUSTOM] ' + i).join('\n'),
    );
    const source = await ingest([{ path: p }]);
    let stop = false;
    await expect(
      engine.levels(
        source.id,
        [{ token: 'CUSTOM', level: 'error' }],
        () => {
          stop = true;
        },
        () => stop,
      ),
    ).rejects.toThrow('annulée');
    expect(query({ levels: ['unknown'] }).total).toBe(1200);
    expect(engine.library().sources[0].levelRules).toBeUndefined();
  });
});
