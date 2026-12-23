import { maskedLogEvent } from '../../shared/logAnalysis';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createReadStream } from 'node:fs';
import { mkdir, stat, realpath, readdir, readFile, open, chmod } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createGunzip } from 'node:zlib';
import { setImmediate as yieldLoop } from 'node:timers/promises';
import type {
  DiagnosticCommand,
  LogEvent,
  LogLibrary,
  LogQuery,
  LogSearch,
  LogSource,
  LogLevelRule,
  SavedLogQuery,
} from '../../shared/diagnostic';
import { parseLogEvent, parseLogJson, isContinuation, incidentSignature } from './parse';

class ImportStopped extends Error {}
const MAX_BYTES = 512 * 1024 * 1024,
  MAX_EVENTS = 1_000_000,
  MAX_EVENT_BYTES = 262144;
const supported = /\.(?:log(?:\.\d+)?|txt|json|jsonl|ndjson)(?:\.gz)?$/i;
type ImportCommand = Extract<DiagnosticCommand, { action: 'import' }>;
type FileInfo = { path: string; server?: string; size: number; mtime: number };
type Progress = (value: { events: number; bytes: number; file: string }) => void;
export class DiagnosticEngine {
  private db!: DatabaseSync;
  constructor(private directory: string) {}
  async initialize() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const file = path.join(this.directory, 'logs.sqlite');
    this.db = new DatabaseSync(file);
    await chmod(file, 0o600);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    this.db.function('fold', { deterministic: true }, (value) => String(value ?? '').toLowerCase());
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, value TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, sourceId TEXT NOT NULL, file TEXT NOT NULL, line INTEGER NOT NULL, endLine INTEGER NOT NULL, timestamp INTEGER, originalTime TEXT, level TEXT NOT NULL, server TEXT NOT NULL, service TEXT NOT NULL, category TEXT NOT NULL, traceId TEXT NOT NULL, message TEXT NOT NULL, raw TEXT NOT NULL, fields TEXT NOT NULL, signature TEXT NOT NULL, search TEXT NOT NULL);' +
        'CREATE INDEX IF NOT EXISTS events_source ON events(sourceId); CREATE INDEX IF NOT EXISTS events_time ON events(timestamp);' +
        'CREATE INDEX IF NOT EXISTS events_level ON events(level); CREATE INDEX IF NOT EXISTS events_server ON events(server);' +
        'CREATE INDEX IF NOT EXISTS events_trace ON events(traceId); CREATE INDEX IF NOT EXISTS events_signature ON events(signature);' +
        'CREATE INDEX IF NOT EXISTS events_file ON events(sourceId,file,line);' +
        'CREATE TABLE IF NOT EXISTS bookmarks (id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS queries (id TEXT PRIMARY KEY,value TEXT NOT NULL);',
    );
  }
  close() {
    this.db?.close();
  }
  library(): LogLibrary {
    return {
      sources: this.db
        .prepare('SELECT value FROM sources ORDER BY rowid DESC')
        .all()
        .map((row) => JSON.parse(String(row.value)) as LogSource),
      queries: this.db
        .prepare('SELECT value FROM queries ORDER BY rowid DESC')
        .all()
        .map((row) => JSON.parse(String(row.value)) as SavedLogQuery),
    };
  }
  private source(id: string) {
    const source = this.library().sources.find((item) => item.id === id);
    if (!source) throw Error('Source introuvable. Actualise la liste.');
    return source;
  }
  private async files(
    command: ImportCommand,
    warnings: string[],
    cancelled: () => boolean,
  ): Promise<FileInfo[]> {
    const files: FileInfo[] = [],
      seen = new Set<string>();
    let visited = 0;
    const visit = async (
      input: string,
      server: string | undefined,
      depth: number,
      explicit: boolean,
    ) => {
      if (cancelled())
        throw new ImportStopped('Import annulé. La lecture précédente est conservée.');
      if (++visited > 20_000)
        throw new ImportStopped('Trop de fichiers parcourus. Choisis un dossier plus précis.');
      try {
        const location = await realpath(input);
        if (seen.has(location))
          throw new ImportStopped(
            'Un même fichier ou dossier apparaît plusieurs fois : ' + location,
          );
        seen.add(location);
        const info = await stat(location);
        if (info.isDirectory()) {
          if (depth > 8) throw Error('Arborescence trop profonde. Choisis un dossier plus précis.');
          for (const entry of (await readdir(location, { withFileTypes: true })).sort((a, b) =>
            a.name.localeCompare(b.name),
          )) {
            if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
            if (
              (entry.isFile() && supported.test(entry.name)) ||
              (entry.isDirectory() && command.recursive)
            )
              await visit(path.join(location, entry.name), server, depth + 1, false);
          }
        } else if (info.isFile() && (explicit || supported.test(location))) {
          if (files.length >= 1000)
            throw new ImportStopped('Limite de 1 000 fichiers par source. Sépare les périodes.');
          if (info.size > MAX_BYTES)
            throw Error('Un fichier dépasse 512 Mo. Sépare la période à importer.');
          files.push({ path: location, server, size: info.size, mtime: info.mtimeMs });
        } else if (explicit)
          throw Error('Ce chemin ne désigne pas un fichier régulier ou un dossier.');
      } catch (error) {
        if (error instanceof ImportStopped) throw error;
        warnings.push(input + ' : ' + (error as Error).message);
      }
    };
    for (const input of command.inputs) {
      if (!path.isAbsolute(input.path))
        throw Error('Indique un chemin absolu vers un fichier ou un dossier.');
      await visit(input.path, input.server, 0, true);
    }
    if (!files.length) throw Error('Aucun fichier exploitable. ' + warnings.join('\n'));
    return files;
  }
  async ingest(
    command: ImportCommand,
    progress: Progress,
    cancelled: () => boolean,
    previousId?: string,
  ) {
    if (!previousId && this.library().sources.length >= 100)
      throw Error('Limite de 100 sources. Retire une ancienne importation.');
    const warnings: string[] = [];
    const files = await this.files(command, warnings, cancelled);
    const fingerprint = createHash('sha256').update(JSON.stringify(files)).digest('hex');
    if (
      previousId &&
      !warnings.length &&
      !this.source(previousId).warnings.some((w) => w.startsWith('Fichier ignoré :')) &&
      this.source(previousId).fingerprint === fingerprint
    )
      return 'Les fichiers n’ont pas changé.';
    const id = previousId ?? randomUUID();
    const levelRules = previousId ? this.source(previousId).levelRules : undefined;
    let filesRead = 0;
    let count = 0,
      bytes = 0,
      undated = 0,
      unknown = 0,
      lastProgress = 0;
    const fieldNames = new Set<string>();
    const check = () => {
      if (cancelled())
        throw new ImportStopped('Import annulé. La lecture précédente est conservée.');
    };
    const insert = this.db.prepare('INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const add = (raw: string, file: FileInfo, line: number, endLine: number) => {
      check();
      if (!raw.trim()) return;
      if (Buffer.byteLength(raw) > MAX_EVENT_BYTES)
        throw Error(
          'Un événement dépasse 256 Ko dans ' +
            path.basename(file.path) +
            ', ligne ' +
            line +
            '. Fichier ignoré.',
        );
      if (++count > MAX_EVENTS)
        throw new ImportStopped(
          'Limite d’un million d’événements par source. Sépare les périodes.',
        );
      const event = parseLogEvent(raw, {
        sourceId: id,
        file: file.path,
        line,
        endLine,
        server: file.server,
        mapping: command.mapping,
        levelRules,
        offsetMinutes: command.offsetMinutes,
      });
      for (const key of Object.keys(event.fields)) if (fieldNames.size < 100) fieldNames.add(key);
      if (event.timestamp === undefined) undated++;
      if (event.level === 'unknown') unknown++;
      try {
        insert.run(
          event.id,
          id,
          event.file,
          line,
          endLine,
          event.timestamp ?? null,
          event.originalTime ?? '',
          event.level,
          event.server,
          event.service,
          event.category,
          event.traceId,
          event.message,
          event.raw,
          JSON.stringify(event.fields),
          event.signature,
          event.raw.toLowerCase(),
        );
      } catch (error) {
        throw new ImportStopped((error as Error).message);
      }
    };
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (previousId) this.db.prepare('DELETE FROM events WHERE sourceId=?').run(id);
      for (const file of files) {
        check();
        const before = { count, undated, unknown, fields: new Set(fieldNames) };
        this.db.exec('SAVEPOINT log_file');
        try {
          await (async () => {
            // JSON arrays/pretty objects have a bounded dedicated reader; NDJSON streams at any supported size.
            let jsonDocument: unknown;
            if (/\.json$/i.test(file.path) && file.size <= 32 * 1024 * 1024) {
              const contents = new TextDecoder('utf-8', { fatal: true }).decode(
                await readFile(file.path),
              );
              if (contents.includes('\0'))
                throw Error('Fichier binaire ou UTF-16 détecté : convertis les logs en UTF-8.');
              try {
                jsonDocument = parseLogJson(contents.replace(/^\uFEFF/, ''));
              } catch {
                /* NDJSON or plain text. */
              }
              if (jsonDocument && typeof jsonDocument === 'object') {
                bytes += file.size;
                if (bytes > MAX_BYTES)
                  throw new ImportStopped(
                    'Limite de 512 Mo analysés par source. Sépare les périodes.',
                  );
                const values = Array.isArray(jsonDocument) ? jsonDocument : [jsonDocument];
                // JSON-array positions are identified as item numbers, never claimed to be physical line numbers.
                for (let index = 0; index < values.length; index++) {
                  if (
                    !values[index] ||
                    typeof values[index] !== 'object' ||
                    Array.isArray(values[index])
                  )
                    throw Error('Le document JSON doit contenir des objets de log.');
                  add(
                    JSON.stringify(values[index]),
                    file,
                    Array.isArray(jsonDocument) ? -(index + 1) : 1,
                    Array.isArray(jsonDocument) ? -(index + 1) : contents.split('\n').length,
                  );
                  if (index % 1000 === 0) {
                    progress({ events: count, bytes, file: file.path });
                    await yieldLoop();
                    check();
                  }
                }
                const after = await stat(file.path);
                if (after.size !== file.size || after.mtimeMs !== file.mtime)
                  throw Error(
                    'Un fichier a changé pendant sa lecture. Réessaie sur une copie stable.',
                  );
                return;
              }
            }
            const source = createReadStream(file.path, { highWaterMark: 65536 });
            const stream = /\.gz$/i.test(file.path) ? source.pipe(createGunzip()) : source;
            source.on('error', (error) => stream.destroy(error));
            const decoder = new TextDecoder('utf-8', { fatal: true });
            let buffer = '',
              pending = '',
              first = 1,
              line = 0;
            const consume = (value: string) => {
              line++;
              const clean = value.replace(/\r$/, '').replace(line === 1 ? /^\uFEFF/ : /$^/, '');
              if (clean.includes('\0'))
                throw Error('Fichier binaire ou UTF-16 détecté : convertis les logs en UTF-8.');
              if (!pending && /^\s*(?:\[\s*(?:$|\{)|\{\s*$)/.test(clean))
                throw Error(
                  'Document JSON multiligne non pris en charge en lecture continue. Utilise un fichier .json de 32 Mo maximum, ou convertis-le en NDJSON avant compression.',
                );
              if (pending && (!clean.trim() || isContinuation(clean))) {
                if (Buffer.byteLength(pending) + Buffer.byteLength(clean) + 1 > MAX_EVENT_BYTES)
                  throw Error('Une exception dépasse 256 Ko. Fichier ignoré.');
                pending += '\n' + clean;
              } else {
                if (pending) add(pending, file, first, line - 1);
                first = line;
                pending = clean;
              }
            };
            try {
              for await (const chunk of stream) {
                check();
                bytes += chunk.length;
                if (bytes > MAX_BYTES)
                  throw new ImportStopped(
                    'Limite de 512 Mo décompressés par source. Sépare les périodes.',
                  );
                buffer += decoder.decode(chunk, { stream: true });
                let newline: number;
                while ((newline = buffer.indexOf('\n')) >= 0) {
                  consume(buffer.slice(0, newline));
                  buffer = buffer.slice(newline + 1);
                }
                if (Buffer.byteLength(buffer) > MAX_EVENT_BYTES)
                  throw Error(
                    'Une ligne dépasse 256 Ko. Convertis un grand tableau JSON en NDJSON.',
                  );
                if (Date.now() - lastProgress > 150) {
                  progress({ events: count, bytes, file: file.path });
                  lastProgress = Date.now();
                }
                await yieldLoop();
              }
              buffer += decoder.decode();
              if (buffer) consume(buffer);
              if (pending) add(pending, file, first, line);
            } finally {
              stream.destroy();
              source.destroy();
            }
            const after = await stat(file.path);
            if (after.size !== file.size || after.mtimeMs !== file.mtime)
              throw Error('Un fichier a changé pendant sa lecture. Réessaie sur une copie stable.');
          })();
          this.db.exec('RELEASE log_file');
          filesRead++;
        } catch (error) {
          this.db.exec('ROLLBACK TO log_file; RELEASE log_file');
          if (error instanceof ImportStopped) throw error;
          ({ count, undated, unknown } = before);
          fieldNames.clear();
          for (const field of before.fields) fieldNames.add(field);
          warnings.push('Fichier ignoré : ' + file.path + ' : ' + (error as Error).message);
        }
      }
      check();
      if (!filesRead) throw Error('Aucun fichier exploitable. ' + warnings.join('\n'));

      if (undated)
        warnings.push(
          undated +
            ' événements sans date reconnue ; ils restent accessibles sans filtre de période.',
        );
      if (unknown)
        warnings.push(
          unknown +
            ' niveaux non reconnus ; utilise le filtre « Non reconnu » ou ouvre « Reconnaître les niveaux » dans Sources.',
        );
      const source: LogSource & { recursive: boolean } = {
        id,
        name: command.name,
        mode: command.mode,
        inputs: command.inputs,
        mapping: command.mapping,
        levelRules,
        offsetMinutes: command.offsetMinutes,
        recursive: command.recursive,
        indexedAt: new Date().toISOString(),
        count,
        bytes,
        files: filesRead,
        warnings,
        fingerprint,
        fieldNames: [...fieldNames].sort(),
      };
      this.db
        .prepare('INSERT OR REPLACE INTO sources VALUES (?,?)')
        .run(id, JSON.stringify(source));
      this.db.exec('DELETE FROM bookmarks WHERE id NOT IN (SELECT id FROM events); COMMIT');
      progress({ events: count, bytes, file: '' });
      return (
        count +
        ' événements indexés depuis ' +
        filesRead +
        ' fichiers.' +
        (warnings.length ? ' Consulte le bilan dans Sources.' : '')
      );
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  previewLevels(sourceId: string, rules: LogLevelRule[], sample: string) {
    const source = this.source(sourceId);
    return parseLogEvent(sample, {
      sourceId,
      file: '',
      line: 1,
      endLine: 1,
      mapping: source.mapping,
      offsetMinutes: source.offsetMinutes,
      levelRules: rules,
    }).level;
  }
  async levels(
    sourceId: string,
    rules: LogLevelRule[],
    progress: Progress,
    cancelled: () => boolean,
  ) {
    const source = this.source(sourceId);
    let count = 0,
      unknown = 0;
    const update = this.db.prepare('UPDATE events SET level=?, signature=? WHERE id=?');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of this.db
        .prepare('SELECT * FROM events WHERE sourceId=?')
        .iterate(sourceId)) {
        if (cancelled())
          throw Error('Modification annulée. Les niveaux précédents sont conservés.');
        const level = this.previewLevelsForSource(source, rules, String(row.raw));
        if (level === 'unknown') unknown++;
        update.run(
          level,
          incidentSignature(String(row.message), String(row.category), level),
          row.id,
        );
        if (++count % 1000 === 0) {
          progress({ events: count, bytes: 0, file: '' });
          await yieldLoop();
        }
      }
      if (cancelled()) throw Error('Modification annulée. Les niveaux précédents sont conservés.');
      source.levelRules = rules;
      source.warnings = source.warnings.filter((w) => !w.includes('niveaux non reconnus'));
      if (unknown)
        source.warnings.push(
          unknown + ' niveaux non reconnus ; ajuste la reconnaissance des niveaux.',
        );
      this.db
        .prepare('UPDATE sources SET value=? WHERE id=?')
        .run(JSON.stringify(source), sourceId);
      this.db.exec('COMMIT');
      return count + ' événements reclassés. Les originaux et favoris sont conservés.';
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  private previewLevelsForSource(source: LogSource, rules: LogLevelRule[], sample: string) {
    return parseLogEvent(sample, {
      sourceId: source.id,
      file: '',
      line: 1,
      endLine: 1,
      mapping: source.mapping,
      offsetMinutes: source.offsetMinutes,
      levelRules: rules,
    }).level;
  }
  async refresh(id: string, progress: Progress, cancelled: () => boolean) {
    const source = this.source(id) as LogSource & { recursive?: boolean };
    if (source.mode !== 'linked')
      throw Error('Une importation est figée. Ajoute une source liée pour l’actualiser.');
    return this.ingest(
      { ...source, action: 'import', recursive: source.recursive ?? false },
      progress,
      cancelled,
      id,
    );
  }
  remove(id: string) {
    this.source(id);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM events WHERE sourceId=?').run(id);
      this.db.prepare('DELETE FROM sources WHERE id=?').run(id);
      this.db.exec('DELETE FROM bookmarks WHERE id NOT IN (SELECT id FROM events); COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  private where(query: LogQuery) {
    const clauses: string[] = [],
      params: SQLInputValue[] = [];
    const add = (sql: string, ...values: SQLInputValue[]) => {
      clauses.push(sql);
      params.push(...values);
    };
    for (const [column, values] of [
      ['sourceId', query.sourceIds],
      ['level', query.levels],
      ['server', query.servers],
    ] as const)
      if (values.length)
        add('e.' + column + ' IN (' + values.map(() => '?').join(',') + ')', ...values);
    if (query.from !== undefined) add('e.timestamp>=?', query.from);
    if (query.to !== undefined) add('e.timestamp<=?', query.to);
    if (query.text)
      add(
        'instr(e.' + (query.caseSensitive ? 'raw' : 'search') + ',?)>0',
        query.caseSensitive ? query.text : query.text.toLowerCase(),
      );
    if (query.exclude)
      add(
        'instr(e.' + (query.caseSensitive ? 'raw' : 'search') + ',?)=0',
        query.caseSensitive ? query.exclude : query.exclude.toLowerCase(),
      );
    if (query.bookmarked) add('EXISTS (SELECT 1 FROM bookmarks b WHERE b.id=e.id)');
    if (query.signature) add('e.signature=?', query.signature);
    const columns = new Set([
      'message',
      'server',
      'service',
      'category',
      'traceId',
      'file',
      'level',
    ]);
    for (const filter of query.filters) {
      let column: string,
        prefix = '',
        suffix = '';
      if (columns.has(filter.field)) column = 'e.' + filter.field;
      else if (filter.field.startsWith('field.') && filter.field.length > 6) {
        prefix = 'EXISTS (SELECT 1 FROM json_each(e.fields) f WHERE f.key=? AND ';
        suffix = ')';
        column = "CASE f.type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE f.value END";
        params.push(filter.field.slice(6));
      } else throw Error('Champ de filtre inconnu : ' + filter.field);
      const value = query.caseSensitive ? filter.value : filter.value.toLowerCase();
      const expression = query.caseSensitive
        ? 'CAST(' + column + ' AS TEXT)'
        : 'fold(' + column + ')';
      let condition: string;
      switch (filter.operator) {
        case 'exists':
          condition = column + ' IS NOT NULL AND CAST(' + column + " AS TEXT)<>''";
          break;
        case 'contains':
          condition = 'instr(' + expression + ',?)>0';
          params.push(value);
          break;
        case 'notContains':
          condition = 'instr(' + expression + ',?)=0';
          params.push(value);
          break;
        case 'equals':
        case 'notEquals':
          condition = expression + (filter.operator === 'equals' ? '=?' : '<>?');
          params.push(value);
          break;
        case 'gt':
        case 'lt': {
          if (!filter.value.trim() || !Number.isFinite(Number(filter.value)))
            throw Error('La comparaison numérique attend un nombre.');
          // Invalid numeric strings must not silently become zero.
          condition =
            'typeof(' +
            column +
            ") IN ('integer','real') AND " +
            column +
            (filter.operator === 'gt' ? '>?' : '<?');
          params.push(Number(filter.value));
          break;
        }
      }
      clauses.push(prefix + '(' + condition + ')' + suffix);
    }
    return { sql: clauses.length ? ' WHERE ' + clauses.join(' AND ') : '', params };
  }
  private event(row: Record<string, unknown>, full = false): LogEvent {
    return {
      ...row,
      timestamp: row.timestamp == null ? undefined : Number(row.timestamp),
      fields: full ? JSON.parse(String(row.fields)) : {},
      bookmarked: Boolean(row.bookmarked),
    } as unknown as LogEvent;
  }
  query(query: LogQuery): LogSearch {
    const started = Date.now(),
      where = this.where(query);
    const get = (sql: string, ...extra: SQLInputValue[]) =>
      this.db.prepare(sql).all(...where.params, ...extra);
    const stats = get(
      "SELECT count(*) total, sum(timestamp IS NULL) undated, count(DISTINCT NULLIF(server,'')) serverCount, min(timestamp) first, max(timestamp) last FROM events e" +
        where.sql,
    )[0];
    const total = Number(stats.total),
      first = Number(stats.first),
      last = Number(stats.last);
    const events = get(
      'SELECT e.id,e.sourceId,e.file,e.line,e.endLine,e.timestamp,e.originalTime,e.level,e.server,e.service,e.category,e.traceId,substr(e.message,1,4000) message, e.signature, EXISTS(SELECT 1 FROM bookmarks b WHERE b.id=e.id) bookmarked FROM events e' +
        where.sql +
        ' ORDER BY e.timestamp IS NULL,e.timestamp ' +
        query.order +
        ',e.id ' +
        query.order +
        ' LIMIT ? OFFSET ?',
      query.limit,
      query.offset,
    ).map((row) => this.event({ ...row, raw: '' }));
    const levels = Object.fromEntries(
      get('SELECT level,count(*) n FROM events e' + where.sql + ' GROUP BY level').map((row) => [
        String(row.level),
        Number(row.n),
      ]),
    );
    const serverScope = this.where({ ...query, servers: [] });
    const servers = this.db
      .prepare(
        'SELECT server name,count(*) count FROM events e' +
          serverScope.sql +
          ' GROUP BY server ORDER BY count DESC,name LIMIT 100',
      )
      .all(...serverScope.params)
      .map((row) => ({ name: String(row.name), count: Number(row.count) }));
    const width = Math.max(1000, Math.ceil((last - first + 1) / 40));
    const buckets =
      stats.first == null
        ? []
        : get(
            'SELECT CAST((timestamp-' +
              first +
              ')/' +
              width +
              " AS INTEGER) bucket,count(*) count,sum(level IN ('error','critical')) errors FROM events e" +
              where.sql +
              (where.sql ? ' AND' : ' WHERE') +
              ' timestamp IS NOT NULL GROUP BY bucket ORDER BY bucket',
          );
    const histogram =
      stats.first == null
        ? []
        : Array.from({ length: Math.floor((last - first) / width) + 1 }, (_, index) => {
            const bucket = buckets.find((row) => Number(row.bucket) === index);
            return {
              from: first + index * width,
              to: first + (index + 1) * width - 1,
              count: Number(bucket?.count ?? 0),
              errors: Number(bucket?.errors ?? 0),
            };
          });
    const incidents = get(
      'SELECT signature,min(substr(message,1,500)) message,count(*) count,count(DISTINCT server) servers,min(timestamp) first,max(timestamp) last,min(id) eventId FROM events e' +
        where.sql +
        (where.sql ? ' AND' : ' WHERE') +
        " level IN ('error','critical') GROUP BY signature ORDER BY count DESC LIMIT 50",
    ).map((row) => ({
      ...row,
      first: row.first == null ? undefined : Number(row.first),
      last: row.last == null ? undefined : Number(row.last),
    })) as unknown as LogSearch['incidents'];
    const fields = [
      ...new Set(
        this.library()
          .sources.filter((s) => !query.sourceIds.length || query.sourceIds.includes(s.id))
          .flatMap((s) => s.fieldNames ?? []),
      ),
    ]
      .sort()
      .slice(0, 100);
    return {
      events,
      total,
      undated: Number(stats.undated || 0),
      serverCount: Number(stats.serverCount),
      durationMs: Date.now() - started,
      levels,
      servers,
      histogram,
      incidents,
      fields,
    };
  }
  detail(id: string) {
    const row = this.db
      .prepare(
        'SELECT e.*,EXISTS(SELECT 1 FROM bookmarks b WHERE b.id=e.id) bookmarked FROM events e WHERE e.id=?',
      )
      .get(id);
    if (!row) throw Error('Événement introuvable. La source a peut-être été actualisée.');
    const event = this.event(row, true);
    const position = Math.abs(event.line);
    const before = this.db
      .prepare(
        'SELECT e.* FROM events e WHERE sourceId=? AND file=? AND abs(line)<? ORDER BY abs(line) DESC LIMIT 10',
      )
      .all(event.sourceId, event.file, position);
    const after = this.db
      .prepare(
        'SELECT e.* FROM events e WHERE sourceId=? AND file=? AND abs(line)>=? ORDER BY abs(line) LIMIT 11',
      )
      .all(event.sourceId, event.file, position);
    const context = [...before.reverse(), ...after].map((row) => this.event(row, true));
    return { event, context };
  }
  bookmark(id: string, value: boolean) {
    this.detail(id);
    this.db
      .prepare(
        value ? 'INSERT OR IGNORE INTO bookmarks VALUES (?)' : 'DELETE FROM bookmarks WHERE id=?',
      )
      .run(id);
  }
  saveQuery(value: { id?: string; name: string; query: LogQuery }) {
    if (!value.id && this.library().queries.length >= 50)
      throw Error('Limite de 50 recherches enregistrées.');
    const id = value.id ?? randomUUID();
    this.db
      .prepare('INSERT OR REPLACE INTO queries VALUES (?,?)')
      .run(id, JSON.stringify({ ...value, id, query: { ...value.query, offset: 0 } }));
  }
  deleteQuery(id: string) {
    this.db.prepare('DELETE FROM queries WHERE id=?').run(id);
  }
  async export(
    query: LogQuery,
    file: string,
    format: 'jsonl' | 'csv',
    cancelled: () => boolean,
    original = false,
    eventIds?: string[],
  ) {
    const where = eventIds
      ? { sql: ' WHERE e.id IN (' + eventIds.map(() => '?').join(',') + ')', params: eventIds }
      : this.where(query);
    const handle = await open(file, 'wx', 0o600);
    let count = 0;
    const csv = (value: unknown) => {
      const s = String(value ?? '');
      return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
    };
    try {
      if (format === 'csv')
        await handle.write(
          'date,niveau,serveur,service,categorie,correlation,fichier,ligne,message\r\n',
        );
      for (const row of this.db
        .prepare(
          'SELECT e.* FROM events e' +
            where.sql +
            ' ORDER BY timestamp IS NULL,timestamp ' +
            query.order +
            ',id ' +
            query.order,
        )
        .iterate(...where.params)) {
        if (cancelled()) throw Error('Export annulé.');
        const full = this.event(row, true);
        const event = original ? full : maskedLogEvent(full);
        await handle.write(
          format === 'jsonl'
            ? JSON.stringify(event) + '\n'
            : [
                event.timestamp === undefined ? '' : new Date(event.timestamp).toISOString(),
                event.level,
                event.server,
                event.service,
                event.category,
                event.traceId,
                event.file,
                event.line,
                event.message,
              ]
                .map(csv)
                .join(',') + '\r\n',
        );
        if (++count % 1000 === 0) await yieldLoop();
      }
      return count;
    } finally {
      await handle.close();
    }
  }
}
