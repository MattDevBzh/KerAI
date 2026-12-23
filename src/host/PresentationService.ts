import { TemplateError } from '../shared/officeArchive';
import { homedir } from 'node:os';
import { writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { HostPanel, HostServices } from '../platform/HostServices';
import { documentFormatLabels } from '../shared/documentation';
import {
  presentationTitle,
  type PresentationRequest,
  type PresentationResult,
} from '../shared/presentation';
import type { StudioService } from './StudioService';
import { exportPresentation } from './DocumentExport';
import { redact } from './process';

export class PresentationService {
  private readonly pending = new Map<
    HostPanel,
    { requestId: string; controller: AbortController }
  >();
  constructor(
    private readonly host: Pick<HostServices, 'showSaveDialog'>,
    private readonly ensure: () => Promise<Pick<StudioService, 'adapter' | 'assertTrusted'>>,
    private readonly send: (message: PresentationResult) => void,
  ) {}
  close(panel: HostPanel) {
    this.pending.get(panel)?.controller.abort();
    this.pending.delete(panel);
  }
  async handle(panel: HostPanel, { requestId, command }: PresentationRequest) {
    const respond = (result: Omit<PresentationResult, 'type' | 'requestId'>) =>
      this.send({ type: 'presentationResult', requestId, ...result });
    const current = this.pending.get(panel);
    if (command.action === 'cancel') {
      if (current?.requestId === requestId) current.controller.abort();
      return;
    }
    if (current) {
      if (current.requestId !== requestId)
        respond({ error: 'Une opération est déjà en cours dans cet onglet.' });
      return;
    }
    const controller = new AbortController();
    this.pending.set(panel, { requestId, controller });
    try {
      if (command.action === 'save') {
        const { draft, format } = command;
        const name = presentationTitle(draft.content)
          .replace(/[<>:"/\\|?*]/g, '-')
          .replace(/[. ]+$/g, '')
          .trim();
        const destination = await this.host.showSaveDialog({
          title: 'Enregistrer la présentation',
          saveLabel: 'Enregistrer',
          defaultPath: join(homedir(), `KerAI - ${name || 'Présentation'}.${format}`),
          filters: { [documentFormatLabels[format]]: [format] },
        });
        if (!destination) return respond({ cancelled: true });
        controller.signal.throwIfAborted();
        if (extname(destination).toLowerCase() !== '.' + format)
          throw Error('Choisis un fichier avec l’extension .' + format + '.');
        const bytes = await exportPresentation(format, draft, command.office);
        controller.signal.throwIfAborted();
        await writeFile(destination, bytes, { mode: 0o600 });
        respond({ saved: true });
        return;
      }
      const owner = await this.ensure();
      controller.signal.throwIfAborted();
      owner.assertTrusted();
      if (!owner.adapter.generatePresentation)
        throw Error('La rédaction avec GitHub Copilot est indisponible.');
      const draft = await owner.adapter.generatePresentation(command.input, controller.signal);
      controller.signal.throwIfAborted();
      respond({ draft });
    } catch (error) {
      if (controller.signal.aborted) respond({ cancelled: true });
      else {
        const reason = error instanceof Error ? error.message : '';
        if (command.action === 'save') {
          respond({
            error:
              error instanceof TemplateError ||
              /^(Choisis un fichier|Plus de 200 diapositives)/.test(reason)
                ? reason
                : 'Enregistrement impossible. Vérifie le dossier et ferme le fichier s’il est ouvert. Ton brouillon est conservé.',
          });
          return;
        }
        const message =
          /^(Connecte |Approuve |La rédaction |Copilot a renvoyé |Le délai |Copilot CLI introuvable)/.test(
            reason,
          )
            ? redact(reason).slice(0, 350)
            : /model .{1,160}(?:is not available|not found|unsupported)/i.test(reason)
              ? 'Ce modèle est indisponible dans Copilot. Vérifie son identifiant ou choisis le modèle par défaut.'
              : /quota|rate limit|insufficient credits|429/i.test(reason)
                ? 'Limite Copilot atteinte. Vérifie ton solde et le modèle choisi.'
                : 'Copilot n’a pas pu générer le document. Vérifie la connexion et le modèle dans les réglages. Ton contenu est conservé.';
        respond({ error: message });
      }
    } finally {
      if (this.pending.get(panel)?.controller === controller) this.pending.delete(panel);
    }
  }
}
