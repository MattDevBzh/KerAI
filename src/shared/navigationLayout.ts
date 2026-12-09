export const NAVIGATION_WIDTH = { min: 170, default: 210, max: 360 } as const;

/** Personal navigation preferences, shared by every project and theme. Width excludes the rail. */
export interface NavigationLayoutPreference {
  collapsed: boolean;
  width: number;
}

export function normalizeNavigationLayout(value: unknown): NavigationLayoutPreference {
  const layout =
    value && typeof value === 'object' ? (value as Partial<NavigationLayoutPreference>) : {};
  return {
    collapsed: layout.collapsed === true,
    width:
      typeof layout.width === 'number' && Number.isFinite(layout.width)
        ? Math.min(NAVIGATION_WIDTH.max, Math.max(NAVIGATION_WIDTH.min, Math.round(layout.width)))
        : NAVIGATION_WIDTH.default,
  };
}
