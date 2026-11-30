"""Assemble the bounded school-settings release candidate from main plus an explicit overlay.

No deployment, environment loading, database connection or customer data access.
The output directory is an inspectable source tree; the manifest records the exact
files and hashes. It does not grant release, migration or write approval.
"""
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
BASELINE = '96d395e1c7eaaa85390da3ce8abc1dd6ee2f0b57'
MANIFEST = 'school-settings-release-manifest.json'
GENERATED = {'next-env.d.ts', 'tsconfig.tsbuildinfo'}
LOCAL_DIRECTORIES = {'.next', 'node_modules'}

SETUP = 'beta-source/app/content-studio-prototype/school-setup/'
OVERLAY = [
    'app/api/academy/workspace/route.ts',
    'beta-source/app/odeon-demo/DemoWorkspace.tsx',
    SETUP + 'SchoolSetup.tsx',
    SETUP + 'ServiceEditor.tsx',
    SETUP + 'CurriculumSection.tsx',
    SETUP + 'DiscountsPanel.tsx',
    SETUP + 'DiscountPolicyPanel.tsx',
    SETUP + 'AgreementsPanel.tsx',
    SETUP + 'setup-content.ts',
    SETUP + 'teacher-editor.module.css',
    'beta-source/lib/academy-workspace-storage.ts',
    'beta-source/lib/academy-workspace-writer.ts',
    'beta-source/lib/academy-workspace-projection.ts',
    'beta-source/lib/academy-workspace-initialization.ts',
    'beta-source/lib/academy-catalogue-settings.ts',
    'lib/use-school-navigation-guard.ts',
    'lib/school-navigation.ts',
    'components/layout/LogoutButton.tsx',
]
SQL = ['supabase/migrations/202611280003_operational_workspace_safe_settings.sql']

# Present only so the offline checks can prove these are *not* installable here.
# Never install them: 001 refuses this schema and 002 is superseded by 003.
SQL_NOT_TO_INSTALL = [
    'supabase/migrations/202611280001_academy_workspace_settings_authority.sql',
    'supabase/migrations/202611280002_operational_workspace_settings_authority.sql',
]

# Reviewed checks that travel with the candidate so its evidence can be reproduced
# against exactly these application files. They are never deployed.
VERIFICATION = [
    'scripts/security/synthetic-harness.cjs',
    'scripts/security/academy-workspace-storage.test.cjs',
    'scripts/security/academy-workspace-writer.test.cjs',
    'scripts/security/academy-workspace-projection.test.cjs',
    'scripts/security/academy-workspace-initialization.test.cjs',
    'scripts/security/academy-catalogue-settings.test.cjs',
    'scripts/security/check-original-school-account-browser.cjs',
    'scripts/security/check-original-school-persistence-browser.cjs',
    'scripts/security/check-school-save-failures-browser.cjs',
    'scripts/security/fixtures/academy-workspace-safe-settings.cjs',
    'scripts/security/fixtures/academy-workspace-owner-settings.cjs',
    'scripts/security/fixtures/academy-workspace-operational-authority.sql',
]

# Kept out of this settings unit: the unfinished native-schedule/Calendar integration
# that the working tree wires into the shared shell. Removing these call sites keeps
# the original editor's pre-existing behaviour instead of promoting Calendar WIP.
EXCLUDED_EDITS = [
    ('beta-source/app/odeon-demo/DemoWorkspace.tsx',
     "import { loadNativeSchedule, nativeScheduleSnapshot, projectNativeSchedule, saveNativeRecurringSchedule } from '@/beta-source/lib/academy-native-schedule'\n",
     ''),
    ('beta-source/app/odeon-demo/DemoWorkspace.tsx',
     "          // Account snapshots carry presentation/billing context, not authority to\n"
     "          // replace native occurrences. Refresh before exposing any editor.\n"
     "          let nativeData = projection.state.snapshot.data\n"
     "          for (const student of accountOnboarding || process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR !== 'true' ? [] : nativeData.students) for (const enrollment of student.enrollments) {\n"
     "            nativeData = projectNativeSchedule(nativeData, await loadNativeSchedule(tenant, enrollment.id))\n"
     "          }\n"
     "          if (cancelled) return\n",
     ''),
    ('beta-source/app/odeon-demo/DemoWorkspace.tsx',
     "            prepareState: current => projection.persist({ ...current, snapshot: {\n"
     "              ...current.snapshot,\n"
     "              data: nativeScheduleSnapshot(initial.snapshot.data, current.snapshot.data),\n"
     "            } }),\n",
     '            prepareState: projection.persist,\n'),
    ('beta-source/app/odeon-demo/DemoWorkspace.tsx',
     '          setSnapshot({ ...projection.state.snapshot, data: nativeData })\n',
     '          setSnapshot(projection.state.snapshot)\n'),
    ('beta-source/app/odeon-demo/DemoWorkspace.tsx',
     " onSaveRecurringSchedule={tenant ? change => saveNativeRecurringSchedule(tenant, snapshot.data, change) : undefined}",
     ''),
    # The working-tree teacher editor adds Staff duty/availability props and scheduling
    # handoffs. Keep the settings editor's existing teacher fields instead.
    (SETUP + 'SchoolSetup.tsx', 'showAvailability={false} showAdminDuties={false} ', ''),
]



def digest(content):
    return hashlib.sha256(content).hexdigest()


def safe_name(name):
    path = PurePosixPath(name)
    if not name or path.is_absolute() or '..' in path.parts or str(path) != name:
        raise ValueError('Unsafe source path: ' + name)
    if any(part == '.env' or part.startswith('.env.') for part in path.parts):
        raise ValueError('Environment file is not allowed: ' + name)
    return name


def head():
    value = subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip()
    if value != BASELINE:
        raise ValueError('Working checkout moved off the recorded baseline: ' + value)
    return value


def overlays():
    files = {}
    for relative in OVERLAY + SQL + SQL_NOT_TO_INSTALL + VERIFICATION:
        path = ROOT / relative
        if path.is_symlink() or not path.is_file():
            raise ValueError('Missing overlay file: ' + relative)
        files[safe_name(relative)] = path.read_bytes()
    for relative, old, new in EXCLUDED_EDITS:
        text = files[relative].decode()
        if text.count(old) != 1:
            raise ValueError('Excluded-edit boundary changed in ' + relative)
        files[relative] = text.replace(old, new, 1).encode()
    return files



def build(destination):
    destination.mkdir(parents=True)
    archive = subprocess.check_output(['git', '-C', str(ROOT), 'archive', BASELINE])
    with tarfile.open(fileobj=io.BytesIO(archive)) as bundle:
        for member in bundle.getmembers():
            if not member.isfile():
                continue
            safe_name(member.name)
            target = (destination / member.name).resolve()
            if destination not in target.parents:
                raise ValueError('Unsafe archive entry: ' + member.name)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(bundle.extractfile(member).read())
    files = overlays()
    for name, content in files.items():
        path = destination / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    manifest = {
        'kind': 'local-school-settings-release-candidate',
        'baseline': BASELINE,
        'application': [{'path': name, 'sha256': digest(content)} for name, content in sorted(files.items()) if name not in SQL and name not in SQL_NOT_TO_INSTALL and name not in VERIFICATION],
        'sqlNotToInstall': [{'path': name, 'sha256': digest(content)} for name, content in sorted(files.items()) if name in SQL_NOT_TO_INSTALL],
        'verification': [{'path': name, 'sha256': digest(content)} for name, content in sorted(files.items()) if name in VERIFICATION],
        'sqlInputs': [{'path': name, 'sha256': digest(content)} for name, content in sorted(files.items()) if name in SQL],
        'excluded': [
            'Staff duty/qualification and administrative-time HTTP roots',
            'Calendar correction, pupil-review and operational calendar UI',
            'Contacts, subscription and enrollment changes in the working tree',
            'Replacement onboarding/transfer/review screens',
            'Migrations 001, 002 and every completed/retained migration',
        ],
        'deploymentAuthorized': False,
        'productionWrites': False,
        'installedSql': [],
        'remaining': [
            'Enforced read-only hosted compatibility compare',
            'Explicit release, migration and write-pause approval',
            'Signed-in save, leave and reopen acceptance on the named school account',
        ],
    }
    target = destination / MANIFEST
    target.write_text(json.dumps(manifest, indent=2) + '\n')
    return manifest, target


def verify(root):
    manifest = json.loads((root / MANIFEST).read_text())
    if manifest.get('kind') != 'local-school-settings-release-candidate' or manifest.get('baseline') != BASELINE:
        raise ValueError('Unexpected candidate kind or baseline')
    if manifest.get('deploymentAuthorized') is not False or manifest.get('productionWrites') is not False or manifest.get('installedSql') != []:
        raise ValueError('This packager cannot grant release or write approval')
    files = overlays()
    for row in manifest['application'] + manifest['verification'] + manifest['sqlInputs']:
        if files.get(row['path']) is None or digest(files[row['path']]) != row['sha256']:
            raise ValueError('Overlay changed after packaging: ' + row['path'])
    baseline = subprocess.check_output(['git', '-C', str(ROOT), 'archive', BASELINE])
    source = {}
    with tarfile.open(fileobj=io.BytesIO(baseline)) as bundle:
        for member in bundle.getmembers():
            if not member.isfile():
                continue
            source[member.name] = bundle.extractfile(member).read()
    source.update(files)
    for path in root.rglob('*'):
        name = path.relative_to(root).as_posix()
        if name.split('/')[0] in LOCAL_DIRECTORIES or name in GENERATED:
            continue
        if path.is_symlink():
            raise ValueError('Unexpected symlink: ' + name)
        if path.is_file() and name not in source and name != MANIFEST:
            raise ValueError('Unexpected source file: ' + name)
    for name, content in source.items():
        written = root / name
        if not written.is_file() or written.read_bytes() != content:
            raise ValueError('Baseline file diverged: ' + name)
    return manifest


def main():
    if len(sys.argv) == 3 and sys.argv[1] == '--verify':
        root = Path(sys.argv[2]).resolve()
        manifest = verify(root)
        print(json.dumps({'verified': str(root), 'application': len(manifest['application']),
                          'sqlInputs': len(manifest['sqlInputs']), 'manifestSha256': digest((root / MANIFEST).read_bytes())}))
        return
    if len(sys.argv) != 2:
        raise ValueError('Usage: package-school-settings-release.py NEW_DIRECTORY | --verify DIRECTORY')
    head()
    destination = Path(sys.argv[1]).resolve()
    if destination.exists() or destination == ROOT or ROOT in destination.parents:
        raise ValueError('Use a new directory outside the checkout')
    manifest, target = build(destination)
    print(json.dumps({'directory': str(destination), 'application': len(manifest['application']),
                      'sqlInputs': len(manifest['sqlInputs']), 'manifestSha256': digest(target.read_bytes())}))


if __name__ == '__main__':
    main()
