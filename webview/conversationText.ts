import type { PairMessage } from '../src/shared/pair';

const questionPrefix = 'Question de l’agent : ';
export function isAgentQuestion(message: PairMessage) {
  return message.role === 'system' && message.content.startsWith(questionPrefix);
}

export function isTechnical(message: PairMessage) {
  return (
    message.kind === 'reasoning' ||
    (message.role === 'system' &&
      !message.delegateStepId &&
      !isAgentQuestion(message) &&
      !message.content.startsWith('Réponse choisie par l’autopilot : '))
  );
}

// These contracts belong to KerAI. This projection never mutates the conversation or
// infers approvals from what a model wrote.
function readableBlock(kind: string, raw: string) {
  if (kind.startsWith('pair-')) return '';
  try {
    const data = JSON.parse(raw);
    if (kind === 'questions' && Array.isArray(data?.questions))
      return data.questions
        .map((q: unknown) => textField(q, 'text'))
        .filter(Boolean)
        .join('\n\n');
    if (kind === 'review') {
      const findings = Array.isArray(data?.findings)
        ? data.findings
            .map((item: unknown) => {
              const message = textField(item, 'message');
              const file = textField(item, 'file');
              return message && '- ' + (file ? file + ' — ' : '') + message;
            })
            .filter(Boolean)
        : [];
      return [
        data?.verdict === 'changes_requested' ? '**Corrections demandées**' : '',
        textField(data, 'summary'),
        findings.join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n');
    }
  } catch {
    // An incomplete block can arrive across several streaming updates.
  }
  return '';
}

function textField(value: unknown, key: string) {
  if (!value || typeof value !== 'object') return '';
  const text = (value as Record<string, unknown>)[key];
  return typeof text === 'string' ? text : '';
}

export function conversationText(message: PairMessage) {
  if (message.role === 'user') return message.content;
  const text = isAgentQuestion(message)
    ? message.content.slice(questionPrefix.length)
    : message.content;
  return text
    .replace(
      /```feature-studio-(pair-plan|pair-result|questions|review)\b[^\n]*\n?([\s\S]*?)(?:```|$)/g,
      (_, kind: string, raw: string) => readableBlock(kind, raw),
    )
    .trim();
}

export function quoteMessage(message: PairMessage, step: string) {
  return (
    'À propos de « ' +
    step +
    ' »\n' +
    conversationText(message)
      .slice(0, 6000)
      .split('\n')
      .map((line) => '> ' + line)
      .join('\n') +
    '\n\n'
  );
}
