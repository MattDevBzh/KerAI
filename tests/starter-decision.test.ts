import { describe, expect, it, vi } from 'vitest';
import type { CopilotClient } from '@microsoft/copilot-sdk';
import { askStarter } from '../src/host/StarterDecision';
import { localStarter } from '../src/shared/sessionStarters';
import { parseMessage } from '../src/host/messages';

describe('optional starter suggestions', () => {
  it('abstains when ambiguous, keeps the request small and rejects custom prompt fields', () => {
    expect(localStarter('Corriger le libellé')).toBe('single');
    expect(localStarter('Audit et documentation')).toBeUndefined();
    expect(localStarter('Modifier le pipeline CI/CD')).toBe('devops');
    expect(localStarter('Documenter un pipeline')).toBeUndefined();
    expect(localStarter('Petite modification relue')).toBe('quick-change');
    expect(localStarter('Recette renforcée du panier')).toBe('quality-feature');
    expect(() =>
      parseMessage({
        type: 'suggestStarter',
        title: 'titre',
        requestId: '1',
        description: 'ne pas envoyer',
      }),
    ).toThrow();
    expect(() =>
      parseMessage({ type: 'suggestStarter', title: 'a'.repeat(201), requestId: '1' }),
    ).toThrow();
  });
  it.each([
    ['bugfix', 0.8, false, 'bugfix'],
    ['feature', 0.95, false, undefined],
    ['unknown', 1, false, undefined],
    ['bugfix', 0.4, false, undefined],
    ['single', 1, true, undefined],
  ] as const)(
    'gates the suggestion %s at %s, tie %s',
    async (value, confidence, tied, expected) => {
      const ask = vi.fn(async () => ({
        answers: [{ name: 'starter', kind: 'choice', value, confidence, tied }],
        model: 'm',
        usage: { inputTokens: 9, outputTokens: 3 },
      }));
      const list = vi.fn(async () => ({
        decisionModels: [{ id: 'm', limits: { maxQuestions: 1, minOptions: 2, maxOptions: 4 } }],
      }));
      const client = { rpc: { models: { list }, decisions: { ask } } } as unknown as CopilotClient;
      const result = await askStarter(
        client,
        'Incident',
        ['single', 'bugfix'],
        new AbortController().signal,
      );
      expect(result).toEqual({ starter: expected, model: 'm', inputTokens: 9, outputTokens: 3 });
      expect(ask).toHaveBeenCalledOnce();
      expect(ask).toHaveBeenCalledWith(
        expect.objectContaining({ context: { kind: 'text', text: 'Incident' }, model: 'm' }),
      );
    },
  );
  it('never sends the title to a substitute model when the capability is absent', async () => {
    const ask = vi.fn();
    const client = {
      rpc: { models: { list: async () => ({}) }, decisions: { ask } },
    } as unknown as CopilotClient;
    await expect(
      askStarter(client, 'Incident', ['single', 'bugfix'], new AbortController().signal),
    ).rejects.toThrow('indisponible');
    expect(ask).not.toHaveBeenCalled();
  });
});
