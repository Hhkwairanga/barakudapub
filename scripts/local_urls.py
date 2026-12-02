"""Local-only media route: Django's normal DEBUG=False routes omit media."""
from django.conf import settings
from django.urls import path, re_path
from django.views.static import serve
from barakuda.urls import urlpatterns as application_urls

urlpatterns = [*application_urls, re_path(r"^media/(?P<path>.*)$", serve,
                                        {"document_root": settings.MEDIA_ROOT})]
