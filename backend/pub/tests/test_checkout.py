from uuid import uuid4
from pub.models import Order, Sale, StockMovement
from .test_api import BaseTest


class CheckoutPaymentTests(BaseTest):
    def details(self):
        return {"customer_name": "Local checkout test", "order_type": "TAKEAWAY",
                "items": [{"menu_item": self.jollof.pk, "quantity": 1}]}

    def submission(self):
        return {**self.details(), "request_id": str(uuid4()), "payment_declared": True,
                "expected_total": "3225.00"}

    def test_quote_has_bank_details_and_no_order_or_stock_effect(self):
        response = self.public.post('/api/checkout/quote/', self.details(), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['total'], '3225.00')
        self.assertEqual(response.data['payment_account'], {
            'bank': 'FCMB', 'account_number': '2007922883', 'account_name': 'BARAKUDA Pub'})
        self.assertFalse(Order.objects.exists())
        self.assertFalse(Sale.objects.exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_cannot_skip_payment_declaration(self):
        self.assertEqual(self.public.post('/api/order/', self.details(), format='json').status_code, 409)
        cases = [{**self.submission(), 'payment_declared': False}]
        for body in cases:
            self.assertEqual(self.public.post('/api/order/', body, format='json').status_code, 400)
        self.assertFalse(Order.objects.exists())

    def test_claim_is_not_confirmation_and_only_kitchen_can_confirm(self):
        response = self.public.post('/api/order/', self.submission(), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        order = Order.objects.get()
        self.assertIsNotNone(order.payment_claimed_at)
        self.assertEqual(order.sale.payment_status, 'PENDING')
        self.assertNotIn('customer_payment_reference', response.data)
        for user in (self.admin, self.cashier, self.kitchen):
            client = self.client_for(user)
            self.assertEqual(client.post(f'/api/orders/{order.pk}/set-status/', {'status': 'PREPARING'}).status_code, 400)
            if user != self.kitchen:
                self.assertEqual(client.post(f'/api/orders/{order.pk}/confirm-payment/', {
                    'payment_method': 'TRANSFER', 'payment_reference': 'VERIFIED-123'}).status_code, 403)
        kitchen = self.client_for(self.kitchen)
        self.assertEqual(kitchen.post(f'/api/orders/{order.pk}/confirm-payment/', {
            'payment_method': 'TRANSFER', 'payment_reference': 'VERIFIED-123'}).status_code, 200)
        self.assertEqual(kitchen.post(f'/api/orders/{order.pk}/set-status/', {'status': 'PREPARING'}).status_code, 200)
        order.sale.refresh_from_db()
        self.assertEqual(order.sale.confirmed_by, self.kitchen)

    def test_retries_do_not_duplicate_order_or_stock_deduction(self):
        body = self.submission()
        first = self.public.post('/api/order/', body, format='json')
        second = self.public.post('/api/order/', body, format='json')
        self.assertEqual(first.data['code'], second.data['code'])
        self.assertEqual(Order.objects.count(), 1)
        self.assertEqual(StockMovement.objects.count(), 1)
        body['customer_name'] = 'DIFFERENT'
        self.assertEqual(self.public.post('/api/order/', body, format='json').status_code, 400)

    def test_changed_total_rejected_atomically(self):
        body = self.submission()
        body['expected_total'] = '1.00'
        response = self.public.post('/api/order/', body, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Order.objects.exists())
        self.assertFalse(StockMovement.objects.exists())
