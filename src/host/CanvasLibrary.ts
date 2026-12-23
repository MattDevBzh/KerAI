import { z } from 'zod';
import { canvasContentSchema, canvasId, canvasTemplateSchema } from '../core/canvas';
import {
  bundledCanvasTemplates,
  CANVAS_LIMITS,
  type CanvasContent,
  type CanvasTemplate,
} from '../shared/canvas';
import { readPrivate, writePrivate } from './SessionFiles';

/** Application-owned, shared across projects. Session copies never reference mutable library data. */
export class CanvasLibrary {
  private writes = Promise.resolve();
  constructor(private readonly root: string) {}
  private async personal(): Promise<CanvasTemplate[]> {
    try {
      return z
        .array(canvasTemplateSchema)
        .max(CANVAS_LIMITS.templates)
        .parse(JSON.parse(await readPrivate(this.root, 'canvas-library.json', 100_000_000)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }
  async list() {
    await this.writes;
    return [...structuredClone(bundledCanvasTemplates), ...(await this.personal())];
  }
  async save(id: string, expectedRevision: number, value?: CanvasContent, description = '') {
    const work = this.writes.then(async () => {
      canvasId.parse(id);
      if (bundledCanvasTemplates.some((t) => t.id === id))
        throw new Error('Duplique ce modèle fourni pour le personnaliser.');
      const all = await this.personal();
      const old = all.find((t) => t.id === id);
      if ((old?.revision ?? 0) !== expectedRevision)
        throw new Error('Ce modèle a changé. Recharge la bibliothèque avant de réessayer.');
      if (!old && !value) throw new Error('Modèle introuvable.');
      const next = all.filter((t) => t.id !== id);
      if (value)
        next.push(
          canvasTemplateSchema.parse({
            ...canvasContentSchema.parse(value),
            id,
            description,
            revision: expectedRevision + 1,
            updatedAt: new Date().toISOString(),
          }),
        );
      if (next.length > CANVAS_LIMITS.templates)
        throw new Error('La bibliothèque contient déjà 100 modèles personnels.');
      await writePrivate(this.root, 'canvas-library.json', JSON.stringify(next));
      return [...structuredClone(bundledCanvasTemplates), ...next];
    });
    this.writes = work.then(
      () => {},
      () => {},
    );
    return work;
  }
}
