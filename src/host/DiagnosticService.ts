import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { HostServices } from '../platform/HostServices';
import type { DiagnosticCommand, DiagnosticMessage, DiagnosticResult } from '../shared/diagnostic';

export class DiagnosticService {
  private worker?: Worker;
  private closed = false;
  private pending = new Map<
    string,
    {
      resolve: (result: DiagnosticResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  constructor(
    private host: Pick<
      HostServices,
      'appPath' | 'storagePath' | 'showOpenDialog' | 'showSaveDialog'
    >,
    private send: (result: DiagnosticResult) => void,
  ) {}
  private start() {
    if (this.closed) throw Error('Le diagnostic est fermé.');
    if (this.worker) return this.worker;
    const worker = new Worker(path.join(this.host.appPath, 'dist', 'diagnostic-worker.cjs'), {
      workerData: { directory: path.join(this.host.storagePath, 'diagnostic') },
    });
    this.worker = worker;
    worker.on('message', (result: DiagnosticResult) => {
      const request = this.pending.get(result.requestId);
      if (!request) return;
      if (result.progress) {
        this.send({ ...result, type: 'diagnosticResult' });
        return;
      }
      clearTimeout(request.timer);
      this.pending.delete(result.requestId);
      result.error
        ? request.reject(Error(result.error))
        : request.resolve({ ...result, type: 'diagnosticResult' });
    });
    const failed = (message: string) => {
      if (this.worker !== worker) return;
      this.worker = undefined;
      for (const request of this.pending.values()) {
        clearTimeout(request.timer);
        request.reject(Error(message));
      }
      this.pending.clear();
    };
    worker.on('error', (error) => failed(error.message));
    worker.on('exit', (code) =>
      failed('Le moteur de diagnostic a été arrêté (' + code + '). Relance la recherche.'),
    );
    return worker;
  }
  private request(
    requestId: string,
    command: DiagnosticCommand,
    exportPath?: string,
  ): Promise<DiagnosticResult> {
    if (this.pending.has(requestId))
      return Promise.reject(Error('Cette opération est déjà en cours.'));
    const worker = this.start();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        void worker.terminate();
      }, 5 * 60_000);
      this.pending.set(requestId, { resolve, reject, timer });
      worker.postMessage({ requestId, command, exportPath });
    });
  }
  async handle(message: DiagnosticMessage) {
    const { requestId, command } = message;
    let temporary: string | undefined;
    try {
      if (command.action === 'pick') {
        const paths = await this.host.showOpenDialog({
          title: command.directory
            ? 'Choisir les dossiers de logs'
            : 'Importer plusieurs fichiers de logs',
          canSelectFiles: !command.directory,
          canSelectFolders: Boolean(command.directory),
          canSelectMany: true,
        });
        this.send({ type: 'diagnosticResult', requestId, paths: paths ?? [] });
        return;
      }
      let destination: string | undefined;
      if (command.action === 'export') {
        destination = await this.host.showSaveDialog({
          title: command.original
            ? 'Exporter les résultats originaux sans masquage'
            : 'Exporter les résultats avec masquage',
          defaultPath: 'diagnostic.' + command.format,
          filters: { Journaux: [command.format] },
        });
        if (!destination) {
          this.send({ type: 'diagnosticResult', requestId, notice: 'Export annulé.' });
          return;
        }
        temporary = path.join(
          path.dirname(destination),
          '.' + path.basename(destination) + '.' + randomUUID() + '.tmp',
        );
      }
      const result = await this.request(requestId, command, temporary);
      if (temporary && destination) {
        await rename(temporary, destination);
        temporary = undefined;
      }
      this.send(result);
    } catch (error) {
      this.send({
        type: 'diagnosticResult',
        requestId,
        error: error instanceof Error ? error.message : 'Le diagnostic a échoué.',
      });
    } finally {
      if (temporary) await rm(temporary, { force: true }).catch(() => undefined);
    }
  }
  async dispose() {
    this.closed = true;
    const worker = this.worker;
    if (worker) await worker.terminate();
  }
}
