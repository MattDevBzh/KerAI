import { expect, it } from 'vitest';
import { suggestDelegate } from '../src/shared/workChat';
import { checkChatAccess } from '../src/host/WorkChat';
import { demoState } from '../webview/demo';

const quality = { ...demoState.agents.find((a) => a.id === 'tester')!, id: 'fs-tests' };
const reviewer = { ...demoState.agents.find((a) => a.id === 'reviewer')!, id: 'fs-review' };
const agents = [quality, reviewer];
const suggest = (text: string) => suggestDelegate(text, agents, 'fs-dev');

it('recognizes a requested specialist and distinguishes a follow-up from a direct request', () => {
  for (const request of [
    'Concernant le ticket 123, fais la modif puis lance un agent de test.',
    'Corrige, puis demande à un agent de tester',
    'Corrige puis @Ada vérifie le diff',
    'Ajoute le filtre puis lance un sous-agent de QA',
  ])
    expect(suggest(request)).toEqual({ agentId: 'fs-tests', direct: false });
  expect(suggest('@Tests vérifie les cas limites')).toEqual({ agentId: 'fs-tests', direct: true });
  expect(suggest('Lance un agent de relecture')).toEqual({ agentId: 'fs-review', direct: true });
  expect(suggest('@Reviewer relis le diff')).toEqual({ agentId: 'fs-review', direct: true });
});
it('leaves delegation empty for a command, negation, quotation or ambiguous agent', () => {
  for (const request of [
    'Explique le ticket',
    'Lance les tests',
    'Lance test',
    'Ne lance pas un agent de test',
    'Sans @Ada',
    'Exemple : lance un agent de test',
    '> @Ada teste',
    '« lance un agent de test »',
    '@Ada @Shinobi vérifiez le diff',
    '@Inconnu vérifie',
    'contact@example.com',
  ])
    expect(suggest(request)).toBeUndefined();
  expect(suggestDelegate('@Ada teste', agents, quality.id)).toBeUndefined();
  expect(
    suggestDelegate('@Ada teste', [quality, { ...reviewer, nickname: 'Ada' }], 'fs-dev'),
  ).toBeUndefined();
});
it('enforces access against the active project and the agent policy', () => {
  const skillIds = ['product', 'product'];
  expect(checkChatAccess(demoState, quality, { skillIds, mcpServerIds: [] })).toEqual({
    skillIds: ['product'],
    mcpServerIds: [],
  });
  expect(() =>
    checkChatAccess(demoState, quality, { skillIds: ['missing'], mcpServerIds: [] }),
  ).toThrow('Skill');
  expect(() => checkChatAccess(demoState, reviewer, { skillIds, mcpServerIds: ['ado'] })).toThrow(
    'lecture seule',
  );
});
