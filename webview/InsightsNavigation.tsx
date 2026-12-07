/** Keep the former stats/usage URLs and saved routes while presenting one diagnostic surface. */
export function InsightsNavigation({
  selected,
  onSelect,
}: {
  selected: 'stats' | 'usage';
  onSelect: (view: 'stats' | 'usage') => void;
}) {
  return (
    <nav className="insights-navigation" aria-label="Statistiques et consommation">
      <strong>Statistiques et consommation</strong>
      <div>
        <button
          type="button"
          className={`button small ${selected === 'stats' ? 'primary' : 'secondary'}`}
          aria-pressed={selected === 'stats'}
          onClick={() => onSelect('stats')}
        >
          Activité et résultats
        </button>
        <button
          type="button"
          className={`button small ${selected === 'usage' ? 'primary' : 'secondary'}`}
          aria-pressed={selected === 'usage'}
          onClick={() => onSelect('usage')}
        >
          Coût et diagnostic
        </button>
      </div>
    </nav>
  );
}
