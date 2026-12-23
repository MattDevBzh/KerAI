"""Check the deliverable against this checkout before publishing or smoke testing it."""

import argparse
import hashlib
import json
import zipfile
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree


def verify(vsix, root, extract=None, match_build=False):
    package = json.loads((root / 'package.json').read_text())
    lock = json.loads((root / 'package-lock.json').read_text())
    version = package['version']
    assert lock['version'] == lock['packages']['']['version'] == version
    with zipfile.ZipFile(vsix) as archive:
        assert archive.testzip() is None, 'Corrupt VSIX archive'
        names = archive.namelist()
        assert len(names) == len(set(names)), 'Duplicate archive entries'
        for name in names:
            path = PurePosixPath(name)
            assert not path.is_absolute() and '..' not in path.parts, name
        embedded = json.loads(archive.read('extension/package.json'))
        for field in ('name', 'publisher', 'version'):
            assert embedded[field] == package[field], f'Incorrect package {field}'
        manifest = ElementTree.fromstring(archive.read('extension.vsixmanifest'))
        identity = manifest.find('.//{*}Identity')
        assert identity is not None and identity.attrib['Version'] == version
        host_path = embedded['main'].removeprefix('./')
        host = archive.read('extension/' + host_path)
        ui_members = [name for name in names if name.startswith('extension/dist/webview/assets/') and name.endswith('.js')]
        assert 'extension/dist/webview/assets/app.js' in ui_members
        ui = b'\n'.join(archive.read(name) for name in ui_members)
        for marker in ('azure-clair', 'setNavigationLayout', 'navigationLayoutState'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing from personal appearance'
        for marker in ('navigation-resizer', 'navigation-rail', 'navigation-collapse'):
            assert marker.encode() in ui, f'{marker} missing from the shared navigation'
        for marker in ('devopsSearchPrs', 'devopsInspectPr', 'devopsUpdateTicket', 'devopsReplyPr', 'devopsOperationsBuild', 'devopsOperationsReadiness', 'devopsOperationsVerify', 'devopsOperationsInbox', 'devopsBacklogLoad', 'devopsBacklogApply', 'devopsBacklogReview'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing from DevOps package'
        for marker in ('pr-desk', 'ticket-assistant', 'delivery-dossier', 'delivery-diff-view', 'operations-build-list', 'pipeline-catalogue', 'pipeline-step-dialog', 'backlog-browser', 'backlog-criterion-row', 'operations-environment-history', 'operations-inbox-list', 'pr-readiness'):
            assert marker.encode() in ui, f'{marker} missing from DevOps interface'
        assert archive.read('extension/docs/DEVOPS.md') == (root / 'docs/DEVOPS.md').read_bytes()
        for marker in ('setReward', 'unlockDragonBall', 'setLivingHq', 'resolveOptionalStep', 'pairAction', 'setPermissionMode', 'previewAutopilot', 'autopilotSaved'):
            for label, bundle in (('host', host), ('webview', ui)):
                assert marker.encode() in bundle, f'{marker} missing from {label}'
        assert b'reviewBranchesResult' in host and b'reviewBranchesResult' in ui, 'Dedicated review routing missing'
        for marker in ('prepareSessionGit', 'sessionGitPrepared', 'openSessionGit'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing from packaged session preparation'
        for marker in ('openSessionDelivery', 'deliveryGeneratePr', 'deliveryCancelGeneration', 'deliverySavePrSettings'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing from packaged PR preparation'
        pr_profile = Path('defaults/agents/fs-devops-pr.agent.md')
        assert archive.read('extension/' + pr_profile.as_posix()) == (root / pr_profile).read_bytes()
        for marker in ('deliveryPrAdminSettings', 'deliveryPrAdminPreview', 'deliveryPrAdminApply', 'deliveryPrAdminCancel', 'deliveryPrAdminLoadContext'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing from packaged PR administration'
        admin_profile = Path('defaults/agents/fs-devops-pr-admin.agent.md')
        assert archive.read('extension/' + admin_profile.as_posix()) == (root / admin_profile).read_bytes()
        for marker in ('workshopExport', 'workshopRestorePreview', 'catalogueDeletePreview', 'catalogueDeleteApply'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing'
        workshop_guide = Path('docs/REVISION-ATELIER.md')
        assert archive.read('extension/' + workshop_guide.as_posix()) == (root / workshop_guide).read_bytes()
        assert b'studio_review_pr' in host and b'studio_git_read' in host, 'Review readers missing'
        assert b'autopilot-journal' in ui, 'Autopilot journal missing'
        assert b'renewCorrectionLoop' in host and b'renewCorrectionLoop' in ui, 'Correction loop renewal missing'
        assert b'correction-loop-panel' in ui, 'Correction loop progress panel missing'
        loop_guide = Path('docs/BOUCLES-CORRECTION.md')
        assert archive.read('extension/' + loop_guide.as_posix()) == (root / loop_guide).read_bytes()
        assert b'host-recheck' in host, 'Native test verification missing'
        assert b'subplanState' in host, 'Recursive execution missing from host'
        assert b'subplan-card-visual' in ui, 'Dedicated subplan card missing from webview'
        assert b'subplan-navigation' in ui, 'Iteration navigation missing from webview'
        for marker in ('subplan-history-tools', 'subplan-context', 'feature-jump-to-work', 'human-prompt-dialog'):
            assert marker.encode() in ui, f'{marker} missing from webview'
        assert b'allow-workspace-read' in host, 'Scoped native permission grants missing from host'
        assert archive.read('extension/defaults/agents/fs-orchestrator.agent.md') == (root / 'defaults/agents/fs-orchestrator.agent.md').read_bytes()
        assert b'copilot-native' in host, 'Native execution missing from host'
        assert b'native-permissions' in ui, 'Native permission picker missing from webview'
        assert b'native-activity' in ui, 'Native evidence missing from webview'
        assert b'nativeConversation' in host, 'Shared native conversation missing from host'
        assert b'nativeContextLoads' in host, 'Native context receipts missing from host'
        diagnostic_worker = archive.read('extension/dist/diagnostic-worker.cjs')
        assert b'node:sqlite' in diagnostic_worker and b'CREATE TABLE IF NOT EXISTS events' in diagnostic_worker
        assert b'diagnosticResult' in host and b'diagnosticResult' in ui
        assert b'diagnostic-workspace' in ui
        assert b'workstationResult' in host and b'workstationResult' in ui
        assert b'ws-project-grid' in ui
        navigation_worker = 'extension/dist/navigation-runtime/worker.cjs'
        assert archive.read(navigation_worker), 'Packaged browser worker missing'
        for marker in ('studio_navigation_replay', 'studio_browser_capture', 'navigationIntervention'):
            assert marker.encode() in host, f'{marker} missing from host'
        assert b'Applications' in ui and b'evaluationSaveEntry' in ui, 'Navigation interface incomplete'
        runtime_prefix = 'extension/dist/navigation-runtime/node_modules/playwright-core/'
        runtime_package = json.loads(archive.read(runtime_prefix + 'package.json'))
        assert runtime_package['version'] == embedded['dependencies']['playwright-core']
        for asset in ('browsers.json', 'LICENSE', 'lib/serverRegistry.js'):
            assert archive.read(runtime_prefix + asset), f'Runtime asset missing: {asset}'
        assert archive.read('extension/dist/navigation-runtime/PNGJS-LICENSE')
        assert archive.read('extension/defaults/agents/fs-navigator.agent.md') == (root / 'defaults/agents/fs-navigator.agent.md').read_bytes()
        # A fresh Atelier must contain exactly the curated source tree, with no retired profiles.
        defaults = {path.relative_to(root).as_posix(): path for path in (root / 'defaults').rglob('*') if path.is_file()}
        bundled_defaults = {name.removeprefix('extension/') for name in names if name.startswith('extension/defaults/') and not name.endswith('/')}
        assert bundled_defaults == set(defaults), 'Missing or retired Atelier resources in package'
        for member, path in defaults.items():
            assert archive.read('extension/' + member) == path.read_bytes(), f'Outdated Atelier resource: {member}'
        for skill in ('navigation-context', 'navigation-discovery', 'navigation-verification'):
            member = Path('defaults/kit/.github/skills') / skill / 'SKILL.md'
            assert archive.read('extension/' + member.as_posix()) == (root / member).read_bytes()
        for marker in ('saveProofClaim', 'exportProofDossier', 'exportAgentReport'):
            assert marker.encode() in host and marker.encode() in ui, f'{marker} missing'
        assert b'proof-dossier' in ui and b'image-picker' in ui
        for folder in ('defaults/documentation', 'defaults/presentation', 'defaults/code-audit', 'resources/fonts'):
            for path in (root / folder).rglob('*'):
                if path.is_file():
                    assert archive.read('extension/' + path.relative_to(root).as_posix()) == path.read_bytes()
        assert any('pdf.worker' in name and name.endswith('.js') for name in names), 'PDF extraction worker missing'
        for guide in ('IMAGES-DOCUMENTATION.md', 'DOSSIER-PREUVES.md', 'PRESENTATION-AUDIT-KITS.md'):
            assert archive.read('extension/docs/' + guide) == (root / 'docs' / guide).read_bytes()
        assert b'native-context-panel' in ui, 'Loaded context panel missing from webview'
        assert b'session-conversation' in ui, 'Step conversation missing from webview'
        assert b'hq-paper-plane' in ui, 'Context transfer missing from webview'
        assert b'studio_update_task_board' in host, 'Agent task board tool missing from host'
        assert b'hqWindow' in host and b'hqWindow' in ui, 'Detached cinema commands missing'
        assert b'hq-cinema' in ui and b'cinema-workshop-wall' in ui, 'Cinema or workshop missing'
        for font in ('Caveat.ttf', 'Caveat-OFL.txt'):
            assert archive.read('extension/dist/webview/fonts/' + font) == (root / 'webview/public/fonts' / font).read_bytes()
        styles = b'\n'.join(archive.read(name) for name in names if name.startswith('extension/dist/webview/assets/') and name.endswith('.css'))
        assert b'hq-cinema' in styles, 'Cinema styles missing'
        assert b'hq-paper-delivery' in styles, 'Paper plane animation missing from stylesheet'
        assert b'conversation-composer' in styles, 'Conversation layout missing from stylesheet'
        properties = embedded['contributes']['configuration']['properties']
        themes = properties['featureStudio.appearance.theme']['enum']
        assert all(theme in themes for theme in ('noob', 'matrix', 'dragonball'))
        assert properties['featureStudio.appearance.livingHq']['default'] is False
        built_files = [path for path in (root / 'dist').rglob('*') if path.is_file() and not any(path.is_relative_to(root / 'dist' / excluded) for excluded in ('desktop', 'desktop-app'))] if match_build else []
        if match_build:
            assert built_files, 'Build the checkout before checking the package'
        for path in built_files:
            member = 'extension/' + path.relative_to(root).as_posix()
            assert archive.read(member) == path.read_bytes(), f'Outdated build: {member}'
        assets = [path for path in (root / 'webview/public').rglob('*') if path.is_file()]
        for path in assets:
            member = 'extension/dist/webview/' + path.relative_to(root / 'webview/public').as_posix()
            assert archive.read(member) == path.read_bytes(), f'Missing or changed asset: {member}'
        for folder in ('qg', 'rewards', 'avatar-events/dragonball'):
            assert any(path.is_relative_to(root / 'webview/public' / folder) for path in assets), folder
        notes = Path('docs/releases') / f'v{version}.md'
        assert archive.read('extension/' + notes.as_posix()) == (root / notes).read_bytes()
        pair_guide = Path('docs/MODE-PAIR.md')
        assert archive.read('extension/' + pair_guide.as_posix()) == (root / pair_guide).read_bytes()
        native_guide = Path('docs/COPILOT-NATIF.md')
        assert archive.read('extension/' + native_guide.as_posix()) == (root / native_guide).read_bytes()
        context_guide = Path('docs/COMPETENCES-NATIVES.md')
        assert archive.read('extension/' + context_guide.as_posix()) == (root / context_guide).read_bytes()
        subplan_guide = Path('docs/SOUS-PLANS.md')
        assert archive.read('extension/' + subplan_guide.as_posix()) == (root / subplan_guide).read_bytes()
        if extract:
            extract.mkdir(parents=True, exist_ok=False)
            archive.extractall(extract)
    result = {
        'version': version,
        'vsix': str(vsix),
        'bytes': vsix.stat().st_size,
        'sha256': hashlib.sha256(vsix.read_bytes()).hexdigest(),
        'verifiedBuildFiles': len(built_files),
        'verifiedPublicAssets': len(assets),
        'features': ['rewards', 'livingHq', 'hqCinema', 'agentTaskBoards', 'documentedNavigation', 'dragonball', 'optionalSteps', 'pair', 'hqContextTransfer', 'copilotNative', 'nativePermissionModes', 'stepConversation', 'recursiveSubplans', 'subplanErgonomics', 'humanPrompts', 'scopedPermissions'],
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    version = json.loads((root / 'package.json').read_text())['version']
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('vsix', nargs='?', type=Path, default=root / 'releases' / f'feature-studio-{version}.vsix')
    parser.add_argument('--extract', type=Path)
    parser.add_argument('--match-build', action='store_true', help='Also compare every file with the local build')
    args = parser.parse_args()
    verify(args.vsix.resolve(), root, args.extract, args.match_build)
