export function prCheckStatus(
  status: string,
  head?: string,
  currentHead?: string,
): { tone: 'success' | 'error' | 'pending' | 'unknown'; label: string } {
  if (!head || !currentHead) return { tone: 'unknown', label: 'Commit non établi' };
  if (head !== currentHead) return { tone: 'unknown', label: 'Autre commit' };
  const state = status.toLowerCase();
  if (['success', 'succeeded'].includes(state)) return { tone: 'success', label: 'Réussi' };
  if (['failure', 'failed', 'error', 'timed_out', 'action_required'].includes(state))
    return { tone: 'error', label: state === 'timed_out' ? 'Délai dépassé' : 'En échec' };
  if (
    [
      'queued',
      'pending',
      'in_progress',
      'inprogress',
      'notstarted',
      'waiting',
      'requested',
    ].includes(state)
  )
    return {
      tone: 'pending',
      label: ['in_progress', 'inprogress'].includes(state) ? 'En cours' : 'En attente',
    };
  return {
    tone: 'unknown',
    label:
      (
        {
          cancelled: 'Annulé',
          canceled: 'Annulé',
          skipped: 'Ignoré',
          neutral: 'Neutre',
          partiallysucceeded: 'Réussite partielle',
        } as Record<string, string>
      )[state] ??
      (status || 'Inconnu'),
  };
}
