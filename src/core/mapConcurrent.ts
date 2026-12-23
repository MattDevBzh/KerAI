/** Bound independent I/O while keeping results and errors in input order. */
export async function mapConcurrent<T, U>(
  items: readonly T[],
  limit: number,
  read: (item: T) => Promise<U>,
): Promise<U[]> {
  if (!Number.isInteger(limit) || limit < 1)
    throw new RangeError('Expected a positive concurrency limit.');
  const values: U[] = [];
  let next = 0;
  let failedAt = items.length;
  let failure: unknown;
  async function worker() {
    while (next < failedAt) {
      const index = next++;
      try {
        values[index] = await read(items[index]);
      } catch (error) {
        if (index < failedAt) {
          failedAt = index;
          failure = error;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failedAt < items.length) throw failure;
  return values;
}
