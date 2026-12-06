"""Prepare a read-only visual source review; no deployment, credentials or database calls."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
BASELINE = '96d395e1c7eaaa85390da3ce8abc1dd6ee2f0b57'
BACKUP = Path('/private/tmp/odeon-school-backup-candidate-20261128-v3')


def selections():
    manifest = json.loads((BACKUP / 'school-backup-candidate-manifest.json').read_text())
    if manifest['baseline'] != BASELINE or len(manifest['applicationSelections']) != 5:
        raise ValueError('Approved backup source changed')
    files = {}
    for item in manifest['applicationSelections']:
        content = (BACKUP / item['path']).read_bytes()
        if hashlib.sha256(content).hexdigest() != item['sha256']:
            raise ValueError('Approved backup file changed: ' + item['path'])
        files[item['path']] = content
    for path in ['lib/browser-school-review.ts', 'components/calendar/BrowserSchoolChoicesReview.tsx', 'components/calendar/browser-school-choices-review.module.css']:
        files[path] = (ROOT / path).read_bytes()
    files['app/odeon-demo/school-setup/page.tsx'] = b"""import BrowserSchoolChoicesReview from '@/components/calendar/BrowserSchoolChoicesReview'

export const metadata = { title: 'Odeon \\u00b7 School settings', robots: { index: false, follow: false } }

// Read-only source review. No connected host, account initialization or feature changes.
export default function Page() { return <BrowserSchoolChoicesReview /> }
"""
    return files


def main():
    if len(sys.argv) != 2:
        raise ValueError('Usage: prepare-school-review-candidate.py NEW_DIRECTORY')
    destination = Path(sys.argv[1]).resolve()
    if destination.exists() or destination == ROOT or ROOT in destination.parents:
        raise ValueError('Use a new directory outside the checkout')
    files = selections()
    archive = subprocess.check_output(['git', '-C', str(ROOT), 'archive', BASELINE])
    destination.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(archive)) as bundle:
        for member in bundle.getmembers():
            if destination not in (destination / member.name).resolve().parents or member.issym() or member.islnk():
                raise ValueError('Unsafe archive entry')
        bundle.extractall(destination)
    for relative, content in files.items():
        path = destination / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    manifest = {
        'kind': 'local-read-only-school-choice-review', 'baseline': BASELINE,
        'retainsApprovedBackupSelections': 5,
        'applicationSelections': [{'path': path, 'sha256': hashlib.sha256(content).hexdigest()} for path, content in sorted(files.items())],
        'scope': 'Existing protected school route shows browser choices only; no account load/save or transfer.',
        'ownerPath': '/odeon-demo/school-setup?section=services',
        'deploymentAuthorized': False, 'productionWrites': False,
        'installSql': [], 'featureChanges': [],
        'recoveryDeployment': 'dpl_63Bb4hPyZXB1SurfV6KStJcZCKEL',
        'excluded': ['Connected editor', 'account gateway', 'source transfer', 'teacher mapping', 'enrollment', 'scheduling', 'charging'],
        'remaining': ['Artifact type/lint/bundle verification', 'Separate deployment approval', 'Owner review on original signed-in origin'],
    }
    target = destination / 'school-review-candidate-manifest.json'
    target.write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({'directory': str(destination), 'applicationSelections': len(files), 'manifestSha256': hashlib.sha256(target.read_bytes()).hexdigest()}))


if __name__ == '__main__':
    main()