"""Fail-closed settings for the HTTPS reverse-proxy deployment."""
import os
from django.core.exceptions import ImproperlyConfigured
from .settings import *  # noqa: F403,F401


def required(name):
    value = os.environ.get(name, '').strip()
    if not value or value.startswith('REPLACE_'):
        raise ImproperlyConfigured(f'{name} is required in production.')
    return value


DEBUG = False
SECRET_KEY = required('DJANGO_SECRET_KEY')
if len(SECRET_KEY) < 50 or len(set(SECRET_KEY)) < 5 or SECRET_KEY.startswith('dev-'):
    raise ImproperlyConfigured('Use a random DJANGO_SECRET_KEY of at least 50 characters.')
ALLOWED_HOSTS = [h.strip() for h in required('DJANGO_ALLOWED_HOSTS').split(',')]
if any(not h or '*' in h or '://' in h or '/' in h for h in ALLOWED_HOSTS):
    raise ImproperlyConfigured('DJANGO_ALLOWED_HOSTS must list exact hostnames.')
DATABASES = {'default': {
    'ENGINE': 'django.db.backends.postgresql',
    'NAME': required('POSTGRES_DB'), 'USER': required('POSTGRES_USER'),
    'PASSWORD': required('POSTGRES_PASSWORD'), 'HOST': required('POSTGRES_HOST'),
    'PORT': os.environ.get('POSTGRES_PORT', '5432'), 'CONN_MAX_AGE': 60,
    'CONN_HEALTH_CHECKS': True,
}}
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.db.DatabaseCache', 'LOCATION': 'barakuda_cache'}}
CORS_ALLOWED_ORIGINS = []  # frontend and API share one origin
CSRF_TRUSTED_ORIGINS = ['https://' + h for h in ALLOWED_HOSTS]
SECURE_SSL_REDIRECT = True
# Safe only behind the included proxy, with no public backend port.
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'same-origin'
X_FRAME_OPTIONS = 'DENY'
DATA_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
REST_FRAMEWORK = {**REST_FRAMEWORK, 'NUM_PROXIES': 1}
LOGGING = {
    'version': 1, 'disable_existing_loggers': False,
    'handlers': {'console': {'class': 'logging.StreamHandler'}},
    'root': {'handlers': ['console'], 'level': 'INFO'},
}
