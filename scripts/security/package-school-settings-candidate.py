"""Verify the entire isolated source tree and emit a deterministic source archive.

No deployment, environment loading, database connection or dependency traversal.
"""
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile

spec = importlib.util.spec_from_file_location('candidate', Path(__file__).with_name('prepare-school-settings-candidate.py'))
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)
MANIFEST = 'school-settings-candidate-manifest.json'
GENERATED = {'next-env.d.ts', 'tsconfig.tsbuildinfo'}
LOCAL_DIRECTORIES = {'.next', 'node_modules'}


def digest(content):
    return hashlib.sha256(content).hexdigest()


def safe_name(name):
    path = PurePosixPath(name)
    if not name or path.is_absolute() or '..' in path.parts or str(path) != name:
        raise ValueError('Unsafe source path: ' + name)
    if any(part == '.env' or part.startswith('.env.') for part in path.parts):
        raise ValueError('Environment file is not allowed: ' + name)
    return name


def verify_tree(root, expected):
    """Return immutable bytes only after validating baseline + selected source."""
    for name, content in expected.items():
        safe_name(name)
        path = root / name
        if path.is_symlink() or not path.is_file() or path.read_bytes() != content:
            raise ValueError('Source does not match the bounded candidate: ' + name)
    def walk(directory):
        for path in directory.iterdir():
            name = path.relative_to(root).as_posix()
            safe_name(name)
            if name in LOCAL_DIRECTORIES:
                if not path.is_dir():
                    raise ValueError('Invalid local infrastructure: ' + name)
                continue
            if path.is_symlink():
                raise ValueError('Unexpected source symlink: ' + name)
            if path.is_dir():
                walk(path)
            elif name not in expected and name not in GENERATED:
                raise ValueError('Unexpected source file: ' + name)
    walk(root)
    return expected


def verified_source(root):
    raw_manifest = (root / MANIFEST).read_bytes()
    manifest = json.loads(raw_manifest)
    if manifest.get('kind') != 'local-full-school-settings-candidate' or manifest.get('baseline') != candidate.BASELINE:
        raise ValueError('Unexpected candidate baseline or kind')
    if manifest.get('deploymentAuthorized') is not False or manifest.get('productionWrites') is not False or manifest.get('installSql') != [] or manifest.get('featureChanges') != []:
        raise ValueError('This packager cannot grant release, write, SQL or flag approval')
    selections = candidate.selections()
    recorded = manifest['applicationSelections']
    if len(recorded) != len(selections) or {row['path']: row['sha256'] for row in recorded} != {name: digest(data) for name, data in selections.items()}:
        raise ValueError('Manifest does not match the current reviewed selections')
    baseline = subprocess.check_output(['git', '-C', str(candidate.ROOT), 'archive', candidate.BASELINE])
    source, modes = {}, {}
    with tarfile.open(fileobj=io.BytesIO(baseline)) as archive:
        for member in archive.getmembers():
            if member.isdir():
                continue
            safe_name(member.name)
            if not member.isfile():
                raise ValueError('Unsupported baseline entry: ' + member.name)
            source[member.name] = archive.extractfile(member).read()
            modes[member.name] = member.mode
    source.update(selections)
    source[MANIFEST] = raw_manifest
    return verify_tree(root, source), modes


def archive_bytes(source, modes):
    output = io.BytesIO()
    with gzip.GzipFile(fileobj=output, mode='wb', filename='', mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w', format=tarfile.USTAR_FORMAT) as archive:
            for name, content in sorted(source.items()):
                safe_name(name)
                member = tarfile.TarInfo(name)
                member.size = len(content)
                member.mode = 0o755 if modes.get(name, 0) & 0o111 else 0o644
                member.mtime = 0
                archive.addfile(member, io.BytesIO(content))
    return output.getvalue()


def main():
    if len(sys.argv) != 3:
        raise ValueError('Usage: package-school-settings-candidate.py CANDIDATE NEW_ARCHIVE.tar.gz')
    root, destination = (Path(arg).resolve() for arg in sys.argv[1:])
    if root == candidate.ROOT or candidate.ROOT in root.parents:
        raise ValueError('Use the isolated candidate, not the working checkout')
    if root == destination or root in destination.parents or candidate.ROOT in destination.parents:
        raise ValueError('Archive must be outside the candidate and working checkout')
    source, modes = verified_source(root)
    content = archive_bytes(source, modes)
    with destination.open('xb') as output:
        output.write(content)
    print(json.dumps({
        'archive': str(destination), 'sha256': digest(content), 'bytes': len(content),
        'sourceFiles': len(source), 'applicationSelections': len(candidate.selections()),
        'manifestSha256': digest(source[MANIFEST]), 'baseline': candidate.BASELINE,
        'omitted': ['node_modules', '.next', 'next-env.d.ts', 'tsconfig.tsbuildinfo'],
        'productionWrites': False, 'deploymentAuthorized': False,
    }, indent=2))


if __name__ == '__main__':
    main()