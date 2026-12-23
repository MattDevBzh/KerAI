/** Bulk actions only affect the supplied (visible and selectable) items. */
export function SelectionActions<T extends string>({
  ids,
  selected,
  onChange,
  disabled = false,
  label,
  selectLabel = 'Tout sélectionner',
  selectDisabled = false,
}: {
  ids: readonly T[];
  selected: readonly T[];
  onChange: (ids: T[]) => void;
  disabled?: boolean;
  label: string;
  selectLabel?: string;
  selectDisabled?: boolean;
}) {
  if (!ids.length) return null;
  const scope = new Set(ids);
  const chosen = new Set(selected);
  return (
    <div className="selection-actions" role="group" aria-label={label}>
      <button
        type="button"
        className="button secondary small"
        disabled={disabled || selectDisabled || ids.every((id) => chosen.has(id))}
        onClick={() => onChange([...new Set([...selected, ...ids])])}
      >
        {selectLabel}
      </button>
      <button
        type="button"
        className="button secondary small"
        disabled={disabled || !ids.some((id) => chosen.has(id))}
        onClick={() => onChange(selected.filter((id) => !scope.has(id)))}
      >
        Tout désélectionner
      </button>
    </div>
  );
}
