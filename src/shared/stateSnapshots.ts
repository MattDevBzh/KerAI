import type { Feature, StudioState } from './types';

const serialized = new WeakMap<object, string>();
const immutable = new WeakSet<object>();

/** Host publications own detached, immutable values. Never mark live engine objects. */
export function immutableSnapshot<T>(value: T): T {
  if (!value || typeof value !== 'object' || immutable.has(value)) return value;
  for (const child of Object.values(value)) immutableSnapshot(child);
  Object.freeze(value);
  immutable.add(value);
  return value;
}

/** Reused across webview encoders; mutable callers keep content-based comparison. */
export function serializeSnapshot(value: unknown): string {
  if (!value || typeof value !== 'object' || !immutable.has(value)) return JSON.stringify(value);
  let encoded = serialized.get(value);
  if (encoded === undefined) {
    encoded = JSON.stringify(value);
    serialized.set(value, encoded);
  }
  return encoded;
}

type Cached<T> = { input: string; value: T };

/** Stable session references without relying on timestamps that streaming does not update. */
export class StateSnapshots {
  private features = new Map<string, Cached<Feature>>();
  private fields = new Map<string, Cached<unknown>>();
  private order: Feature[] = [];

  capture(state: StudioState, changedFeatureIds?: ReadonlySet<string>): StudioState {
    const features = new Map<string, Cached<Feature>>();
    const order = state.features.map((feature) => {
      let cached = this.features.get(feature.id);
      if (!cached || !changedFeatureIds || changedFeatureIds.has(feature.id)) {
        const input = JSON.stringify(feature);
        if (cached?.input !== input)
          cached = { input, value: immutableSnapshot(structuredClone(feature)) };
      }
      features.set(feature.id, cached!);
      return cached!.value;
    });
    this.features = features;
    if (order.length !== this.order.length || order.some((feature, i) => feature !== this.order[i]))
      this.order = immutableSnapshot(order);
    const snapshot: Record<string, unknown> = { features: this.order };
    const fields = new Map<string, Cached<unknown>>();
    for (const [key, value] of Object.entries(state)) {
      if (key === 'features') continue;
      const input = JSON.stringify(value);
      let cached = this.fields.get(key);
      if (!cached || cached.input !== input)
        cached = { input, value: immutableSnapshot(structuredClone(value)) };
      fields.set(key, cached);
      snapshot[key] = cached.value;
    }
    this.fields = fields;
    return snapshot as unknown as StudioState;
  }
}
