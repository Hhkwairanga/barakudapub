from uuid import uuid4

from pub.models import InventoryItem, Order, Sale, StockMovement
from .test_api import BaseTest


class DirectSaleTests(BaseTest):
    def setUp(self):
        super().setUp()
        self.drink = InventoryItem.objects.create(name="Malt", unit="bottle", item_type="DRINK",
            quantity=24, cost_per_unit=600, selling_price=1000)
        self.manager = self.client_for(self.admin)
        self.till = self.client_for(self.cashier)

    def issue(self, quantity=12, **extra):
        return self.manager.post(f"/api/inventory/{self.drink.pk}/bar/", {
            "quantity": quantity, "recipient": "Barman", "note": "Evening shift", **extra}, format="json")

    def payload(self, **extra):
        return {"request_id": str(uuid4()), "payment_method": "CASH", "items": [
            {"inventory_item": self.drink.pk, "quantity": 2, "location": "BAR"}], **extra}

    def sell(self, body=None):
        return self.till.post("/api/sales/record/", body or self.payload(), format="json")

    def test_transfer_preserves_stock_value_and_audit(self):
        response = self.issue()
        self.assertEqual(response.status_code, 201, response.data)
        self.drink.refresh_from_db()
        self.assertEqual((self.drink.quantity, self.drink.bar_quantity), (12, 12))
        self.assertEqual(self.drink.stock_value, 14400)
        movement = self.drink.movements.get()
        self.assertEqual((movement.change, movement.bar_change), (-12, 12))
        self.assertEqual((movement.balance_after, movement.bar_balance_after), (12, 12))
        self.assertEqual(movement.created_by, self.admin)
        self.assertEqual(movement.recipient, "Barman")
        self.assertTrue(self.drink.kitchen_managed)
        self.assertEqual(self.issue(13).status_code, 400)

    def test_paid_sale_bar_balance_vat_cost_profit_and_receipt(self):
        self.issue()
        response = self.sell()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["status"], "COMPLETED")
        sale = response.data["sale"]
        self.assertEqual(sale["payment_status"], "PAID")
        self.assertEqual(sale["source"], "DIRECT")
        self.assertEqual(sale["total"], "2150.00")
        self.assertEqual(sale["vat_amount"], "150.00")
        self.assertEqual(sale["cost_total"], "1200.00")
        self.assertEqual(sale["estimated_profit"], "800.00")
        self.drink.refresh_from_db()
        self.assertEqual((self.drink.quantity, self.drink.bar_quantity), (12, 10))
        self.assertEqual(self.drink.movements.get(kind="BAR_SALE").bar_change, -2)
        receipt = self.till.get(f'/api/orders/{response.data["id"]}/')
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(receipt.data["items"][0]["name"], "Malt")
        summary = self.till.get("/api/sales/summary/").data
        self.assertEqual(summary["estimated_profit"], "800.00")
        self.assertEqual(summary["profit_sales_count"], 1)
        self.assertEqual(summary["uncosted_paid_count"], 0)
        self.assertEqual(self.till.get("/api/sales/?source=DIRECT").data["count"], 1)
        self.assertEqual(self.till.get("/api/sales/?source=MENU").data["count"], 0)
        self.assertContains(self.till.get("/api/sales/export/"), "Estimated gross profit")
        self.drink.cost_per_unit = 900
        self.drink.selling_price = 1500
        self.drink.save()
        saved = Sale.objects.get()
        self.assertEqual(saved.estimated_profit, 800)
        self.assertEqual(saved.order.items.get().unit_cost, 600)

    def test_non_menu_custom_sale_unknown_and_known_costs(self):
        for cost, expected in [(None, None), ("500", "1000.00")]:
            line = {"name": "Special platter", "quantity": 2, "unit_price": "1000"}
            if cost is not None:
                line["unit_cost"] = cost
            response = self.sell(self.payload(items=[line]))
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(response.data["sale"]["estimated_profit"], expected)
        self.assertFalse(StockMovement.objects.exists())
        summary = self.till.get("/api/sales/summary/").data
        self.assertEqual(summary["uncosted_paid_count"], 1)
        self.assertEqual(summary["profit_sales_count"], 1)

    def test_retry_records_once_and_changed_payload_rejected(self):
        self.issue()
        body = self.payload()
        first, second = self.sell(body), self.sell(body)
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(first.data["id"], second.data["id"])
        self.assertEqual(Sale.objects.count(), 1)
        self.assertEqual(StockMovement.objects.filter(kind="BAR_SALE").count(), 1)
        body["items"][0]["quantity"] = 3
        self.assertEqual(self.sell(body).status_code, 400)

    def test_failures_roll_back_payment_sale_and_stock(self):
        self.issue(3)
        for changes in [
            {"amount_tendered": "10"},
            {"payment_method": "TRANSFER", "payment_reference": ""},
            {"items": [{"inventory_item": self.drink.pk, "quantity": 4}]},
            {"items": [{"inventory_item": self.drink.pk, "quantity": 2}] * 2},
            {"items": [{"inventory_item": self.drink.pk, "quantity": 1, "expected_unit_price": "900"}]},
            {"items": [{"inventory_item": self.drink.pk, "quantity": 1, "unit_price": "1"}]},
        ]:
            with self.subTest(changes=changes):
                self.assertEqual(self.sell(self.payload(**changes)).status_code, 400)
                self.assertFalse(Order.objects.exists())
                self.assertFalse(Sale.objects.exists())
                self.drink.refresh_from_db()
                self.assertEqual(self.drink.bar_quantity, 3)
                self.assertEqual(StockMovement.objects.count(), 1)

    def test_store_sale_does_not_touch_bar(self):
        self.issue()
        response = self.sell(self.payload(items=[{"inventory_item": self.drink.pk, "quantity": 2, "location": "STORE"}]))
        self.assertEqual(response.status_code, 201, response.data)
        self.drink.refresh_from_db()
        self.assertEqual((self.drink.quantity, self.drink.bar_quantity), (10, 12))

    def test_bar_returns_limited_by_current_balance_and_original_issue(self):
        issue = self.issue(4).data["id"]
        self.sell()
        history = self.manager.get("/api/inventory/movements/?kind=BAR_ISSUE").data["results"]
        self.assertEqual(float(history[0]["returnable_quantity"]), 2)
        self.assertEqual(self.issue(3, source_issue=issue).status_code, 400)
        response = self.issue(2, source_issue=issue)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.issue(1, source_issue=issue).status_code, 400)
        self.drink.refresh_from_db()
        self.assertEqual((self.drink.quantity, self.drink.bar_quantity), (22, 0))
        self.assertEqual(self.issue(1, source_issue=99999).status_code, 400)

    def test_bar_waste_count_and_no_direct_restock(self):
        self.issue()
        url = f"/api/inventory/{self.drink.pk}/adjust/"
        def adjust(kind, quantity, note="Broken bottle"):
            return self.manager.post(url, {"location": "BAR", "kind": kind, "quantity": quantity, "note": note}, format="json")
        self.assertEqual(adjust("WASTE", 1).status_code, 200)
        self.assertEqual(adjust("WASTE", 12).status_code, 400)
        self.assertEqual(adjust("RESTOCK", 1).status_code, 400)
        self.assertEqual(adjust("ADJUSTMENT", 10, "").status_code, 400)
        self.assertEqual(adjust("ADJUSTMENT", 10, "Physical count").status_code, 200)
        self.drink.refresh_from_db()
        self.assertEqual((self.drink.quantity, self.drink.bar_quantity), (12, 10))
        self.assertEqual(self.drink.movements.get(kind="BAR_COUNT").bar_change, -1)

    def test_role_permissions(self):
        for client in [self.public, self.client_for(self.kitchen)]:
            self.assertIn(client.post("/api/sales/record/", self.payload(), format="json").status_code, [401, 403])
        self.assertEqual(self.till.post(f"/api/inventory/{self.drink.pk}/bar/", {
            "quantity": 1, "recipient": "Barman", "note": "Test"}, format="json").status_code, 403)

    def test_inventory_prices_opening_validation_and_readonly_balances(self):
        for value in ["-1", "NaN", "Infinity", "abc"]:
            response = self.manager.post("/api/inventory/", {"name": "New drink", "opening_quantity": value}, format="json")
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(self.manager.patch(f"/api/inventory/{self.drink.pk}/", {"selling_price": "-1"}, format="json").status_code, 400)
        response = self.manager.patch(f"/api/inventory/{self.drink.pk}/", {"quantity": 999, "bar_quantity": 999}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["bar_quantity"], "0.000")
        self.assertEqual(response.data["quantity"], "24.000")
        self.assertEqual(response.data["unit_profit"], "400.00")
        self.assertEqual(response.data["profit_margin"], "40.00")

    def test_oversized_custom_line_is_rejected_without_partial_sale(self):
        response = self.sell(self.payload(items=[{"name": "Bulk item", "quantity": 10000, "unit_price": "9999999999.99"}]))
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(Order.objects.exists())
