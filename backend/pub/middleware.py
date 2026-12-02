from django.utils.cache import patch_cache_control


class PrivateAPIResponses:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith('/api/'):
            patch_cache_control(response, private=True, no_store=True)
        if request.path.startswith(('/api/', '/admin/')):
            response['X-Robots-Tag'] = 'noindex, nofollow'
        return response
