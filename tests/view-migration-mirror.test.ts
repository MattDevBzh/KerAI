import { expect, it, vi } from 'vitest';
import { handleViewMirror, flushViewMirrors } from '../src/platform/vscode/ViewMigration';
it('coalesces slow writes per view and rejects malformed or oversized migration mirrors', async () => {
  let resume!: () => void;
  const first = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const storage = { update: vi.fn(async () => {}) };
  storage.update.mockImplementationOnce(() => first);
  const post = (state: unknown) =>
    handleViewMirror({ type: 'persistViewForMigration', state }, 'cockpit', storage);
  expect(handleViewMirror({ type: 'ready' }, 'cockpit', storage)).toBe(false);
  expect(post({ view: 'first' })).toBe(true);
  post({ view: 'second' });
  post({ view: 'latest' });
  post(JSON.parse('{"nested":{"__proto__":{}}}'));
  post({ value: 'é'.repeat(3 * 1024 * 1024) });
  post([]);
  resume();
  await flushViewMirrors(storage);
  expect(storage.update.mock.calls).toEqual([
    ['desktopMigration.views.cockpit', { view: 'first' }],
    ['desktopMigration.views.cockpit', { view: 'latest' }],
  ]);
});
