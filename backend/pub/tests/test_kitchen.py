from decimal import Decimal
from django.contrib import admin
from django.db.models.deletion import ProtectedError
from django.test import RequestFactory
from pub.models import InventoryItem, StockMovement
from .test_api import BaseTest


class KitchenIssueTests(BaseTest):
    def issue(self, **overrides):
        body = {"quantity": "0.75", "recipient": "Amina — kitchen", "note": "Lunch preparation", **overrides}
        return self.client_for(self.admin).post(f"/api/inventory/{self.rice.pk}/kitchen/", body, format="json")

    def test_issue_records_audit_and_orders_do_not_deduct_again(self):
        r = self.issue(quantity="1")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(r.data["reference"].startswith("ST-"))
        self.assertEqual(r.data["recipient"], "Amina — kitchen")
        self.assertEqual(r.data["created_by_name"], "admin")
        self.assertEqual(Decimal(r.data["balance_after"]), 0)
        self.rice.refresh_from_db()
        self.assertTrue(self.rice.kitchen_managed)
        self.assertTrue(self.jollof.orderable)
        placed = self.place([{"menu_item": self.jollof.pk, "quantity": 2}])
        self.assertEqual(placed.status_code, 201, placed.data)
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, 0)
        self.assertFalse(StockMovement.objects.filter(kind="SALE").exists())

    def test_requires_recipient_reason_positive_quantity_and_sufficient_stock(self):
        for overrides in ({"recipient": " "}, {"note": ""}, {"quantity": "0"}, {"quantity": "-1"}, {"quantity": "2"}):
            self.assertEqual(self.issue(**overrides).status_code, 400)
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, 1)
        self.assertFalse(self.rice.kitchen_managed)
        self.assertEqual(StockMovement.objects.count(), 0)

    def test_only_admin_can_issue(self):
        for user in (self.kitchen, self.cashier):
            response = self.client_for(user).post(f"/api/inventory/{self.rice.pk}/kitchen/", {"quantity": "1", "recipient": "Chef", "note": "Lunch"})
            self.assertEqual(response.status_code, 403)

    def test_linked_partial_returns_cannot_exceed_issue(self):
        issue = self.issue().data
        returned = self.issue(source_issue=issue["id"], quantity="0.25", note="Unused", recipient="Chef")
        self.assertEqual(returned.status_code, 201, returned.data)
        self.assertEqual(returned.data["kind"], "KITCHEN_BACK")
        self.assertEqual(returned.data["source_reference"], issue["reference"])
        self.assertEqual(self.issue(source_issue=issue["id"], quantity="0.501").status_code, 400)
        self.assertEqual(self.issue(source_issue=issue["id"], quantity="0.5").status_code, 201)
        self.assertEqual(self.issue(source_issue=issue["id"], quantity="0.001").status_code, 400)
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, 1)
        self.assertEqual(self.issue(source_issue=99999, quantity="0.1").status_code, 400)
        other = InventoryItem.objects.create(name="Other")
        r = self.client_for(self.admin).post(f"/api/inventory/{other.pk}/kitchen/", {"quantity": "0.1", "source_issue": issue["id"], "recipient": "Chef", "note": "Unused"})
        self.assertEqual(r.status_code, 400)

    def test_history_survives_renaming_and_cannot_be_deleted(self):
        issue = self.issue().data
        self.rice.refresh_from_db()
        self.rice.name = "Rice renamed"
        self.rice.save()
        self.admin.first_name = "Renamed"
        self.admin.save()
        c = self.client_for(self.admin)
        history = c.get('/api/inventory/movements/', {"kind": "ISSUE"}).data['results']
        self.assertEqual(history[0]['item_name'], 'Rice')
        self.assertEqual(history[0]['created_by_name'], 'admin')
        self.assertEqual(Decimal(history[0]['returnable_quantity']), Decimal('0.75'))
        self.assertEqual(c.delete(f'/api/inventory/{self.rice.pk}/').status_code, 400)
        self.assertEqual(c.patch(f'/api/inventory/{self.rice.pk}/', {"unit": "g"}, format='json').status_code, 400)
        self.assertEqual(c.patch(f'/api/inventory/{self.rice.pk}/', {"kitchen_managed": False}, format='json').status_code, 400)
        with self.assertRaises(ProtectedError):
            self.rice.delete()
        request = RequestFactory().get('/')
        request.user = self.admin
        movement_admin = admin.site._registry[StockMovement]
        self.assertFalse(movement_admin.has_add_permission(request))
        self.assertFalse(movement_admin.has_change_permission(request))
        self.assertFalse(movement_admin.has_delete_permission(request))
