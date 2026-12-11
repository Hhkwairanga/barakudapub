from uuid import uuid4
import shutil
import tempfile
from datetime import timedelta
from decimal import Decimal
from io import StringIO, BytesIO
from PIL import Image

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from pub.models import Category, InventoryItem, MenuItem, Order, RecipeComponent, Sale, StaffProfile, StockMovement

User = get_user_model()
MEDIA = tempfile.mkdtemp(prefix="barakuda-test-media-")
_png = BytesIO()
Image.new("RGB", (1, 1), "white").save(_png, format="PNG")
PNG = _png.getvalue()


def make_staff(username, role):
    u = User.objects.create_user(username=username, password="Str0ng-pass!23")
    StaffProfile.objects.create(user=u, role=role)
    return u


@override_settings(MEDIA_ROOT=MEDIA, PUB_VAT_RATE="7.5")
class BaseTest(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()
        self.admin = make_staff("admin", "ADMIN")
        self.cashier = make_staff("cashier", "CASHIER")
        self.kitchen = make_staff("kitchen", "KITCHEN")
        self.cat = Category.objects.create(name="Rice", sort_order=1)
        self.jollof = MenuItem.objects.create(category=self.cat, name="Jollof rice", price=Decimal("3000"))
        self.chicken = MenuItem.objects.create(
            category=self.cat, name="Peppered chicken", price=Decimal("5000"), discount_type="PERCENT", discount_value=Decimal("10")
        )
        self.rice = InventoryItem.objects.create(name="Rice", unit="kg", quantity=Decimal("1.0"), reorder_level=Decimal("0.5"))
        RecipeComponent.objects.create(menu_item=self.jollof, inventory_item=self.rice, quantity=Decimal("0.25"))
        self.public = APIClient()

    def client_for(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def place(self, items, **extra):
        body = {"customer_name": "Ada", "order_type": "DINE_IN", "table_number": "7", "items": items, **extra}
        quote = self.public.post("/api/checkout/quote/", body, format="json")
        if quote.status_code != 200:
            return quote
        body.update(payment_declared=True, expected_total=quote.data["total"], request_id=str(uuid4()))
        return self.public.post("/api/order/", body, format="json")


class MenuTests(BaseTest):
    def test_discount_math(self):
        self.assertEqual(self.chicken.effective_price, Decimal("4500.00"))
        fixed = MenuItem(category=self.cat, name="x", price=Decimal("1000"), discount_type="FIXED", discount_value=Decimal("250"))
        self.assertEqual(fixed.effective_price, Decimal("750.00"))
        expired = MenuItem(category=self.cat, name="y", price=Decimal("1000"), discount_type="PERCENT",
                           discount_value=Decimal("50"), discount_ends_at=timezone.now() - timedelta(minutes=1))
        self.assertFalse(expired.discount_active)
        self.assertEqual(expired.effective_price, Decimal("1000.00"))

    def test_public_menu_shows_available_items_only(self):
        hidden = MenuItem.objects.create(category=self.cat, name="Hidden", price=1000, is_available=False)
        Category.objects.create(name="Empty")
        resp = self.public.get("/api/menu/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["vat_rate"], "7.5")
        names = [i["name"] for c in resp.data["categories"] for i in c["items"]]
        self.assertIn("Jollof rice", names)
        self.assertNotIn(hidden.name, names)
        self.assertEqual([c["name"] for c in resp.data["categories"]], ["Rice"])
        chicken = next(i for c in resp.data["categories"] for i in c["items"] if i["name"] == "Peppered chicken")
        self.assertTrue(chicken["discount_active"])
        self.assertEqual(chicken["effective_price"], "4500.00")

    def test_out_of_stock_item_listed_but_not_orderable(self):
        self.rice.quantity = Decimal("0.1")
        self.rice.save()
        resp = self.public.get("/api/menu/")
        jollof = next(i for c in resp.data["categories"] for i in c["items"] if i["name"] == "Jollof rice")
        self.assertFalse(jollof["orderable"])

    def test_admin_creates_item_with_thumbnail_discount_and_recipe(self):
        c = self.client_for(self.admin)
        resp = c.post("/api/menu-items/", {
            "category": self.cat.pk, "name": "Fried rice", "price": "3500", "discount_type": "FIXED",
            "discount_value": "500", "discount_label": "Happy hour",
            "components": f'[{{"inventory_item": {self.rice.pk}, "quantity": "0.3"}}]',
            "thumbnail_file": SimpleUploadedFile("rice.png", PNG, content_type="image/png"),
        }, format="multipart")
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(resp.data["effective_price"], "3000.00")
        self.assertTrue(resp.data["thumbnail"].endswith(".png"))
        self.assertEqual(len(resp.data["components"]), 1)
        item = MenuItem.objects.get(pk=resp.data["id"])
        self.assertTrue(item.thumbnail)

    def test_multipart_edit_with_blank_optional_fields(self):
        c = self.client_for(self.admin)
        r = c.patch(f"/api/menu-items/{self.chicken.pk}/", {
            "discount_type": "PERCENT", "discount_value": "20", "discount_ends_at": "", "components": "[]",
        }, format="multipart")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["effective_price"], "4000.00")
        self.assertIsNone(r.data["discount_ends_at"])

    def test_menu_item_validation(self):
        c = self.client_for(self.admin)
        base = {"category": self.cat.pk, "name": "Bad", "price": "1000"}
        r = c.post("/api/menu-items/", {**base, "discount_type": "PERCENT", "discount_value": "150"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("discount_value", r.data)
        r = c.post("/api/menu-items/", {**base, "discount_type": "FIXED", "discount_value": "2000"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = c.post("/api/menu-items/", {**base, "price": "-1"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = c.post("/api/menu-items/", {**base, "thumbnail_file": SimpleUploadedFile("x.gif", b"GIF89a")}, format="multipart")
        self.assertEqual(r.status_code, 400)
        self.assertIn("thumbnail_file", r.data)

    def test_only_admin_edits_menu(self):
        for user in (self.cashier, self.kitchen):
            c = self.client_for(user)
            self.assertEqual(c.get("/api/menu-items/").status_code, 200)
            r = c.patch(f"/api/menu-items/{self.jollof.pk}/", {"price": "1"}, format="json")
            self.assertEqual(r.status_code, 403)
        self.assertEqual(self.public.get("/api/menu-items/").status_code, 401)

    def test_toggle_availability(self):
        r = self.client_for(self.admin).post(f"/api/menu-items/{self.jollof.pk}/toggle-availability/")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["is_available"])


class OrderFlowTests(BaseTest):
    def test_order_records_sale_and_deducts_stock(self):
        r = self.place([{"menu_item": self.jollof.pk, "quantity": 2}, {"menu_item": self.chicken.pk, "quantity": 1}])
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(r.data["code"].startswith("BK-"))
        self.assertEqual(r.data["payment_status"], "PENDING")
        # 2 x 3000 + 1 x 4500 = 10500; VAT 7.5% = 787.50
        self.assertEqual(r.data["subtotal"], "10500.00")
        self.assertEqual(r.data["discount_total"], "500.00")
        self.assertEqual(r.data["vat_amount"], "787.50")
        self.assertEqual(r.data["total"], "11287.50")
        sale = Sale.objects.get(order__code=r.data["code"])
        self.assertEqual(sale.payment_status, Sale.PaymentStatus.PENDING)
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, Decimal("0.500"))
        mv = StockMovement.objects.get(item=self.rice)
        self.assertEqual(mv.kind, "SALE")
        self.assertEqual(mv.change, Decimal("-0.500"))

    def test_merges_duplicate_lines(self):
        r = self.place([{"menu_item": self.jollof.pk, "quantity": 1}, {"menu_item": self.jollof.pk, "quantity": 1}])
        self.assertEqual(r.status_code, 201)
        self.assertEqual(len(r.data["items"]), 1)
        self.assertEqual(r.data["items"][0]["quantity"], 2)

    def test_rejects_insufficient_stock_without_side_effects(self):
        r = self.place([{"menu_item": self.jollof.pk, "quantity": 5}])
        self.assertEqual(r.status_code, 400)
        self.assertIn("stock", str(r.data))
        self.assertEqual(Order.objects.count(), 0)
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, Decimal("1.000"))

    def test_rejects_unavailable_and_invalid_input(self):
        self.chicken.is_available = False
        self.chicken.save()
        self.assertEqual(self.place([{"menu_item": self.chicken.pk, "quantity": 1}]).status_code, 400)
        self.assertEqual(self.place([]).status_code, 400)
        self.assertEqual(self.place([{"menu_item": 99999, "quantity": 1}]).status_code, 400)
        self.assertEqual(self.place([{"menu_item": self.jollof.pk, "quantity": 0}]).status_code, 400)
        r = self.place([{"menu_item": self.jollof.pk, "quantity": 1}], table_number="")
        self.assertEqual(r.status_code, 400)
        self.assertIn("table_number", r.data)
        ok = self.place([{"menu_item": self.jollof.pk, "quantity": 1}], order_type="TAKEAWAY", table_number="")
        self.assertEqual(ok.status_code, 201)

    def test_prices_are_snapshotted(self):
        r = self.place([{"menu_item": self.chicken.pk, "quantity": 1}])
        self.chicken.price = Decimal("9999")
        self.chicken.save()
        order = Order.objects.get(code=r.data["code"])
        self.assertEqual(order.items.get().unit_price, Decimal("4500.00"))

    def test_track_order_public(self):
        code = self.place([{"menu_item": self.jollof.pk, "quantity": 1}]).data["code"]
        r = self.public.get(f"/api/order/{code.lower()}/")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("customer_phone", r.data)
        self.assertEqual(self.public.get("/api/order/BK-NOPE00/").status_code, 404)

    def test_kitchen_confirms_cash_payment_with_change(self):
        code = self.place([{"menu_item": self.jollof.pk, "quantity": 1}]).data["code"]
        order = Order.objects.get(code=code)
        c = self.client_for(self.kitchen)
        short = c.post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": "CASH", "amount_tendered": "100"}, format="json")
        self.assertEqual(short.status_code, 400)
        r = c.post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": "CASH", "amount_tendered": "5000"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["sale"]["payment_status"], "PAID")
        self.assertEqual(r.data["sale"]["change_due"], "1775.00")  # 5000 - 3225
        self.assertEqual(r.data["sale"]["confirmed_by_name"], "kitchen")
        again = c.post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": "POS"}, format="json")
        self.assertEqual(again.status_code, 400)

    def test_transfer_confirmation_reference_is_optional(self):
        c = self.client_for(self.kitchen)
        for reference in (None, "", "TRF123"):
            order = Order.objects.get(code=self.place([{"menu_item": self.jollof.pk, "quantity": 1}]).data["code"])
            body = {"payment_method": "TRANSFER"}
            if reference is not None:
                body["payment_reference"] = reference
            response = c.post(f"/api/orders/{order.pk}/confirm-payment/", body, format="json")
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response.data["sale"]["payment_status"], "PAID")
            self.assertEqual(response.data["sale"]["payment_reference"], reference or "")

    def test_cashier_cannot_confirm_menu_payment(self):
        order = Order.objects.get(code=self.place([{"menu_item": self.jollof.pk, "quantity": 1}]).data["code"])
        r = self.client_for(self.cashier).post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": "CASH"}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_status_flow_requires_payment_before_completion(self):
        order = Order.objects.get(code=self.place([{"menu_item": self.jollof.pk, "quantity": 1}]).data["code"])
        k = self.client_for(self.kitchen)
        self.assertEqual(k.post(f"/api/orders/{order.pk}/set-status/", {"status": "PREPARING"}).status_code, 400)
        self.assertEqual(k.post(f"/api/orders/{order.pk}/set-status/", {"status": "READY"}).status_code, 400)
        self.client_for(self.kitchen).post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": "POS"}, format="json")
        self.assertEqual(k.post(f"/api/orders/{order.pk}/set-status/", {"status": "PREPARING"}).status_code, 200)
        self.assertEqual(k.post(f"/api/orders/{order.pk}/set-status/", {"status": "PLACED"}).status_code, 400)
        self.assertEqual(k.post(f"/api/orders/{order.pk}/set-status/", {"status": "READY"}).status_code, 200)
        self.assertEqual(k.post(f"/api/orders/{order.pk}/set-status/", {"status": "COMPLETED"}).status_code, 200)

    def test_cancel_restores_stock_and_voids_sale(self):
        order = Order.objects.get(code=self.place([{"menu_item": self.jollof.pk, "quantity": 2}]).data["code"])
        r = self.client_for(self.cashier).post(f"/api/orders/{order.pk}/cancel/", {"reason": "Customer left"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "CANCELLED")
        self.assertEqual(r.data["sale"]["payment_status"], "VOID")
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, Decimal("1.000"))
        self.assertTrue(StockMovement.objects.filter(kind="RETURN", order=order).exists())

    def test_cannot_cancel_paid_order(self):
        order = Order.objects.get(code=self.place([{"menu_item": self.jollof.pk, "quantity": 1}]).data["code"])
        c = self.client_for(self.cashier)
        self.client_for(self.kitchen).post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": "POS"}, format="json")
        self.assertEqual(c.post(f"/api/orders/{order.pk}/cancel/").status_code, 400)

    def test_walk_in_order_by_cashier(self):
        r = self.client_for(self.cashier).post("/api/orders/walk-in/", {
            "customer_name": "Walk-in", "order_type": "TAKEAWAY", "items": [{"menu_item": self.chicken.pk, "quantity": 1}],
        }, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(Order.objects.get(pk=r.data["id"]).placed_by, self.cashier)
        k = self.client_for(self.kitchen).post("/api/orders/walk-in/", {"customer_name": "x", "order_type": "TAKEAWAY",
                                                                       "items": [{"menu_item": self.chicken.pk, "quantity": 1}]}, format="json")
        self.assertEqual(k.status_code, 403)


class SalesAndInventoryTests(BaseTest):
    def _paid_order(self, item, qty, method="CASH"):
        order = Order.objects.get(code=self.place([{"menu_item": item.pk, "quantity": qty}]).data["code"])
        self.client_for(self.kitchen).post(f"/api/orders/{order.pk}/confirm-payment/", {"payment_method": method}, format="json")
        return order

    def test_sales_summary_and_export(self):
        self._paid_order(self.jollof, 1)
        self._paid_order(self.chicken, 2, "POS")
        self.place([{"menu_item": self.chicken.pk, "quantity": 1}])  # pending
        c = self.client_for(self.admin)
        r = c.get("/api/sales/summary/")
        self.assertEqual(r.status_code, 200)
        # 3225 + 9675 = 12900
        self.assertEqual(r.data["revenue"], "12900.00")
        self.assertEqual(r.data["orders_paid"], 2)
        self.assertEqual(r.data["pending_count"], 1)
        self.assertEqual(set(r.data["by_method"]), {"CASH", "POS"})
        self.assertEqual(r.data["top_items"][0]["name"], "Peppered chicken")
        self.assertEqual(len(r.data["daily"]), 7)
        listing = c.get("/api/sales/", {"payment_status": "paid"})
        self.assertEqual(listing.data["count"], 2)
        csv_resp = c.get("/api/sales/export/")
        self.assertEqual(csv_resp.status_code, 200)
        self.assertIn("Peppered chicken", csv_resp.content.decode())

    def test_kitchen_cannot_see_sales(self):
        self.assertEqual(self.client_for(self.kitchen).get("/api/sales/").status_code, 403)

    def test_inventory_adjustments(self):
        c = self.client_for(self.admin)
        r = c.post(f"/api/inventory/{self.rice.pk}/adjust/", {"kind": "RESTOCK", "quantity": "4", "unit_cost": "1500"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(Decimal(r.data["quantity"]), Decimal("5.000"))
        self.assertEqual(r.data["cost_per_unit"], "1500.00")
        r = c.post(f"/api/inventory/{self.rice.pk}/adjust/", {"kind": "WASTE", "quantity": "10"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = c.post(f"/api/inventory/{self.rice.pk}/adjust/", {"kind": "WASTE", "quantity": "1", "note": "Spilled"}, format="json")
        self.assertEqual(Decimal(r.data["quantity"]), Decimal("4.000"))
        r = c.post(f"/api/inventory/{self.rice.pk}/adjust/", {"kind": "ADJUSTMENT", "quantity": "3.5"}, format="json")
        self.assertEqual(Decimal(r.data["quantity"]), Decimal("3.500"))
        moves = c.get("/api/inventory/movements/", {"item": self.rice.pk}).data["results"]
        self.assertEqual([m["kind"] for m in moves], ["ADJUSTMENT", "WASTE", "RESTOCK"])
        self.assertEqual(moves[0]["change"], "-0.500")

    def test_quantity_not_directly_editable_and_opening_stock(self):
        c = self.client_for(self.admin)
        c.patch(f"/api/inventory/{self.rice.pk}/", {"quantity": "999"}, format="json")
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.quantity, Decimal("1.000"))
        r = c.post("/api/inventory/", {"name": "Eggs", "unit": "pcs", "reorder_level": "10", "opening_quantity": "30"}, format="json")
        self.assertEqual(r.status_code, 201)
        eggs = InventoryItem.objects.get(name="Eggs")
        self.assertEqual(eggs.quantity, Decimal("30.000"))

    def test_low_stock_filter_and_cashier_read_only(self):
        self.rice.quantity = Decimal("0.4")
        self.rice.save()
        c = self.client_for(self.cashier)
        low = c.get("/api/inventory/", {"low": "true"}).data["results"]
        self.assertEqual([i["name"] for i in low], ["Rice"])
        self.assertEqual(c.post(f"/api/inventory/{self.rice.pk}/adjust/", {"kind": "RESTOCK", "quantity": "1"}, format="json").status_code, 403)

    def test_cannot_delete_ingredient_in_use(self):
        r = self.client_for(self.admin).delete(f"/api/inventory/{self.rice.pk}/")
        self.assertEqual(r.status_code, 400)

    def test_dashboard(self):
        self._paid_order(self.jollof, 1)
        r = self.client_for(self.kitchen).get("/api/dashboard/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["revenue_today"], "3225.00")
        self.assertEqual(r.data["active_orders"]["PLACED"], 1)


class AuthAndStaffTests(BaseTest):
    def test_login_logout(self):
        r = self.public.post("/api/auth/login/", {"username": "cashier", "password": "Str0ng-pass!23"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["user"]["role_value"], "CASHIER")
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")
        self.assertEqual(c.get("/api/auth/me/").status_code, 200)
        self.assertEqual(c.post("/api/auth/logout/").status_code, 204)
        self.assertFalse(Token.objects.filter(user=self.cashier).exists())
        bad = self.public.post("/api/auth/login/", {"username": "cashier", "password": "nope"}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_non_staff_user_cannot_log_in(self):
        User.objects.create_user(username="guest", password="Str0ng-pass!23")
        r = self.public.post("/api/auth/login/", {"username": "guest", "password": "Str0ng-pass!23"}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_admin_manages_staff(self):
        c = self.client_for(self.admin)
        r = c.post("/api/staff/", {"username": "amina", "password": "Kitchen-Pass-2026", "role": "KITCHEN"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["role_value"], "KITCHEN")
        weak = c.post("/api/staff/", {"username": "weak", "password": "12345678", "role": "CASHIER"}, format="json")
        self.assertEqual(weak.status_code, 400)
        self.assertEqual(c.delete(f"/api/staff/{self.admin.pk}/").status_code, 400)
        self.assertEqual(c.delete(f"/api/staff/{r.data['id']}/").status_code, 204)
        self.assertFalse(User.objects.get(username="amina").is_active)
        self.assertEqual(self.client_for(self.cashier).get("/api/staff/").status_code, 403)


@override_settings(MEDIA_ROOT=MEDIA)
class SeedCommandTests(TestCase):
    def test_seed_menu(self):
        call_command("seed_menu", "--with-inventory", stdout=StringIO())
        self.assertEqual(MenuItem.objects.count(), 74)
        self.assertEqual(Category.objects.count(), 7)
        jollof = MenuItem.objects.get(name="Jollof rice")
        self.assertEqual(jollof.price, Decimal("3000"))
        self.assertTrue(jollof.thumbnail)
        self.assertTrue(jollof.components.exists())
        self.assertFalse(MenuItem.objects.get(name="Cream sauce").is_available)
        call_command("seed_menu", stdout=StringIO())  # idempotent
        self.assertEqual(MenuItem.objects.count(), 74)
