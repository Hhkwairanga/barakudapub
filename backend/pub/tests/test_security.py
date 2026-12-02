from datetime import timedelta
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient
from pub.models import Order
from pub import services
from .test_api import BaseTest


class ProductionSecurityTests(BaseTest):
    def test_expired_tokens_are_rejected(self):
        token = Token.objects.create(user=self.admin)
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(hours=13))
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION='Token ' + token.key)
        self.assertEqual(c.get('/api/auth/me/').status_code, 401)

    def test_password_change_revokes_token(self):
        token = Token.objects.create(user=self.cashier)
        r = self.client_for(self.admin).patch(f'/api/staff/{self.cashier.pk}/', {'password': 'New-strong-pass!2026'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertFalse(Token.objects.filter(pk=token.pk).exists())

    def test_login_throttle_and_rotation(self):
        cache.clear()
        old = Token.objects.create(user=self.admin)
        r = self.public.post('/api/auth/login/', {'username': 'admin', 'password': 'Str0ng-pass!23'})
        self.assertEqual(r.status_code, 200)
        self.assertNotEqual(old.key, r.data['token'])
        for _ in range(9):
            self.public.post('/api/auth/login/', {'username': 'missing', 'password': 'wrong'})
        self.assertEqual(self.public.post('/api/auth/login/', {}).status_code, 429)
        cache.clear()

    def test_invalid_image_is_rejected(self):
        fake = SimpleUploadedFile('fake.png', b'<script>alert(1)</script>', content_type='image/png')
        r = self.client_for(self.admin).patch(f'/api/menu-items/{self.jollof.pk}/', {'thumbnail_file': fake}, format='multipart')
        self.assertEqual(r.status_code, 400)

    def test_private_responses_and_long_tracking_code(self):
        r = self.place([{'menu_item': self.jollof.pk, 'quantity': 1}])
        self.assertEqual(r.status_code, 201)
        self.assertEqual(len(r.data['code']), 19)
        self.assertIn('no-store', r['Cache-Control'])
        self.assertEqual(r['X-Robots-Tag'], 'noindex, nofollow')

    def test_stale_order_instance_cannot_overwrite_cancelled_status(self):
        self.place([{'menu_item': self.jollof.pk, 'quantity': 1}])
        stale = Order.objects.get()
        services.cancel_order(stale, user=self.admin)
        with self.assertRaises(services.OrderError):
            services.advance_order(stale, Order.Status.READY)
        stale.refresh_from_db()
        self.assertEqual(stale.status, Order.Status.CANCELLED)

    def test_csv_formula_escaped(self):
        self.place([{'menu_item': self.jollof.pk, 'quantity': 1}], customer_name='=1+1')
        r = self.client_for(self.admin).get('/api/sales/export/')
        self.assertContains(r, "'=1+1")
