"""PostgreSQL test settings for CI only; never used by the app service."""
from .production import *  # noqa: F403,F401
SECURE_SSL_REDIRECT = False
ALLOWED_HOSTS = ['testserver', 'localhost']
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
