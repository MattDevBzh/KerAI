import { it, expect } from 'vitest';
import { AttentionNotifications } from '../src/shared/attentionNotifications';
import { demoState } from '../webview/demo';

it('seeds loaded history silently, emits new decisions once and allows a later revision', () => {
  const state = structuredClone(demoState),
    tracker = new AttentionNotifications();
  const feature = state.features[0],
    step = feature.steps.find((s) => s.attempts.length)!;
  state.features = [feature];
  state.humanRequests = [];
  expect(tracker.update(state)).toEqual([]);
  step.status = 'running';
  tracker.update(state);
  step.status = 'awaiting_review';
  expect(tracker.update(state)).toEqual([
    expect.objectContaining({
      featureId: feature.id,
      stepId: step.id,
      title: 'Un résultat est prêt à valider',
    }),
  ]);
  expect(tracker.update(state)).toEqual([]);
  step.attempts.at(-1)!.revision = (step.attempts.at(-1)!.revision ?? 0) + 1;
  expect(tracker.update(state)).toHaveLength(1);
  feature.archived = true;
  expect(tracker.update(state)).toEqual([]);
});

it('does not notify sessions loaded later from another project', () => {
  const tracker = new AttentionNotifications(),
    state = structuredClone(demoState);
  tracker.update({ ...state, features: [] });
  expect(tracker.update(state)).toEqual([]);
});

it('notifies newly added questions but never repeats one when another question is answered', () => {
  const tracker = new AttentionNotifications(),
    state = structuredClone(demoState);
  const feature = state.features[0],
    step = feature.steps.find((s) => s.attempts.length)!;
  state.features = [feature];
  state.humanRequests = [];
  step.status = 'waiting_input';
  tracker.update(state);
  const question = {
    featureId: feature.id,
    stepId: step.id,
    kind: 'question' as const,
    question: 'Choix ?',
    allowFreeform: true,
  };
  state.humanRequests = [
    { ...question, id: 'q1' },
    { ...question, id: 'q2' },
  ];
  expect(tracker.update(state)).toHaveLength(1);
  state.humanRequests = [{ ...question, id: 'q2' }];
  expect(tracker.update(state)).toEqual([]);
  state.humanRequests = [];
  expect(tracker.update(state)).toEqual([]);
});
