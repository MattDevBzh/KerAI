import type { AgentProfile, Feature, FeatureStep } from './types';
import { agentPolicy } from './agentInheritance';

export interface ChatAccess {
  skillIds: string[];
  mcpServerIds: string[];
}

export const chatStyle =
  'Échange avec la personne comme avec un collègue, dans sa langue. Réponds directement, en commençant par le résultat ou le point à décider. Pour un travail long, signale brièvement une découverte utile, un changement de direction ou un blocage. Le fil montre déjà les actions des outils. Résume les changements, les vérifications réelles et leurs limites sans recopier les journaux, les arguments JSON ni les identifiants internes, sauf demande explicite. Respecte les formats de sortie exigés par KerAI.';

export function isMainChat(feature: Feature, step: FeatureStep) {
  return Boolean(feature.workChat && step.id === 'chat');
}

export function chatReadOnly(agent: AgentProfile) {
  return (
    agentPolicy(agent) === 'read-only' ||
    agent.tools.includes('documentation') ||
    ['fs-review', 'fs-devops-review'].includes(agent.id)
  );
}

export const chatName = (agent: AgentProfile) => agent.nickname || agent.name;
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const aliases: Record<string, string[]> = {
  'fs-tests': ['test', 'qa'],
  'fs-review': ['reviewer', 'relecture', 'relecteur'],
  'fs-plan': ['architecte'],
  'fs-dev': ['developpeur'],
  'fs-debug': ['diagnostic'],
};

/** A composer hint only. The runtime never scans external text for authority to launch agents. */
export function suggestDelegate(message: string, agents: AgentProfile[], primary: string) {
  const others = agents.filter((a) => a.id !== primary);
  const text = fold(message);
  if (
    !text ||
    text.startsWith('>') ||
    /[\n\x60"«»]|(?:^|\s)(?:ne|pas|sans|jamais|aucun|aucune|exemple|evite)(?:\s|$)/.test(text)
  )
    return;
  const mentions = [...text.matchAll(/(?:^|\s)@([\w-]+)/g)];
  const direct =
    /^(?:@|(?:peux-tu |tu peux )?(?:lance[rz]?|demande[rz]? a|delegue[rz]? a|appelle[rz]?|fais (?:tester|relire|verifier) par)\b)/.test(
      text,
    );
  if (mentions.length === 1) {
    const matches = others.filter((a) =>
      [a.id, a.name, a.nickname, a.id.replace(/^fs-/, ''), ...(aliases[a.id] ?? [])].some(
        (v) => v && fold(v) === mentions[0][1],
      ),
    );
    if (matches.length === 1) return { agentId: matches[0].id, direct };
  }
  if (mentions.length) return;
  const action = text.match(
    /(?:^|[\s,.:;])(?:lance[rz]?|demande[rz]? a|delegue[rz]? a|appelle[rz]?|confie[rz]? (?:la suite )?a|fais (?:tester|relire|verifier) par)\s+(.*)$/,
  );
  if (!action) return;
  const target = action[1].replace(
    /^(?:(?:un|une|le|la|l['’])\s*)?(?:sous[- ]?)?agent(?:\s+(?:de|des|pour))?\s+/,
    '',
  );
  const named = others.filter((a) =>
    [a.name, a.nickname, a.id].some(
      (v) => v && (target === fold(v) || target.startsWith(fold(v) + ' ')),
    ),
  );
  if (named.length === 1) return { agentId: named[0].id, direct };
  // "Lance les tests" asks the current agent to run a command, not to delegate.
  if (target === action[1]) return;
  const role = /^(?:test(?:s|er|eur|euse)?|qa|qualite|recette)\b/.test(target)
    ? 'fs-tests'
    : /^(?:review(?:er)?|relire|relecture|relecteur)\b/.test(target)
      ? 'fs-review'
      : /^(?:debug|diagnostic)\b/.test(target)
        ? 'fs-debug'
        : /^(?:dev|developpement|developpeur)\b/.test(target)
          ? 'fs-dev'
          : '';
  if (others.some((a) => a.id === role)) return { agentId: role, direct };
}
