import type { NativeActivity } from '../src/shared/native';

const labels: Record<string, string> = {
  studio_update_task_board: 'Mise à jour du suivi',
  studio_list_proofs: 'Consultation des preuves',
  studio_propose_claim: 'Vérification des conclusions',
  studio_read_personal_resource: 'Lecture des consignes',
  studio_devops_inspect: 'Consultation de DevOps',
  studio_devops_verify_test: 'Vérification des tests DevOps',
  studio_remote_review: 'Relecture des changements',
  studio_write_review_report: 'Rédaction de la relecture',
  studio_browser_inspect: 'Inspection de la page',
  studio_browser_capture: 'Capture de la page',
  studio_browser_act: 'Interaction avec la page',
  studio_navigation_replay: 'Rejeu du parcours',
  studio_git_diff: 'Comparaison du code',
  studio_git_changes: 'Consultation des changements',
  studio_git_branches: 'Consultation des branches',
  ask_user: 'Question pour toi',
  studio_ask_human: 'Question pour toi',
};

// Only file tools can supply a visible path. Never promote arbitrary arguments, patches,
// shell commands or MCP results into a one-line summary.
function filePath(tool: NativeActivity): string | undefined {
  const reported = tool.files?.[0];
  if (reported) return reported;
  try {
    const input = JSON.parse(tool.arguments);
    const path = input?.path ?? input?.file_path ?? input?.filePath;
    if (typeof path === 'string' && !/[\n\r{}]/.test(path)) return path;
  } catch {
    // The host can truncate an argument before the end of the JSON object.
  }
}

export function describeAction(tool: NativeActivity): {
  title: string;
  category: string;
  path?: string;
} {
  function file(action: string, category: string) {
    const path = filePath(tool);
    const name = path?.split(/[/\\]/).filter(Boolean).at(-1);
    const target = tool.files && tool.files.length > 1 ? tool.files.length + ' fichiers' : name;
    return { title: target ? action + ' de ' + target : action, category, path };
  }
  switch (tool.tool) {
    case 'view':
    case 'studio_read_file':
    case 'studio_git_read':
      return file('Lecture', 'lecture');
    case 'create':
      return file('Création', 'création');
    case 'apply_patch':
    case 'edit':
    case 'studio_write_file':
    case 'studio_replace_text':
      return file('Modification', 'modification');
    case 'rg':
    case 'grep':
    case 'studio_search':
      return { title: 'Recherche dans le code', category: 'recherche' };
    case 'glob':
    case 'studio_list_files':
      return { title: 'Recherche de fichiers', category: 'recherche' };
    case 'powershell':
    case 'bash':
    case 'shell':
      if (
        /^\s*(?:dotnet\s+test|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test|(?:npx\s+)?(?:vitest|jest|playwright\s+test)|pytest)\b/i.test(
          tool.command ?? '',
        )
      )
        return { title: 'Exécution des tests', category: 'commande de test' };
      if (
        /^\s*(?:dotnet\s+build|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build|msbuild)\b/i.test(
          tool.command ?? '',
        )
      )
        return { title: 'Compilation du projet', category: 'compilation' };
      if (/^\s*git\s+(?:diff|status|show|log)\b/.test(tool.command ?? ''))
        return { title: 'Consultation des changements Git', category: 'commande' };
      return { title: 'Exécution d’une commande', category: 'commande' };
    case 'studio_run_test':
      return { title: 'Exécution des tests', category: 'commande de test' };
    default:
      if (/^(?:read|write|list|stop)_(?:bash|powershell)$/.test(tool.tool))
        return { title: 'Suivi du terminal', category: 'action' };
      if (/(?:^|-)wit_work_item$/.test(tool.tool))
        return { title: 'Consultation du ticket', category: 'lecture' };
      if (/(?:^|-)repo_pull_request$/.test(tool.tool))
        return { title: 'Consultation de la pull request', category: 'lecture' };
      if (/(?:^|-)search_(?:code|workitem)$/.test(tool.tool))
        return { title: 'Recherche dans le projet', category: 'recherche' };
      return {
        title: Object.hasOwn(labels, tool.tool) ? labels[tool.tool] : 'Appel d’un outil',
        category: 'action',
      };
  }
}

export function actionStatus(tool: NativeActivity) {
  if (tool.status === 'completed' && tool.exitCode !== undefined && tool.exitCode !== 0)
    return 'failed';
  return tool.status;
}

function count(n: number, label: string) {
  return n + ' ' + (n === 1 ? label : label.replace(/^\S+/, '$&s'));
}

export function activitySummary(tools: NativeActivity[]) {
  // Keep bookkeeping available in the expanded list, without inflating the work summary.
  const visible = tools.filter(
    (t) => t.tool !== 'studio_update_task_board' || actionStatus(t) !== 'completed',
  );
  if (visible.length) tools = visible;
  const running = tools.filter((t) => t.status === 'running');
  const failures = tools.filter((t) => actionStatus(t) === 'failed');
  const interrupted = tools.filter((t) => t.status === 'interrupted');
  const issue = failures.at(-1) ?? interrupted.at(-1);
  const attention = [
    failures.length && count(failures.length, 'échec'),
    interrupted.length && count(interrupted.length, 'interruption'),
  ]
    .filter(Boolean)
    .join(' · ');
  const focus = running.at(-1) ?? issue ?? (tools.length === 1 ? tools[0] : undefined);
  const status = focus ? actionStatus(focus) : 'completed';
  if (focus) {
    const extra =
      running.length > 1
        ? count(running.length, 'action') + ' en cours'
        : running.length
          ? 'En cours'
          : '';
    return { title: describeAction(focus).title, extra, attention, status };
  }
  const counts = new Map<string, number>();
  for (const tool of tools) {
    const { category } = describeAction(tool);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const title = Array.from(counts, ([category, n]) => count(n, category)).join(' · ');
  return { title, extra: '', attention, status };
}
