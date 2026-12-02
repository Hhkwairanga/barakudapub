#!/usr/bin/env python3
"""Isolated, loopback-only local setup/test/run entry point (macOS/Linux)."""
import argparse
import fcntl
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / '.local-test'
PYTHON = STATE / 'venv/bin/python'
FRONTEND = ROOT / 'frontend'
BACKEND = ROOT / 'backend'


def run(args, *, cwd=ROOT, env=None):
    subprocess.run([str(arg) for arg in args], cwd=cwd, env=env, check=True)


def environment():
    # Do not execute .env as shell code or inherit production app configuration.
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(('DJANGO_', 'PUB_', 'VITE_', 'PYTHON'))
           and key not in {'SQLITE_NAME', 'MEDIA_DIR', 'CORS_ALLOWED_ORIGINS', 'ORDER_THROTTLE'}}
    secret_path = STATE / 'secret-key'
    if not secret_path.exists():
        fd = os.open(secret_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w') as file:
            file.write(secrets.token_urlsafe(64))
    if secret_path.is_symlink() or not secret_path.is_file():
        raise RuntimeError('Refusing an unsafe secret-key path.')
    secret_path.chmod(0o600)
    secret = secret_path.read_text().strip()
    if len(secret) < 50:
        raise RuntimeError('The local secret is invalid; restore a strong secret before running.')
    env.update(DJANGO_SETTINGS_MODULE='local_settings', DJANGO_SECRET_KEY=secret,
               DJANGO_DEBUG='0', DJANGO_ALLOWED_HOSTS='127.0.0.1,localhost,testserver',
               SQLITE_NAME=str(STATE / 'db.sqlite3'), MEDIA_DIR=str(STATE / 'media'),
               CORS_ALLOWED_ORIGINS='http://127.0.0.1:5173,http://localhost:5173',
               PUB_VAT_RATE='7.5', PUB_CURRENCY='NGN', PUB_MAX_THUMBNAIL_BYTES='5242880',
               ORDER_THROTTLE='30/hour', PYTHONPATH=str(ROOT / 'scripts'),
               PYTHONNOUSERSITE='1', PYTHONDONTWRITEBYTECODE='1')
    return env


def manage(*args, env):
    run([PYTHON, 'manage.py', *args], cwd=BACKEND, env=env)


def require_setup():
    if not PYTHON.is_file() or not (FRONTEND / 'node_modules/.bin/vite').exists():
        raise RuntimeError('Run ./scripts/dev.sh setup first.')


def port_available(port):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(('127.0.0.1', port))
        except OSError:
            raise RuntimeError(f'Port {port} is already in use. Stop its owner and retry; no process was killed.')


def serve(env):
    for port in (8000, 5173):
        port_available(port)
    children = []
    def interrupted(signum, frame):
        raise KeyboardInterrupt
    old_handler = signal.signal(signal.SIGTERM, interrupted)
    try:
        children.append(subprocess.Popen([str(PYTHON), 'manage.py', 'runserver',
                                          '127.0.0.1:8000', '--noreload'],
                                         cwd=BACKEND, env=env, start_new_session=True))
        children.append(subprocess.Popen(['npm', 'run', 'dev', '--', '--host', '127.0.0.1', '--strictPort'],
                                         cwd=FRONTEND, env=env, start_new_session=True))
        print('\nLocal menu: http://127.0.0.1:5173\nStaff: http://127.0.0.1:5173/staff/login\n'
              'Loopback-only test data. Ctrl+C stops both services.\n', flush=True)
        while all(child.poll() is None for child in children):
            time.sleep(0.3)
        raise RuntimeError('A service exited; both local services have been stopped.')
    except KeyboardInterrupt:
        print('\nStopping local services.', flush=True)
    finally:
        for child in children:
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        for child in children:
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()
        signal.signal(signal.SIGTERM, old_handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['setup', 'check', 'run', 'admin'])
    args = parser.parse_args()
    if sys.version_info < (3, 12):
        parser.error('Python 3.12+ is required.')
    if os.geteuid() == 0:
        parser.error('Run as your normal user, not root or sudo.')
    if not shutil.which('node') or not shutil.which('npm'):
        parser.error('Install Node.js 20.19+ and npm first.')
    version = subprocess.check_output(['node', '-p', 'process.versions.node'], text=True).strip()
    major, minor, *_ = map(int, version.split('.'))
    if major < 20 or (major == 20 and minor < 19):
        parser.error('Node.js 20.19+ is required.')
    os.umask(0o077)
    if STATE.is_symlink():
        parser.error('Refusing a symlink at .local-test.')
    STATE.mkdir(mode=0o700, exist_ok=True)
    STATE.chmod(0o700)
    with open(STATE / 'runner.lock', 'a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error('Another local runner is active. Stop it before running this command.')
        env = environment()
        if args.command == 'setup':
            if not PYTHON.exists():
                run([sys.executable, '-m', 'venv', STATE / 'venv'])
            run([PYTHON, '-m', 'pip', '--isolated', 'install', '--index-url', 'https://pypi.org/simple',
                 '-r', BACKEND / 'requirements.txt'], env=env)
            run(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=FRONTEND, env=env)
            manage('migrate', '--noinput', env=env)
            manage('seed_menu', '--with-inventory', env=env)
            print('Setup complete. Create staff access with ./scripts/dev.sh admin (password entered privately).')
        else:
            require_setup()
            if args.command == 'check':
                run([PYTHON, '-m', 'unittest', 'discover', '-s', ROOT / 'scripts/tests', '-v'], env=env)
                manage('check', env=env)
                manage('makemigrations', '--check', '--dry-run', env=env)
                manage('test', env=env)
                run(['npm', 'test', '--', '--maxWorkers=2'], cwd=FRONTEND, env=env)
                run(['npm', 'run', 'build'], cwd=FRONTEND, env=env)
            elif args.command == 'admin':
                manage('createsuperuser', env=env)
            else:
                if not (STATE / 'db.sqlite3').exists():
                    raise RuntimeError('Run setup to initialize the isolated local database.')
                manage('check', env=env)
                manage('migrate', '--check', env=env)
                serve(env)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError) as error:
        print(f'Error: {error}', file=sys.stderr)
        sys.exit(1)
