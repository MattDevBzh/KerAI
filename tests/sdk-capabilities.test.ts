import { describe, expect, it } from 'vitest';
import type { RunInput } from '../src/shared/types';
import type { SessionEvent } from '@microsoft/copilot-sdk';
import {
  decodeStructuredResponse,
  nativeCitations,
  responseContract,
  runtimeBudget,
} from '../src/host/SdkCapabilities';
import { parseQuestions, parseReview } from '../src/host/CopilotCliAdapter';
const input = () =>
  ({
    feature: {
      steps: [],
      workflowId: 'feature',
      budget: {
        maxRuns: 0,
        maxPromptChars: 60000,
        modelProfile: 'current',
        maxToolTurns: 7,
        maxNanoAiu: 40e9,
      },
    },
    step: { id: 'review' },
    attempt: {},
    settings: {},
  }) as unknown as RunInput;

describe('SDK 2 contracts', () => {
  it('uses native structured output for verdicts, questions and observations but preserves human conversation', () => {
    const run = input();
    expect(responseContract(run, true)?.kind).toBe('deliverable');
    run.nativeReadOnly = true;
    expect(responseContract(run, true)).toMatchObject({ requiresReview: true });
    run.attempt.pair = { turn: { kind: 'planning' } } as typeof run.attempt.pair;
    expect(responseContract(run, true)).toBeUndefined();
    delete run.attempt.pair;
    expect(() =>
      decodeStructuredResponse(
        JSON.stringify({ content: 'OK', questions: [], review: null }),
        'deliverable',
        true,
      ),
    ).toThrow(/verdict/);
    run.observation = true;
    expect(responseContract(run, true)?.kind).toBe('observation');
    run.observation = false;
    run.nativeReadOnly = false;
    run.step.id = 'implement';
    expect(responseContract(run, true)).toBeUndefined();
    expect(responseContract(run, false)?.kind).toBe('deliverable');
  });
  it('converts strict native JSON to historical report contracts without granting approval', () => {
    const decoded = decodeStructuredResponse(
      JSON.stringify({
        content: '# Bilan',
        questions: [{ id: 'q', text: 'Quel environnement ?', choices: null }],
        review: {
          verdict: 'changes_requested',
          summary: 'Manque un test',
          findings: [
            { id: 'test', severity: 'blocking', message: 'Test manquant', file: null, line: null },
          ],
        },
      }),
      'deliverable',
    );
    expect(parseQuestions(decoded).questions).toEqual([{ id: 'q', text: 'Quel environnement ?' }]);
    expect(parseReview(decoded)?.verdict).toBe('changes_requested');
    expect(() => decodeStructuredResponse('```json\n{}\n```', 'deliverable')).toThrow('structurée');
    expect(() =>
      decodeStructuredResponse(
        JSON.stringify({ content: 'Approved', questions: [], review: null, approved: true }),
        'deliverable',
      ),
    ).toThrow();
  });
  it('keeps contradictory verdicts blocked after normalization', () => {
    const decoded = decodeStructuredResponse(
      JSON.stringify({
        content: 'Bilan',
        questions: [],
        review: {
          verdict: 'pass',
          summary: 'OK',
          findings: [{ id: 'bad', severity: 'blocking', message: 'Bug', file: null, line: null }],
        },
      }),
      'deliverable',
    );
    expect(() => parseReview(decoded)).toThrow('contradictoire');
  });
  it('links runtime budgets to remaining measured credits and avoids invalid resumed limits', () => {
    const run = input();
    expect(runtimeBudget(run)).toMatchObject({
      maxToolTurns: 7,
      limits: { maxAiCredits: 40 },
      remainingNanoAiu: 40e9,
    });
    run.resumeSessionId = 'existing';
    expect(runtimeBudget(run).limits).toBeUndefined();
    run.resumeSessionId = undefined;
    run.feature.budget!.maxNanoAiu = 5e9;
    expect(runtimeBudget(run)).toMatchObject({ remainingNanoAiu: 5e9 });
    expect(runtimeBudget(run).limits).toBeUndefined();
  });
  it('only accepts bounded provider references to known sources with safe links', () => {
    const event = {
      type: 'assistant.message',
      data: {
        content: 'A cited result',
        citations: {
          sources: [
            { id: 's', url: 'https://example.test/source', title: 'source' },
            { id: 'bad', url: 'javascript:alert(1)' },
          ],
          spans: [
            {
              startIndex: 0,
              endIndex: 5,
              references: [
                { sourceId: 's', citedText: 'quoted token' },
                { sourceId: 'missing' },
                { sourceId: 'bad' },
              ],
            },
            { startIndex: 0, endIndex: 999, references: [{ sourceId: 's' }] },
          ],
        },
      },
    } as Extract<SessionEvent, { type: 'assistant.message' }>;
    expect(nativeCitations(event, (s) => s.replace('token', '[masqué]'))).toEqual([
      {
        sourceId: 's',
        title: 'source',
        url: 'https://example.test/source',
        path: undefined,
        citedText: 'quoted [masqué]',
        startIndex: 0,
        endIndex: 5,
      },
    ]);
  });
});
