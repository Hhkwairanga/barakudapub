import importlib.util
import os
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('runner', Path(__file__).resolve().parents[1] / 'dev.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class RunnerGuards(unittest.TestCase):
    def test_isolation_and_secret_reuse(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(runner, 'STATE', Path(folder)), patch.dict(os.environ, {
            'DJANGO_SECRET_KEY': 'production-value', 'DJANGO_DEBUG': '1',
            'SQLITE_NAME': '/production/db.sqlite3', 'MEDIA_DIR': '/production/media',
            'CORS_ALLOWED_ORIGINS': 'https://example.com', 'VITE_SECRET': 'must-not-inherit',
        }):
            env = runner.environment()
            self.assertNotEqual(env['DJANGO_SECRET_KEY'], 'production-value')
            self.assertEqual(env['DJANGO_DEBUG'], '0')
            self.assertEqual(env['SQLITE_NAME'], str(Path(folder) / 'db.sqlite3'))
            self.assertEqual(env['MEDIA_DIR'], str(Path(folder) / 'media'))
            self.assertNotIn('VITE_SECRET', env)
            self.assertEqual(env['DJANGO_SECRET_KEY'], runner.environment()['DJANGO_SECRET_KEY'])
            self.assertEqual((Path(folder) / 'secret-key').stat().st_mode & 0o777, 0o600)

    def test_secret_symlink_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(runner, 'STATE', Path(folder)):
            target = Path(folder) / 'other'
            target.write_text('x' * 64)
            (Path(folder) / 'secret-key').symlink_to(target)
            with self.assertRaises(RuntimeError):
                runner.environment()
            self.assertEqual(target.read_text(), 'x' * 64)

    def test_weak_secret_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(runner, 'STATE', Path(folder)):
            (Path(folder) / 'secret-key').write_text('weak')
            with self.assertRaises(RuntimeError):
                runner.environment()

    def test_occupied_port_is_rejected_without_stopping_owner(self):
        with socket.socket() as owner:
            owner.bind(('127.0.0.1', 0))
            owner.listen(1)
            port = owner.getsockname()[1]
            with self.assertRaises(RuntimeError):
                runner.port_available(port)
            self.assertEqual(owner.getsockname()[1], port)
