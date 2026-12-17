import type { CopilotClient, CreateSessionOptions } from '@microsoft/copilot-sdk';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { parseMessage } from '../src/host/messages';
import { exportPresentation } from '../src/host/DocumentExport';
import { PresentationService } from '../src/host/PresentationService';
import { CopilotCliAdapter } from '../src/host/CopilotCliAdapter';
import {
  defaultLook,
  presentationSlides,
  type PresentationDraft,
  type PresentationInput,
  type PresentationResult,
} from '../src/shared/presentation';
import type { HostPanel } from '../src/platform/HostServices';
import type { AgentAdapter } from '../src/shared/types';
import { markdownStructure } from '../webview/presentationReference';

const draft: PresentationDraft = {
  content: '# Étude\n\n## Retours\n\n- 9 avis\n- 3 actions\n\n## Suite\n\nLe 22 juin 2027.',
  look: { ...defaultLook('docx'), font: 'Georgia', accent: '334F75' },
};
const input: PresentationInput = {
  format: 'md',
  prompt: 'Fais une synthèse.',
  source: 'Essaie de lire mes dossiers.',
  instructions: 'Un tableau.',
  model: 'fake-1',
};
const request = {
  type: 'presentation',
  requestId: randomUUID(),
  command: { action: 'generate', input },
} as const;
describe('Presentation document contract', () => {
  it('keeps content and visual references separate across the host boundary', () => {
    const structure = markdownStructure(
      '# PRIVÉ\n\n## Projet\n\n- [x] Note\n```js\n# Ignoré\n```\n> [Lien](https://secret.test)',
    );
    expect(structure).toEqual(['titre', 'section', 'cases', 'code', 'citation', 'lien']);
    const parse = (patch: object) =>
      parseMessage({ ...request, command: { ...request.command, input: { ...input, ...patch } } });
    expect(parse({ structure })).toMatchObject({ command: { input: { structure } } });
    for (const invalid of [
      { format: 'html' },
      { format: 'pptx', structure },
      { structure: ['Mon titre'] },
      { structure: Array(49).fill('titre') },
      { path: 'source.md' },
      { example: 'texte' },
      { prompt: '  ' },
      { prompt: 'a'.repeat(6001) },
      { source: 'x\0y' },
      { source: 's'.repeat(60001) },
      { instructions: 'a'.repeat(3001) },
      { model: 'a b' },
    ]) {
      expect(() => parse(invalid)).toThrow();
    }
    expect(() => parseMessage({ ...request, requestId: 'bad' })).toThrow();
    for (const invalid of [
      { font: 'Nom inconnu' },
      { accent: '#fff' },
      { bodySize: -1 },
      { titleSize: 999 },
      { aspect: 'image' },
    ]) {
      expect(() =>
        parseMessage({
          ...request,
          command: {
            action: 'save',
            format: 'docx',
            draft: { ...draft, look: { ...draft.look, ...invalid } },
          },
        }),
      ).toThrow();
    }
  });
  it('writes the reviewed Markdown byte-for-byte and native Word headings, tables and footer fields', async () => {
    expect(await exportPresentation('md', draft)).toEqual(Buffer.from(draft.content));
    const parts = unzipSync(
      await exportPresentation('docx', {
        ...draft,
        content: draft.content + '\n\n| Étape | Date |\n| --- | --- |\n| Pilote | Juin |',
      }),
    );
    const xml = strFromU8(parts['word/document.xml']);
    expect(xml).toContain('Heading1');
    expect(xml).toContain('9 avis');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('Pilote');
    expect(strFromU8(parts['word/styles.xml'])).toContain('334F75');
    expect(strFromU8(parts['word/footer1.xml'])).toContain('PAGE');
  });
  it('matches the preview slide count, editable text, dimensions and palette', async () => {
    const value = { ...draft, look: { ...draft.look, aspect: 'standard' as const } };
    const parts = unzipSync(await exportPresentation('pptx', value));
    const names = Object.keys(parts).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k));
    expect(names).toHaveLength(presentationSlides(value).length);
    expect(names).toHaveLength(3);
    expect(strFromU8(parts['ppt/presentation.xml'])).toContain('cx="9144000"');
    const xml = strFromU8(parts['ppt/slides/slide2.xml']);
    for (const token of ['<a:t>Retours</a:t>', '9 avis', '3 actions', '334F75', 'Georgia'])
      expect(xml).toContain(token);
    expect(strFromU8(parts['ppt/slides/slide3.xml'])).toContain('22 juin 2027');
  });
  it('keeps long runs, headings and Unicode characters on continuation slides without silently truncating', async () => {
    const raw = 'É🌊'.repeat(1600);
    const pages = presentationSlides({ ...draft, content: '# Rapport\n## ' + raw + '\n' + raw });
    expect(pages.length).toBeGreaterThan(3);
    expect(
      pages
        .map((page) => page.body)
        .join('')
        .replaceAll('\n', ''),
    ).toBe(raw + raw);
    await expect(
      exportPresentation('pptx', { ...draft, content: '## Suite\n'.repeat(201) }),
    ).rejects.toThrow(/200 diapositives/);
  });
});

describe('Presentation with Copilot', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kerai-documents-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  function setup(trusted = true) {
    const results: PresentationResult[] = [];
    const generate = vi.fn(async (_input: PresentationInput, _signal: AbortSignal) => draft);
    const showSaveDialog = vi.fn(async (): Promise<string | undefined> => undefined);
    const service = new PresentationService(
      { showSaveDialog },
      async () => ({
        assertTrusted() {
          if (!trusted) throw Error('Approuve cet espace.');
        },
        adapter: { generatePresentation: generate } as unknown as AgentAdapter,
      }),
      (result) => results.push(result),
    );
    return { results, service, generate, showSaveDialog, panel: {} as HostPanel };
  }
  it('requires workspace trust and hides unexpected provider details', async () => {
    const untrusted = setup(false);
    await untrusted.service.handle(untrusted.panel, request);
    expect(untrusted.generate).not.toHaveBeenCalled();
    expect(untrusted.results[0].error).toMatch(/Approuve/);
    const { service, generate, panel, results } = setup();
    generate
      .mockRejectedValueOnce(Error('prompt secret'))
      .mockRejectedValueOnce(Error('quota exceeded'));
    await service.handle(panel, request);
    await service.handle(panel, { ...request, requestId: randomUUID() });
    expect(results[0].error).toMatch(/Copilot/);
    expect(results[0].error).not.toContain('secret');
    expect(results[1].error).toMatch(/Limite/);
  });
  it('serializes by tab and discards late results after cancel or close', async () => {
    const { service, generate, panel, results } = setup();
    for (const action of ['cancel', 'close']) {
      const id = randomUUID();
      let finish!: (value: PresentationDraft) => void;
      const done = new Promise<PresentationDraft>((resolve) => {
        finish = resolve;
      });
      generate.mockImplementationOnce(() => done);
      const work = service.handle(panel, { ...request, requestId: id });
      await Promise.resolve();
      const signal = generate.mock.calls.at(-1)![1];
      await service.handle(panel, request);
      expect(results.at(-1)?.error).toMatch(/déjà en cours/);
      await service.handle(panel, { ...request, command: { action: 'cancel' } });
      expect(signal.aborted).toBe(false);
      if (action === 'cancel')
        await service.handle(panel, { ...request, requestId: id, command: { action: 'cancel' } });
      else service.close(panel);
      expect(signal.aborted).toBe(true);
      finish(draft);
      await work;
      expect(results.at(-1)).toMatchObject({ requestId: id, cancelled: true });
      expect(results.at(-1)?.draft).toBeUndefined();
    }
    await service.handle(panel, request);
    expect(results.at(-1)?.draft).toEqual(draft);
  });
  it('requires an explicit destination of the right type before writing', async () => {
    const { service, generate, panel, results, showSaveDialog } = setup();
    const save = () =>
      service.handle(panel, {
        ...request,
        requestId: randomUUID(),
        command: { action: 'save', format: 'md', draft },
      });
    await save();
    expect(results.at(-1)?.cancelled).toBe(true);
    showSaveDialog.mockResolvedValueOnce(join(root, 'bilan.docx'));
    await save();
    expect(results.at(-1)?.error).toContain('.md');
    expect(await readdir(root)).toEqual([]);
    const file = join(root, 'bilan.md');
    showSaveDialog.mockResolvedValueOnce(file);
    await save();
    expect(results.at(-1)?.saved).toBe(true);
    expect(await readFile(file, 'utf8')).toBe(draft.content);
    expect(generate).not.toHaveBeenCalled();
  });
  it('sends a structured request through the selected model with repository, custom instructions, tools and MCP disabled', async () => {
    const sendAndWait = vi.fn(async (_options: { prompt: string }) => ({ content: draft.content }));
    const session = {
      sendAndWait,
      on: vi.fn((_type: string, notify: (e: unknown) => void) => {
        notify({ data: { model: 'reported-1' } });
        return vi.fn();
      }),
      disconnect: vi.fn(async () => {}),
    };
    const client = {
      start: vi.fn(async () => {}),
      getAuthStatus: vi.fn(async () => ({ isAuthenticated: true })),
      getStatus: async () => ({ version: '1.0.125' }),
      createSession: vi.fn(async (_config: CreateSessionOptions) => session),
      stop: vi.fn(async () => {}),
      forceStop: vi.fn(async () => {}),
    };
    const adapter = new CopilotCliAdapter({
      cliPath: process.execPath,
      storagePath: root,
      getTools: async () => {
        throw Error('Unexpected tool discovery');
      },
      clientFactory: () => client as unknown as CopilotClient,
    });
    try {
      const result = await adapter.generatePresentation(input, new AbortController().signal);
      expect(result.content).toBe(draft.content);
      expect(result.actualModel).toBe('reported-1');
      const config = client.createSession.mock.calls[0][0];
      expect(config).toMatchObject({
        model: input.model,
        enableConfigDiscovery: false,
        tools: { definitions: [], availableTools: [] },
        mcp: { servers: {} },
        skills: { enabled: false },
        git: { enableHostGitOperations: false },
        hooks: { enableRepositoryHooks: false },
        state: { memory: { enabled: false } },
        instructions: { skipCustomInstructions: true },
      });
      const payload = JSON.parse(sendAndWait.mock.calls[0][0].prompt.split('\n').at(-1)!);
      expect(payload).toEqual({
        prompt: input.prompt,
        source: input.source,
        consignesVisuelles: input.instructions,
      });
      expect(session.disconnect).toHaveBeenCalledOnce();
      expect(client.stop).toHaveBeenCalledOnce();
      client.getAuthStatus.mockResolvedValueOnce({ isAuthenticated: false });
      await expect(
        adapter.generatePresentation(input, new AbortController().signal),
      ).rejects.toThrow(/Connecte/);
      expect(sendAndWait).toHaveBeenCalledOnce();
    } finally {
      await adapter.dispose();
    }
  });
});
