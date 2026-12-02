#!/usr/bin/env python3
"""Run a production Django command without shell-sourcing the secrets file."""
import os
from pathlib import Path
import shlex
import sys

root = Path('/opt/barakuda/current/backend')
for line in Path('/etc/barakuda.env').read_text().splitlines():
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    key, value = line.split('=', 1)
    parts = shlex.split(value, comments=False)
    if len(parts) != 1 or not key.replace('_', '').isalnum():
        raise SystemExit('Invalid production environment entry.')
    os.environ[key] = parts[0]
os.chdir(root)
os.execv(sys.executable, [sys.executable, str(root / 'manage.py'), *sys.argv[1:]])
