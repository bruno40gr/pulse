import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('package', Path(__file__).with_name('package-school-settings-candidate.py'))
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)


class SchoolSettingsPackageTests(unittest.TestCase):
    def test_entire_baseline_is_checked_not_only_selections(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'baseline.ts').write_bytes(b'baseline')
            (root / 'selected.ts').write_bytes(b'selected')
            expected = {'baseline.ts': b'baseline', 'selected.ts': b'selected'}
            self.assertEqual(package.verify_tree(root, expected), expected)
            (root / 'baseline.ts').write_bytes(b'unrelated edits')
            with self.assertRaisesRegex(ValueError, 'baseline.ts'):
                package.verify_tree(root, expected)

    def test_missing_extra_and_environment_files_are_rejected(self):
        for unexpected in ['unreviewed.ts', '.env.local', 'nested/.env.production']:
            with self.subTest(unexpected=unexpected), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                path = root / unexpected
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(b'not allowed')
                with self.assertRaises(ValueError):
                    package.verify_tree(root, {})
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                package.verify_tree(Path(directory), {'missing.ts': b'missing'})

    def test_source_symlinks_rejected_dependencies_not_traversed(self):
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as dependencies:
            root = Path(directory)
            (Path(dependencies) / '.env.local').write_text('never read')
            (root / 'node_modules').symlink_to(dependencies, target_is_directory=True)
            (root / '.next').mkdir()
            (root / '.next' / 'cache').write_bytes(b'not source')
            self.assertEqual(package.verify_tree(root, {}), {})
            (root / 'source.ts').symlink_to(Path(dependencies) / '.env.local')
            with self.assertRaisesRegex(ValueError, 'symlink'):
                package.verify_tree(root, {})

    def test_archive_is_deterministic_and_contains_only_explicit_bytes(self):
        source = {'z.ts': b'z', 'bin/run': b'run', 'a.ts': b'a'}
        modes = {'bin/run': 0o755}
        first = package.archive_bytes(source, modes)
        self.assertEqual(first, package.archive_bytes(dict(reversed(list(source.items()))), modes))
        with tarfile.open(fileobj=io.BytesIO(first)) as archive:
            self.assertEqual(archive.getnames(), sorted(source))
            for member in archive.getmembers():
                self.assertEqual(archive.extractfile(member).read(), source[member.name])
                self.assertEqual(member.mtime, 0)
                self.assertEqual(member.mode, 0o755 if member.name == 'bin/run' else 0o644)

    def test_unsafe_paths_are_rejected(self):
        for name in ['', '/absolute', '../escape', 'nested/../escape', 'a//b', '.env', 'nested/.env.local']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                package.safe_name(name)


if __name__ == '__main__':
    unittest.main()