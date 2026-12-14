import { expect, it } from 'vitest';
import { mapConcurrent } from '../src/core/mapConcurrent';

it('bounds concurrent reads, fills available slots and keeps input order', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started: number[] = [];
  const result = mapConcurrent([0, 1, 2, 3], 2, async (i) => {
    started.push(i);
    if (i === 0) await gate;
    if (i === 3) release();
    return i * 2;
  });
  expect(started).toEqual([0, 1]);
  await expect(result).resolves.toEqual([0, 2, 4, 6]);
  await expect(mapConcurrent([], 2, async () => 1)).resolves.toEqual([]);
});

it('stops scheduling on error and observes earlier in-flight failures', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started: number[] = [];
  const result = mapConcurrent([0, 1, 2, 3], 2, async (i) => {
    started.push(i);
    if (i === 0) await gate;
    throw new Error('Failure ' + i);
  });
  await Promise.resolve();
  release();
  await expect(result).rejects.toThrow('Failure 0');
  expect(started).toEqual([0, 1]);
});
