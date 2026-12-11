"""Order placement, payment confirmation, cancellation and stock movements."""
import hashlib
import json
from collections import defaultdict
from django.contrib.auth import get_user_model
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .models import InventoryItem, MenuItem, Order, OrderItem, Sale, StockMovement, money, vat_rate


class OrderError(Exception):
    def __init__(self, message, field=None):
        super().__init__(message)
        self.field = field


@transaction.atomic
def move_stock(item, change, kind, user=None, note="", order=None, unit_cost=None, recipient="", source_issue=None, bar_change=0):
    """Apply a signed change to an inventory item (row locked) and log it."""
    item = InventoryItem.objects.select_for_update().get(pk=item.pk)
    item.quantity = item.quantity + Decimal(change)
    item.bar_quantity = item.bar_quantity + Decimal(bar_change)
    if item.quantity < 0 or item.bar_quantity < 0:
        raise OrderError("Not enough stock in the selected location.", "quantity")
    if kind == StockMovement.Kind.RESTOCK and unit_cost is not None:
        item.cost_per_unit = unit_cost
    item.save(update_fields=["quantity", "bar_quantity", "cost_per_unit", "updated_at"])
    return StockMovement.objects.create(
        item=item, kind=kind, change=change, balance_after=item.quantity, bar_change=bar_change, bar_balance_after=item.bar_quantity, note=note[:200],
        order=order, created_by=user if user and user.is_authenticated else None, unit_cost=unit_cost,
        recipient=recipient, source_issue=source_issue, item_name_snapshot=item.name, unit_snapshot=item.unit,
        issuer_name=(user.get_full_name() or user.get_username()) if user and user.is_authenticated else "",
    )


@transaction.atomic
def place_order(*, customer_name, lines, customer_phone="", order_type=Order.Type.DINE_IN, table_number="",
                note="", user=None, checkout=None, quote_only=False):
    """Create an order, record its sale (awaiting payment) and deduct ingredient stock.

    ``lines`` is a list of ``{"menu_item": id, "quantity": n}``. Duplicate items are merged.
    """
    fingerprint = ""
    if checkout:
        fingerprint = hashlib.sha256(json.dumps({"checkout": checkout, "name": customer_name,
            "phone": customer_phone, "type": order_type, "table": table_number, "note": note,
            "lines": lines}, sort_keys=True, default=str).encode()).hexdigest()
        existing = Order.objects.filter(sale_request_id=checkout["request_id"]).first()
        if existing:
            if existing.sale_request_fingerprint != fingerprint:
                raise OrderError("This submission was already used for another order. Contact staff before paying again.")
            return existing
    if not lines:
        raise OrderError("Add at least one dish to your order.", "items")
    qty_by_id = defaultdict(int)
    for line in lines:
        qty_by_id[int(line["menu_item"])] += int(line["quantity"])
    items = {
        m.pk: m
        for m in MenuItem.objects.select_related("category")
        .prefetch_related("components__inventory_item")
        .filter(pk__in=qty_by_id)
    }
    missing = set(qty_by_id) - set(items)
    if missing:
        raise OrderError("Some dishes are no longer on the menu. Please refresh.", "items")

    # Check combined ingredient demand across all lines.
    demand = defaultdict(Decimal)
    for pk, qty in qty_by_id.items():
        item = items[pk]
        if not (item.is_available and item.category.is_active and item.price > 0):
            raise OrderError(f"{item.name} is not available right now.", "items")
        for comp in item.components.all():
            if not comp.inventory_item.kitchen_managed:
                demand[comp.inventory_item_id] += comp.quantity * qty
    if demand:
        stock = {i.pk: i for i in InventoryItem.objects.select_for_update().filter(pk__in=demand).order_by("pk")}
        demand = {pk: qty for pk, qty in demand.items() if not stock[pk].kitchen_managed}
        for inv_id, needed in demand.items():
            if stock[inv_id].quantity < needed:
                names = [items[pk].name for pk in qty_by_id if any(c.inventory_item_id == inv_id for c in items[pk].components.all())]
                raise OrderError(f"Sorry, we don't have enough stock for {', '.join(names)}.", "items")

    gross, subtotal = Decimal(0), Decimal(0)
    priced_lines = []
    for pk, qty in qty_by_id.items():
        item = items[pk]
        unit = item.effective_price
        line_total = money(unit * qty)
        priced_lines.append(dict(menu_item=item, name=item.name, category_name=item.category.name,
            unit_price=unit, original_price=item.price, quantity=qty, line_total=line_total))
        gross += money(item.price * qty)
        subtotal += line_total
    rate = vat_rate()
    vat = money(subtotal * rate / Decimal(100))
    total = money(subtotal + vat)
    if total > Decimal("9999999999.99"):
        raise OrderError("Order total is too large. Please split into smaller orders.")
    if quote_only:
        return {"subtotal": str(money(subtotal)), "vat_rate": str(rate), "vat_amount": str(vat),
            "total": str(total), "items": [{"name": line["name"], "quantity": line["quantity"],
                "line_total": str(line["line_total"])} for line in priced_lines]}
    if checkout and checkout["expected_total"] != total:
        raise OrderError("The menu total has changed. Contact staff if you already transferred; do not pay again.", "expected_total")
    order = Order.objects.create(
        customer_name=customer_name.strip(), customer_phone=customer_phone.strip(), order_type=order_type,
        table_number=table_number.strip(), note=note.strip(), placed_by=user if user and user.is_authenticated else None,
        **({"sale_request_id": checkout["request_id"], "sale_request_fingerprint": fingerprint,
            "payment_claimed_at": timezone.now()} if checkout else {}),
    )
    for line in priced_lines:
        OrderItem.objects.create(order=order, **line)
    for inv_id, needed in demand.items():
        move_stock(stock[inv_id], -needed, StockMovement.Kind.SALE, user=user, note=f"Order {order.code}", order=order)
    Sale.objects.create(order=order, gross_amount=money(gross), discount_total=money(gross - subtotal),
        subtotal=money(subtotal), vat_rate=rate, vat_amount=vat, total=total)
    return order


@transaction.atomic
def confirm_payment(sale, *, user, method, amount_tendered=None, reference="", require_reference=True):
    # All payment/status changes lock the order first, then its sale.
    Order.objects.select_for_update().get(pk=sale.order_id)
    sale = Sale.objects.select_for_update().get(pk=sale.pk)
    if sale.payment_status != Sale.PaymentStatus.PENDING:
        raise OrderError(f"This sale is already {sale.get_payment_status_display().lower()}.")
    if method not in Sale.Method.values:
        raise OrderError("Choose a valid payment method.", "payment_method")
    if method == Sale.Method.CASH:
        if amount_tendered is None:
            amount_tendered = sale.total
        amount_tendered = money(amount_tendered)
        if amount_tendered < sale.total:
            raise OrderError("Amount tendered is less than the total.", "amount_tendered")
        sale.amount_tendered = amount_tendered
        sale.change_due = money(amount_tendered - sale.total)
    elif require_reference and method == Sale.Method.TRANSFER and not reference.strip():
        raise OrderError("Enter the transfer reference.", "payment_reference")
    sale.payment_method = method
    sale.payment_reference = reference.strip()
    sale.payment_status = Sale.PaymentStatus.PAID
    sale.confirmed_by = user
    sale.paid_at = timezone.now()
    sale.save()
    return sale


@transaction.atomic
def cancel_order(order, *, user, reason=""):
    order = Order.objects.select_for_update().get(pk=order.pk)
    sale = Sale.objects.select_for_update().filter(order=order).first()
    if order.status == Order.Status.CANCELLED:
        raise OrderError("Order is already cancelled.")
    if sale and sale.payment_status == Sale.PaymentStatus.PAID:
        raise OrderError("Paid orders cannot be cancelled. Refund it first.")
    for mv in order.stock_movements.filter(kind=StockMovement.Kind.SALE):
        move_stock(mv.item, -mv.change, StockMovement.Kind.RETURN, user=user, note=f"Cancelled {order.code}", order=order)
    order.status = Order.Status.CANCELLED
    order.save(update_fields=["status", "updated_at"])
    if sale:
        sale.payment_status = Sale.PaymentStatus.VOID
        sale.void_reason = reason[:200]
        sale.save(update_fields=["payment_status", "void_reason"])
    return order


ORDER_FLOW = {
    Order.Status.PLACED: {Order.Status.PREPARING, Order.Status.READY},
    Order.Status.PREPARING: {Order.Status.READY},
    Order.Status.READY: {Order.Status.COMPLETED},
}


@transaction.atomic
def advance_order(order, new_status):
    order = Order.objects.select_for_update().get(pk=order.pk)
    allowed = ORDER_FLOW.get(order.status, set())
    if new_status not in allowed:
        raise OrderError(f"Cannot move an order from {order.get_status_display()} to {new_status.title()}.")
    if order.sale.payment_status != Sale.PaymentStatus.PAID:
        raise OrderError("Kitchen staff must confirm payment before preparation can start or the order can advance.")
    order.status = new_status
    order.save(update_fields=["status", "updated_at"])
    return order


@transaction.atomic
def record_direct_sale(*, user, data):
    """Record a paid counter sale atomically, retaining a cost snapshot and retry key."""
    fingerprint = hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()
    # Serialize retries by this staff member before examining the unique request ID.
    get_user_model().objects.select_for_update().get(pk=user.pk)
    existing = Order.objects.filter(sale_request_id=data["request_id"]).first()
    if existing:
        if existing.placed_by_id != user.pk or existing.sale_request_fingerprint != fingerprint:
            raise OrderError("This request reference was already used for a different sale.")
        return existing, False
    ids = {line["inventory_item"] for line in data["items"] if line.get("inventory_item")}
    stock = {i.pk: i for i in InventoryItem.objects.select_for_update().filter(pk__in=ids).order_by("pk")}
    if len(stock) != len(ids):
        raise OrderError("A selected inventory item no longer exists.", "items")
    order = Order.objects.create(customer_name=data.get("customer_name") or "Counter customer",
        order_type=Order.Type.TAKEAWAY, note=data.get("note", ""), source="DIRECT", placed_by=user,
        sale_request_id=data["request_id"], sale_request_fingerprint=fingerprint)
    subtotal, costs, known_costs = Decimal(0), Decimal(0), True
    for line in data["items"]:
        qty = line["quantity"]
        item = stock.get(line.get("inventory_item"))
        location = line.get("location", "BAR")
        if item:
            if not item.is_active or item.selling_price is None or item.selling_price <= 0:
                raise OrderError(f"Set an active selling price for {item.name} in Inventory.", "items")
            if line.get("expected_unit_price") is not None and line["expected_unit_price"] != item.selling_price:
                raise OrderError(f"The price of {item.name} has changed. Reopen the form to load the latest price.", "items")
            price, cost, name = item.selling_price, item.cost_per_unit, item.name
            # Always read locked prices; callers cannot replace inventory prices or costs.
            if location == "BAR":
                move_stock(item, 0, StockMovement.Kind.BAR_SALE, bar_change=-qty, user=user, order=order,
                    unit_cost=cost, note=f"Direct sale {order.code}")
            else:
                move_stock(item, -qty, StockMovement.Kind.SALE, user=user, order=order,
                    unit_cost=cost, note=f"Direct sale {order.code}")
        else:
            price, cost, name = line["unit_price"], line.get("unit_cost"), line["name"]
        line_total = money(price * qty)
        if line_total > Decimal("9999999999.99"):
            raise OrderError("Line total is too large. Please split it into smaller sales.", "items")
        subtotal += line_total
        if cost is None:
            known_costs = False
        else:
            costs += money(cost * qty)
        OrderItem.objects.create(order=order, inventory_item=item, stock_location=location if item else "",
            name=name, category_name="Direct sale", unit_price=price, original_price=price,
            unit_cost=cost, quantity=qty, line_total=line_total)
    rate = vat_rate()
    vat = money(subtotal * rate / Decimal(100))
    if subtotal + vat > Decimal("9999999999.99") or costs > Decimal("9999999999.99"):
        raise OrderError("Sale total is too large. Please split it into smaller sales.")
    sale = Sale.objects.create(order=order, gross_amount=subtotal, subtotal=subtotal, vat_rate=rate,
        vat_amount=vat, total=subtotal + vat, cost_total=costs if known_costs else None,
        estimated_profit=money(subtotal - costs) if known_costs else None)
    confirm_payment(sale, user=user, method=data["payment_method"], amount_tendered=data.get("amount_tendered"),
        reference=data.get("payment_reference", ""))
    order.status = Order.Status.COMPLETED
    order.save(update_fields=["status", "updated_at"])
    return order, True
