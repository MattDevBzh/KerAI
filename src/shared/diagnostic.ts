export const LOG_LEVELS = [
  'trace',
  'debug',
  'info',
  'warning',
  'error',
  'critical',
  'unknown',
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export const LOG_LEVEL_LABELS: Record<LogLevel, string> = {
  trace: 'Trace',
  debug: 'Debug',
  info: 'Information',
  warning: 'Avertissement',
  error: 'Erreur',
  critical: 'Critique',
  unknown: 'Non reconnu',
};
export interface LogLevelRule {
  token: string;
  level: LogLevel;
}
export interface LogMapping {
  timestamp?: string;
  level?: string;
  message?: string;
  server?: string;
  service?: string;
  category?: string;
  traceId?: string;
}
export interface LogInput {
  path: string;
  server?: string;
}
export interface LogSource {
  id: string;
  name: string;
  mode: 'import' | 'linked';
  inputs: LogInput[];
  mapping: LogMapping;
  levelRules?: LogLevelRule[];
  offsetMinutes: number;
  indexedAt: string;
  count: number;
  bytes: number;
  files: number;
  warnings: string[];
  fingerprint: string;
  fieldNames: string[];
}
export interface LogEvent {
  id: string;
  sourceId: string;
  file: string;
  line: number;
  endLine: number;
  timestamp?: number;
  originalTime?: string;
  level: LogLevel;
  server: string;
  service: string;
  category: string;
  traceId: string;
  message: string;
  raw: string;
  fields: Record<string, string | number | boolean | null>;
  signature: string;
  bookmarked?: boolean;
}
export interface LogFilter {
  field: string;
  operator: 'contains' | 'notContains' | 'equals' | 'notEquals' | 'exists' | 'gt' | 'lt';
  value: string;
}
export interface LogQuery {
  sourceIds: string[];
  text: string;
  exclude: string;
  caseSensitive: boolean;
  levels: LogLevel[];
  servers: string[];
  from?: number;
  to?: number;
  filters: LogFilter[];
  bookmarked: boolean;
  signature?: string;
  offset: number;
  limit: number;
  order: 'asc' | 'desc';
}
export const emptyLogQuery: LogQuery = {
  sourceIds: [],
  text: '',
  exclude: '',
  caseSensitive: false,
  levels: [],
  servers: [],
  filters: [],
  bookmarked: false,
  offset: 0,
  limit: 100,
  order: 'desc',
};
export interface LogSearch {
  events: LogEvent[];
  total: number;
  undated: number;
  serverCount: number;
  durationMs: number;
  levels: Record<string, number>;
  servers: { name: string; count: number }[];
  fields: string[];
  histogram: { from: number; to: number; count: number; errors: number }[];
  incidents: {
    signature: string;
    message: string;
    count: number;
    servers: number;
    first?: number;
    last?: number;
    eventId: string;
  }[];
}
export interface SavedLogQuery {
  id: string;
  name: string;
  query: LogQuery;
}
export interface LogLibrary {
  sources: LogSource[];
  queries: SavedLogQuery[];
}
export type DiagnosticCommand =
  | { action: 'library' }
  | { action: 'pick'; directory?: boolean }
  | {
      action: 'import';
      name: string;
      mode: 'import' | 'linked';
      inputs: LogInput[];
      mapping: LogMapping;
      offsetMinutes: number;
      recursive: boolean;
    }
  | { action: 'levels'; sourceId: string; rules: LogLevelRule[] }
  | { action: 'previewLevels'; sourceId: string; rules: LogLevelRule[]; sample: string }
  | { action: 'refresh'; sourceId: string }
  | { action: 'remove'; sourceId: string }
  | { action: 'query'; query: LogQuery }
  | { action: 'detail'; eventId: string }
  | { action: 'bookmark'; eventId: string; value: boolean }
  | { action: 'saveQuery'; id?: string; name: string; query: LogQuery }
  | { action: 'deleteQuery'; id: string }
  | {
      action: 'export';
      query: LogQuery;
      format: 'jsonl' | 'csv';
      original?: boolean;
      expectedTotal?: number;
      /** Exact selection, including events outside the current filter. */
      eventIds?: string[];
    }
  | { action: 'cancel'; targetId: string };
export interface DiagnosticMessage {
  type: 'diagnostic';
  requestId: string;
  command: DiagnosticCommand;
}
export interface DiagnosticResult {
  type: 'diagnosticResult';
  requestId: string;
  library?: LogLibrary;
  search?: LogSearch;
  detail?: { event: LogEvent; context: LogEvent[] };
  paths?: string[];
  notice?: string;
  levelPreview?: LogLevel;
  error?: string;
  progress?: { events: number; bytes: number; file: string };
}
