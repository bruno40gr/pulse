"""Prepare ODE-5's backup-only application candidate; never deploy or read secrets."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
BASELINE = '96d395e'


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Backup candidate boundary changed: ' + old[:100])
    return text.replace(old, new, 1)


def baseline(path):
    return subprocess.check_output(['git', '-C', str(ROOT), 'show', BASELINE + ':' + path]).decode()


def selections():
    editor_path = 'beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx'
    editor = baseline(editor_path)
    editor = replace_once(editor, "import styles from './school-setup.module.css'",
        "import { schoolCatalogueBackup, type CatalogueSource } from '@/lib/school-catalogue-backup'\nimport styles from './school-setup.module.css'")
    editor = replace_once(editor, 'configuredData, onConfiguredChange, configuredDiscounts,',
        'configuredData, onConfiguredChange, catalogueSource, configuredDiscounts,')
    editor = replace_once(editor, '}: { bookingContext?: BookingContext;',
        '}: { catalogueSource?: () => CatalogueSource; bookingContext?: BookingContext;')
    current = (ROOT / editor_path).read_text()
    download = current[current.index('  function downloadCatalogue() {'):current.index('  function navigate(next: string) {')]
    # The browser-only overlay has no connected account draft host. Keep its
    # reviewed download implementation independent of that host's new guard.
    download = replace_once(download, "    if (catalogueDownloadBlocked) { setError('Save your changes to the school account before downloading the catalogue backup. If saving could not be confirmed, download a recovery copy of your changes instead.'); return }\n", '')
    if not download or 'function downloadCatalogue' not in download:
        raise ValueError('Missing reviewed download implementation')
    editor = replace_once(editor, '  function navigate(next: string) {', download + '  function navigate(next: string) {')
    editor = replace_once(editor, '<div className={styles.actions}>{actions}</div></header>',
        '<div className={styles.actions}>{view === \'services\' && <Button variant="secondary" disabled={dirty || curriculumDirty} onClick={downloadCatalogue}>Download catalogue backup</Button>}{actions}</div></header>')
    editor = replace_once(editor, '        {notice && <p role="status" className={styles.notice}>{notice}</p>}',
        '        {error && !editor && <p role="alert" className={styles.error}>{error}</p>}\n        {notice && <p role="status" className={styles.notice}>{notice}</p>}')

    host_path = 'beta-source/app/odeon-demo/DemoWorkspace.tsx'
    host = baseline(host_path)
    host = replace_once(host, "import { Notice } from '@/components/ui/Notice'",
        "import { Notice } from '@/components/ui/Notice'\nimport { readBrowserCatalogueSource } from '@/lib/school-catalogue-backup'")
    host = replace_once(host, 'loadLocalAcademyWorkspace(localStorage, sessionStorage)',
        'loadLocalAcademyWorkspace(localStorage, sessionStorage, onboarding)')
    host = replace_once(host, "            if (!parsed.snapshot.data.demoSchool) throw new Error('Live records cannot be loaded into the sample school.')",
        """            if (!parsed.snapshot.data.demoSchool) throw new Error('Live records cannot be loaded into the sample school.')
            if (onboarding) {
              if (cancelled) return
              savedState.current = JSON.stringify({ snapshot: parsed.snapshot, setup: parsed.setup })
              setSnapshot(parsed.snapshot)
              setSetup(parsed.setup)
              setReady(true)
              return
            }""")
    host = replace_once(host, '  }, [tenant, liveStaff])\n  useEffect(() => {',
        '  }, [tenant, liveStaff, onboarding])\n  useEffect(() => {')
    host = replace_once(host, "      try { saveLocalAcademyWorkspace(localStorage, state); setSaveStatus('') }",
        "      if (onboarding && JSON.stringify(state) === savedState.current) return\n      try { saveLocalAcademyWorkspace(localStorage, state); savedState.current = JSON.stringify(state); setSaveStatus('') }")
    host = replace_once(host, '  }, [snapshot, setup, ready, tenant, liveStaff])',
        '  }, [snapshot, setup, ready, tenant, liveStaff, onboarding])')
    host = replace_once(host, '  const onSetup = useCallback((data: Record<string, SetupRecord[]>) => setSetup(data), [])',
        """  const onSetup = useCallback((data: Record<string, SetupRecord[]>) => setSetup(current => {
    const keys = new Set([...Object.keys(current), ...Object.keys(data)])
    return [...keys].every(key => JSON.stringify(current[key] || []) === JSON.stringify(data[key] || [])) ? current : data
  }), [])""")
    host = replace_once(host, '  if (onboarding || screen === \'setup\') return <>{storageError && <Notice variant="error">{storageError}</Notice>}<SchoolSetup emailTemplates=',
        "  if ((onboarding || screen === 'setup') && storageError) return <Notice variant=\"error\">{storageError} Saved browser data has not been replaced. Keep this page open and review the saved workspace before retrying.</Notice>\n  if (onboarding || screen === 'setup') return <><SchoolSetup catalogueSource={() => { if (!tenant) return readBrowserCatalogueSource(localStorage, sessionStorage); if (!savedState.current) throw new Error('Saved school catalogue is not available.'); return { kind: 'school-account', setup: (JSON.parse(savedState.current) as AcademyWorkspaceState).setup } }} emailTemplates=")

    return {editor_path: editor, host_path: host, **{
        path: (ROOT / path).read_text() for path in [
            'beta-source/lib/academy-workspace-storage.ts',
            'lib/school-catalogue-backup.ts', 'lib/school-catalogue-settings.ts',
        ]}}


def main():
    if len(sys.argv) != 2:
        raise ValueError('Usage: prepare-school-backup-candidate.py NEW_DIRECTORY')
    destination = Path(sys.argv[1]).resolve()
    if destination.exists() or destination == ROOT or ROOT in destination.parents:
        raise ValueError('Use a new directory outside the working checkout')
    files = selections()
    archive = subprocess.check_output(['git', '-C', str(ROOT), 'archive', BASELINE])
    destination.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(archive)) as bundle:
        for member in bundle.getmembers():
            resolved = (destination / member.name).resolve()
            if destination not in resolved.parents or member.issym() or member.islnk():
                raise ValueError('Archive contains an unsafe path or link')
        bundle.extractall(destination)
    for relative, content in files.items():
        path = destination / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    evidence = ['synthetic-harness.cjs', 'school-catalogue-backup.test.cjs',
        'school-catalogue-settings.test.cjs', 'academy-workspace-storage.test.cjs',
        'check-school-catalogue-backup-browser.cjs']
    for name in evidence:
        path = 'scripts/security/' + name
        (destination / path).write_text((ROOT / path).read_text())
    manifest = {
        'kind': 'local-school-backup-only-candidate',
        'baseline': subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', BASELINE]).decode().strip(),
        'baselineIsCurrentProductionVerified': False,
        'applicationSelections': [{ 'path': path, 'sha256': hashlib.sha256(content.encode()).hexdigest() }
            for path, content in sorted(files.items())],
        'installSql': [], 'featureChanges': [], 'deploymentAuthorized': False,
        'productionWrites': False,
        'ownerPath': '/odeon-demo/school-setup?section=services',
        'scope': 'Read-only catalogue download and preserve original saved browser setup on opening; no account transfer or scheduling release.',
        'excluded': ['connected school settings enablement', 'Bands', 'calendar changes',
            'enrollment', 'billing', 'imports', 'source switching', 'schema changes'],
        'remaining': ['Current production baseline/access verification',
            'Exact artifact validation', 'Separate deployment approval',
            'Owner actual-browser download and source review (ODE-15)'],
    }
    target = destination / 'school-backup-candidate-manifest.json'
    target.write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({'directory': str(destination), 'applicationSelections': len(files),
        'manifestSha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'productionWrites': False}))


if __name__ == '__main__':
    main()