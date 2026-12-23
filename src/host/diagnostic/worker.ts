import { parentPort, workerData } from 'node:worker_threads';
import { DiagnosticEngine } from './engine';
import type { DiagnosticCommand, DiagnosticResult } from '../../shared/diagnostic';

const engine = new DiagnosticEngine(workerData.directory);
let initializationError: unknown;
const ready = engine.initialize().catch((error) => {
  initializationError = error;
});
let queue = Promise.resolve();
let active: string | undefined;
const cancelled = new Set<string>();
const queued = new Set<string>();
parentPort!.on(
  'message',
  (message: { requestId: string; command: DiagnosticCommand; exportPath?: string }) => {
    const { requestId, command } = message;
    if (command.action === 'cancel') {
      if (active === command.targetId || queued.has(command.targetId))
        cancelled.add(command.targetId);
      parentPort!.postMessage({ requestId, notice: 'Annulation demandée.' });
      return;
    }
    queued.add(requestId);
    const perform = async () => {
      active = requestId;
      queued.delete(requestId);
      const progress = (value: DiagnosticResult['progress']) =>
        parentPort!.postMessage({ requestId, progress: value });
      const isCancelled = () => cancelled.has(requestId);
      try {
        await ready;
        if (initializationError)
          throw Error('Impossible d’ouvrir l’index : ' + String(initializationError));
        if (isCancelled()) throw Error('Opération annulée.');
        let result: Partial<DiagnosticResult> = {};
        switch (command.action) {
          case 'library':
            result.library = engine.library();
            break;
          case 'import':
            result.notice = await engine.ingest(command, progress, isCancelled);
            result.library = engine.library();
            break;
          case 'previewLevels':
            result.levelPreview = engine.previewLevels(
              command.sourceId,
              command.rules,
              command.sample,
            );
            break;
          case 'levels':
            result.notice = await engine.levels(
              command.sourceId,
              command.rules,
              progress,
              isCancelled,
            );
            result.library = engine.library();
            break;
          case 'refresh':
            result.notice = await engine.refresh(command.sourceId, progress, isCancelled);
            result.library = engine.library();
            break;
          case 'remove':
            engine.remove(command.sourceId);
            result.library = engine.library();
            result.notice = 'Index retiré. Les fichiers d’origine sont conservés.';
            break;
          case 'query':
            result.search = engine.query(command.query);
            break;
          case 'detail':
            result.detail = engine.detail(command.eventId);
            break;
          case 'bookmark':
            engine.bookmark(command.eventId, command.value);
            break;
          case 'saveQuery':
            engine.saveQuery(command);
            result.library = engine.library();
            break;
          case 'deleteQuery':
            engine.deleteQuery(command.id);
            result.library = engine.library();
            break;
          case 'export': {
            if (!message.exportPath) throw Error('Destination d’export manquante.');
            const count = await engine.export(
              command.query,
              message.exportPath,
              command.format,
              isCancelled,
              command.original === true,
              command.eventIds,
            );
            const expected = command.eventIds?.length ?? command.expectedTotal;
            if (expected !== undefined && count !== expected)
              throw Error(
                'Le nombre de résultats a changé. Actualisez la recherche avant de relancer l’export.',
              );
            result.notice =
              count +
              ' événements exportés. ' +
              (command.original
                ? 'Données originales.'
                : 'Masquage appliqué. Relisez le fichier avant partage.');
            break;
          }
          default:
            throw Error('Commande de diagnostic indisponible.');
        }
        parentPort!.postMessage({ requestId, ...result });
      } catch (error) {
        parentPort!.postMessage({
          requestId,
          error: error instanceof Error ? error.message : 'Le diagnostic a échoué.',
        });
      } finally {
        cancelled.delete(requestId);
        active = undefined;
      }
    };
    queue = queue.then(perform, (error) => {
      parentPort!.postMessage({
        requestId,
        error: 'Impossible d’ouvrir l’index : ' + String(error),
      });
    });
  },
);
