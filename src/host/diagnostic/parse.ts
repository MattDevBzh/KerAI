import { createHash } from 'node:crypto';
import type { LogEvent, LogLevel, LogMapping, LogLevelRule } from '../../shared/diagnostic';

const aliases = {
  timestamp: ['@t', 'timestamp', '@timestamp', 'Timestamp', 'time', 'Time', 'datetime', 'ts'],
  level: ['@l', 'level', 'Level', 'severity', 'Severity', 'severityText', 'log.level', 'LogLevel'],
  message: [
    '@m',
    'message',
    'Message',
    'RenderedMessage',
    'msg',
    '@mt',
    'MessageTemplate',
    'body',
    'log',
  ],
  server: [
    'server',
    'Server',
    'MachineName',
    'machineName',
    'hostname',
    'host.name',
    'host',
    'Computer',
    'resource.attributes.host.name',
    'Properties.MachineName',
  ],
  service: [
    'service.name',
    'service',
    'ServiceName',
    'Application',
    'application',
    'app',
    'resource.attributes.service.name',
    'Properties.Application',
  ],
  category: [
    'SourceContext',
    'logger',
    'Logger',
    'category',
    'Category',
    'type',
    'event.dataset',
    'Properties.SourceContext',
  ],
  traceId: [
    'TraceId',
    'traceId',
    'trace_id',
    'trace.id',
    'CorrelationId',
    'correlationId',
    'RequestId',
    'Properties.TraceId',
    'Properties.CorrelationId',
  ],
};
function pick(value: Record<string, unknown>, key: string): unknown {
  if (Object.hasOwn(value, key)) return value[key];
  let current: unknown = value;
  for (const part of key.split('.')) {
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, part)) return;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}
const text = (value: unknown) =>
  value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
const levelToken = (value: unknown) =>
  text(value)
    .trim()
    .replace(/^[\[({](.*)[\])}]$/, '$1')
    .trim()
    .toLowerCase();
export function normalizeLogLevel(value: unknown, rules: LogLevelRule[] = []): LogLevel {
  const level = levelToken(value);
  const custom = rules.find((r) => levelToken(r.token) === level);
  if (custom) return custom.level;
  if (/^(trace|trc|trce|verbose|vrb)$/.test(level)) return 'trace';
  if (/^(debug|dbg|dbug)$/.test(level)) return 'debug';
  if (/^(info|information|informational|inf)$/.test(level)) return 'info';
  if (/^(warn|warning|wrn)$/.test(level)) return 'warning';
  if (/^(error|err|fail|failure)$/.test(level)) return 'error';
  if (/^(critical|crit|fatal|ftl|panic|emergency|alert)$/.test(level)) return 'critical';
  // Numeric severities differ between libraries; keep them unknown instead of guessing.
  return 'unknown';
}
export function logTimestamp(value: unknown, offsetMinutes: number): number | undefined {
  if (typeof value === 'string' && /^-?\d{10,19}(?:\.\d+)?$/.test(value.trim()))
    value = Number(value);
  if (typeof value === 'number' && Number.isFinite(value)) {
    const n =
      Math.abs(value) >= 1e17
        ? value / 1e6
        : Math.abs(value) >= 1e14
          ? value / 1000
          : Math.abs(value) < 1e11
            ? value * 1000
            : value;
    return Math.abs(n) <= 8640000000000000 ? Math.floor(n) : undefined;
  }
  if (typeof value !== 'string') return;
  const iso = value
    .trim()
    .replace(/^(\d{4}-\d\d-\d\d) /, '$1T')
    .replace(/,(\d{3,})/, '.$1');
  const parts = iso.match(
    /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?$/i,
  );
  if (!parts) return;
  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return;
  const explicit = /(?:Z|[+-]\d\d:?\d\d)$/i.test(iso);
  const parsed = Date.parse(explicit ? iso : iso + 'Z');
  return Number.isFinite(parsed) ? parsed - (explicit ? 0 : offsetMinutes * 60000) : undefined;
}
// V8 exposes the original number token. Keep long identifiers exact instead of rounding them.
export function parseLogJson(raw: string): unknown {
  return JSON.parse(raw, (_key: string, value: unknown, context?: { source?: string }) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    !Number.isSafeInteger(value) &&
    context?.source
      ? context.source
      : value,
  );
}
function flatten(value: unknown, prefix: string, out: LogEvent['fields'], depth = 0) {
  if (Object.keys(out).length >= 100 || depth > 6) return;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, nested] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      flatten(nested, prefix ? prefix + '.' + key : key, out, depth + 1);
    }
  } else if (prefix) {
    out[prefix.slice(0, 200)] =
      typeof value === 'number' || typeof value === 'boolean' || value === null
        ? value
        : text(value).slice(0, 2000);
  }
}
export function incidentSignature(message: string, category: string, level: LogLevel) {
  const pattern = message
    .split('\n')[0]
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, '<id>')
    .replace(/\b[0-9a-f]{16,}\b/gi, '<id>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim();
  return createHash('sha256')
    .update(level + '\n' + category + '\n' + pattern)
    .digest('hex')
    .slice(0, 32);
}
export function parseLogEvent(
  raw: string,
  options: {
    sourceId: string;
    file: string;
    line: number;
    endLine: number;
    server?: string;
    mapping: LogMapping;
    levelRules?: LogLevelRule[];
    offsetMinutes: number;
  },
): LogEvent {
  let object: Record<string, unknown> | undefined;
  try {
    const value = parseLogJson(raw);
    if (value && typeof value === 'object' && !Array.isArray(value))
      object = value as Record<string, unknown>;
  } catch {
    /* Plain logs and exception continuations remain readable. */
  }
  const structured = Boolean(object);
  const fields: LogEvent['fields'] = {};
  if (object) flatten(object, '', fields);
  else {
    for (const match of raw.matchAll(/(?:^|\s)([A-Za-z_][\w.-]*)=("(?:\\.|[^"\\])*"|[^\s]+)/g)) {
      let value = match[2];
      if (value.startsWith('"')) {
        try {
          value = JSON.parse(value);
        } catch {
          /* Keep original. */
        }
      }
      if (!['__proto__', 'constructor', 'prototype'].includes(match[1]))
        fields[match[1]] = value.slice(0, 2000);
      if (Object.keys(fields).length >= 100) break;
    }
    if (Object.keys(fields).length) object = fields;
  }
  const read = (key: keyof LogMapping) => {
    if (!object) return '';
    const mapping = options.mapping[key];
    if (mapping) return pick(object, mapping);
    for (const alias of aliases[key]) {
      const value = pick(object, alias);
      if (value != null) return value;
    }
    return '';
  };
  const mappedTime = read('timestamp');
  const originalTime =
    mappedTime !== '' && mappedTime != null
      ? mappedTime
      : raw.match(
          /^\s*\[?(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?)/,
        )?.[1];
  const firstLine = raw
    .split('\n')[0]
    .replace(/^\s*\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?\s*/, '');
  const rules = options.levelRules ?? [];
  // Logfmt fields do not suppress a text header; structured severity stays authoritative.
  const candidates = structured
    ? []
    : [
        firstLine.match(/^\s*[({]?([^\s[\]():{}]+)(?=$|[\s:)}])/i)?.[1] ?? '',
        ...Array.from(firstLine.matchAll(/\[([^\]\r\n]{1,64})\]/g), (m) => m[1]),
      ];
  const mappedLevel = read('level');
  const recognized = candidates.find(
    (value) =>
      rules.some((r) => levelToken(r.token) === levelToken(value)) ||
      normalizeLogLevel(value) !== 'unknown',
  );
  const level =
    mappedLevel !== '' && mappedLevel != null
      ? normalizeLogLevel(mappedLevel, rules)
      : recognized !== undefined
        ? normalizeLogLevel(recognized, rules)
        : object && Object.hasOwn(object, '@t') && Object.hasOwn(object, '@mt')
          ? 'info'
          : 'unknown';
  const exception = object ? text(object['@x'] ?? object.Exception ?? object.exception) : '';
  const message =
    (text(read('message')) || raw).slice(0, 262144) +
    (exception ? '\n' + exception.slice(0, 65536) : '');
  const category =
    text(read('category')).slice(0, 500) ||
    raw.match(/^(?:trce|dbug|info|warn|fail|crit):\s+([^\n[]+)/i)?.[1]?.trim() ||
    '';
  return {
    id: createHash('sha256')
      .update(options.sourceId + '\0' + options.file + '\0' + options.line + '\0' + raw)
      .digest('hex'),
    sourceId: options.sourceId,
    file: options.file,
    line: options.line,
    endLine: options.endLine,
    timestamp: logTimestamp(originalTime, options.offsetMinutes),
    originalTime: text(originalTime),
    level,
    server: (options.server || text(read('server'))).slice(0, 500),
    service: text(read('service')).slice(0, 500),
    category,
    traceId: text(read('traceId')).slice(0, 500),
    message,
    raw,
    fields,
    signature: incidentSignature(message, category, level),
  };
}
export function isContinuation(line: string) {
  return (
    /^\s+\S|^(?:at |Caused by:|--->|--- End of|Traceback |File ")/.test(line) &&
    !/^\s*[{[]|^\s*\d{4}-\d\d-\d\d[T ]/.test(line)
  );
}
