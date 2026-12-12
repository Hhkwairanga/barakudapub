import csv
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.contrib.auth import authenticate, get_user_model
from django.db import transaction, connection, IntegrityError
from django.core.cache import cache
from django.db.models import Count, F, Prefetch, Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import decorators, mixins, permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import services
from .models import Category, InventoryItem, MenuItem, Order, OrderItem, Sale, StockMovement, money, role_of, vat_rate
from .permissions import IsAdmin, IsCashierOrAdmin, IsKitchen, IsStaff, StaffReadAdminWrite
from .serializers import (
    CategorySerializer, ConfirmPaymentSerializer, InventoryItemSerializer, MenuItemAdminSerializer, OrderSerializer,
    PlaceOrderSerializer, PublicCheckoutSerializer, PublicCategorySerializer, PublicOrderSerializer, SaleSerializer, StaffSerializer,
    StockAdjustSerializer, StockMovementSerializer, KitchenMovementSerializer, DirectSaleSerializer,
)

User = get_user_model()


def csv_safe(value):
    if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@')):
        return "'" + value
    return value



def order_error_response(exc):
    body = {exc.field: [str(exc)]} if exc.field else {"detail": str(exc)}
    return Response(body, status=status.HTTP_400_BAD_REQUEST)


def date_range(request, default_days=None):
    """Parse ?date_from=&date_to= (inclusive, local dates) into aware datetimes."""
    tz = timezone.get_current_timezone()
    d_from = parse_date(request.query_params.get("date_from") or "")
    d_to = parse_date(request.query_params.get("date_to") or "")
    if default_days and not d_from and not d_to:
        d_to = timezone.localdate()
        d_from = d_to - timedelta(days=default_days - 1)
    start = timezone.make_aware(datetime.combine(d_from, time.min), tz) if d_from else None
    end = timezone.make_aware(datetime.combine(d_to + timedelta(days=1), time.min), tz) if d_to else None
    return start, end, d_from, d_to


# ----------------------------------------------------------------- auth

class LoginView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"
    authentication_classes = []

    def post(self, request):
        user = authenticate(username=request.data.get("username", ""), password=request.data.get("password", ""))
        if not user or not user.is_active:
            return Response({"detail": "Incorrect username or password."}, status=400)
        if role_of(user) is None:
            return Response({"detail": "This account does not have staff access."}, status=403)
        Token.objects.filter(user=user).delete()
        token = Token.objects.create(user=user)
        user.last_login = timezone.now()
        user.save(update_fields=["last_login"])
        return Response({"token": token.key, "user": StaffSerializer(user).data})


class MeView(APIView):
    def get(self, request):
        return Response(StaffSerializer(request.user).data)


class LogoutView(APIView):
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=204)


# ----------------------------------------------------------------- public

class PublicMenuView(APIView):
    """Menu shown to visitors: active categories with available items, prices and discounts."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        items = MenuItem.objects.select_related("category").prefetch_related("components__inventory_item")
        cats = (
            Category.objects.filter(is_active=True)
            .prefetch_related(Prefetch("items", queryset=items))
            .order_by("sort_order", "name")
        )
        data = [c for c in PublicCategorySerializer(cats, many=True, context={"request": request}).data if c["items"]]
        return Response({"vat_rate": str(vat_rate()), "currency": "NGN", "categories": data})


PAYMENT_ACCOUNT = {"bank": "FCMB", "account_number": "2007922883", "account_name": "BARAKUDA Pub"}


class CheckoutQuoteView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "checkout"

    def post(self, request):
        ser = PlaceOrderSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = dict(ser.validated_data)
        d["lines"] = d.pop("items")
        try:
            quote = services.place_order(**d, quote_only=True)
        except services.OrderError as exc:
            return order_error_response(exc)
        return Response({**quote, "payment_account": PAYMENT_ACCOUNT})


class PlaceOrderView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "orders"

    def post(self, request):
        if "payment_declared" not in request.data:
            return Response({"detail": "The menu has been updated. Please refresh this page to see the payment details before submitting your order."}, status=409)
        ser = PublicCheckoutSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = dict(ser.validated_data)
        d["lines"] = d.pop("items")
        checkout = {key: d.pop(key) for key in ("request_id", "expected_total", "payment_declared")}
        try:
            try:
                order = services.place_order(**d, checkout=checkout)
            except IntegrityError:
                # A simultaneous retry may have won the unique request-ID race.
                if not Order.objects.filter(sale_request_id=checkout["request_id"]).exists():
                    raise
                order = services.place_order(**d, checkout=checkout)
        except services.OrderError as exc:
            return order_error_response(exc)
        return Response(PublicOrderSerializer(order).data, status=201)


class TrackOrderView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "tracking"

    def get(self, request, code):
        order = Order.objects.select_related("sale").prefetch_related("items").filter(code=code.upper()).first()
        if not order:
            return Response({"detail": "We couldn't find that order."}, status=404)
        return Response(PublicOrderSerializer(order).data)


# ----------------------------------------------------------------- menu admin

class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [StaffReadAdminWrite]
    pagination_class = None

    def get_queryset(self):
        return Category.objects.annotate(item_count=Count("items")).order_by("sort_order", "name")

    def destroy(self, request, *args, **kwargs):
        cat = self.get_object()
        if cat.items.exists():
            return Response({"detail": "Move or delete this category's dishes first."}, status=400)
        return super().destroy(request, *args, **kwargs)


class MenuItemViewSet(viewsets.ModelViewSet):
    serializer_class = MenuItemAdminSerializer
    permission_classes = [StaffReadAdminWrite]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    search_fields = ["name", "description", "category__name"]
    ordering_fields = ["name", "price", "updated_at", "units_sold"]

    def get_queryset(self):
        qs = (
            MenuItem.objects.select_related("category")
            .prefetch_related("components__inventory_item")
            .annotate(units_sold=Sum("order_items__quantity", filter=Q(order_items__order__sale__payment_status=Sale.PaymentStatus.PAID)))
            .order_by("category__sort_order", "sort_order", "name")
        )
        p = self.request.query_params
        if p.get("category"):
            qs = qs.filter(category_id=p["category"])
        if p.get("available") in ("true", "false"):
            qs = qs.filter(is_available=p["available"] == "true")
        if p.get("discounted") == "true":
            qs = qs.exclude(discount_type=MenuItem.DiscountType.NONE)
        return qs

    def perform_destroy(self, instance):
        if instance.thumbnail:
            instance.thumbnail.delete(save=False)
        instance.delete()

    @decorators.action(detail=True, methods=["post"], url_path="toggle-availability")
    def toggle_availability(self, request, pk=None):
        item = self.get_object()
        item.is_available = not item.is_available
        item.save(update_fields=["is_available", "updated_at"])
        return Response(self.get_serializer(self.get_queryset().get(pk=item.pk)).data)


# ----------------------------------------------------------------- orders & sales

class OrderViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Staff order board. Only kitchen staff confirm menu-order payments."""

    serializer_class = OrderSerializer
    permission_classes = [IsStaff]
    search_fields = ["code", "customer_name", "customer_phone", "table_number"]

    def get_queryset(self):
        qs = Order.objects.select_related("sale", "sale__confirmed_by").prefetch_related("items")
        p = self.request.query_params
        if p.get("status"):
            qs = qs.filter(status__in=p["status"].upper().split(","))
        if p.get("payment_status"):
            qs = qs.filter(sale__payment_status=p["payment_status"].upper())
        if p.get("active") == "true":
            qs = qs.exclude(status__in=[Order.Status.COMPLETED, Order.Status.CANCELLED])
        start, end, *_ = date_range(self.request)
        if start:
            qs = qs.filter(created_at__gte=start)
        if end:
            qs = qs.filter(created_at__lt=end)
        return qs

    def _reload(self, order):
        return Response(self.get_serializer(self.get_queryset().get(pk=order.pk)).data)

    @decorators.action(detail=False, methods=["post"], url_path="walk-in")
    def walk_in(self, request):
        """Cashier places an order at the counter on a customer's behalf."""
        if role_of(request.user) not in ("ADMIN", "CASHIER"):
            return Response({"detail": "Only cashiers can take counter orders."}, status=403)
        ser = PlaceOrderSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        try:
            order = services.place_order(
                customer_name=d["customer_name"], customer_phone=d.get("customer_phone", ""), order_type=d["order_type"],
                table_number=d.get("table_number", ""), note=d.get("note", ""), lines=d["items"], user=request.user,
            )
        except services.OrderError as exc:
            return order_error_response(exc)
        return Response(self.get_serializer(self.get_queryset().get(pk=order.pk)).data, status=201)

    @decorators.action(detail=True, methods=["post"], url_path="confirm-payment", permission_classes=[IsKitchen])
    def confirm_payment(self, request, pk=None):
        order = self.get_object()
        ser = ConfirmPaymentSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        try:
            services.confirm_payment(order.sale, user=request.user, method=d["payment_method"],
                                     amount_tendered=d.get("amount_tendered"), reference=d.get("payment_reference", ""), require_reference=False)
        except services.OrderError as exc:
            return order_error_response(exc)
        return self._reload(order)

    @decorators.action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        order = self.get_object()
        new_status = (request.data.get("status") or "").upper()
        try:
            services.advance_order(order, new_status)
        except services.OrderError as exc:
            return order_error_response(exc)
        return self._reload(order)

    @decorators.action(detail=True, methods=["post"], permission_classes=[IsCashierOrAdmin])
    def cancel(self, request, pk=None):
        order = self.get_object()
        try:
            services.cancel_order(order, user=request.user, reason=request.data.get("reason", ""))
        except services.OrderError as exc:
            return order_error_response(exc)
        return self._reload(order)


class SaleViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = SaleSerializer
    permission_classes = [IsCashierOrAdmin]
    search_fields = ["order__code", "order__customer_name", "payment_reference"]
    ordering_fields = ["created_at", "total", "paid_at"]

    def get_queryset(self):
        qs = Sale.objects.select_related("order", "confirmed_by").prefetch_related("order__items")
        p = self.request.query_params
        if p.get("payment_status"):
            qs = qs.filter(payment_status=p["payment_status"].upper())
        if p.get("payment_method"):
            qs = qs.filter(payment_method=p["payment_method"].upper())
        if p.get("source"):
            qs = qs.filter(order__source=p["source"].upper())
        start, end, *_ = date_range(self.request)
        if start:
            qs = qs.filter(created_at__gte=start)
        if end:
            qs = qs.filter(created_at__lt=end)
        return qs

    @decorators.action(detail=False, methods=["post"], url_path="record")
    def record(self, request):
        ser = DirectSaleSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            order, created = services.record_direct_sale(user=request.user, data=ser.validated_data)
        except services.OrderError as exc:
            return order_error_response(exc)
        except IntegrityError:
            return Response({"detail": "This sale reference has already been used. Refresh the sales register."}, status=409)
        order = Order.objects.select_related("sale").prefetch_related("items").get(pk=order.pk)
        return Response(OrderSerializer(order).data, status=201 if created else 200)

    @decorators.action(detail=False, methods=["get"])
    def summary(self, request):
        start, end, d_from, d_to = date_range(request, default_days=7)
        base = Sale.objects.filter(created_at__gte=start, created_at__lt=end)
        paid = base.filter(payment_status=Sale.PaymentStatus.PAID)
        agg = paid.aggregate(revenue=Sum("total"), vat=Sum("vat_amount"), discounts=Sum("discount_total"), n=Count("id"))
        revenue = agg["revenue"] or Decimal(0)
        profit = paid.filter(estimated_profit__isnull=False).aggregate(total=Sum("estimated_profit"), cost=Sum("cost_total"), n=Count("id"))
        pending = base.filter(payment_status=Sale.PaymentStatus.PENDING).aggregate(t=Sum("total"), n=Count("id"))
        by_method = {
            r["payment_method"]: {"total": str(r["t"]), "count": r["n"]}
            for r in paid.values("payment_method").annotate(t=Sum("total"), n=Count("id"))
        }
        daily = defaultdict(lambda: Decimal(0))
        for s in paid.values("paid_at", "total"):
            daily[timezone.localtime(s["paid_at"]).date()] += s["total"]
        days = []
        d = d_from
        while d <= d_to:
            days.append({"date": d.isoformat(), "total": str(money(daily.get(d, 0)))})
            d += timedelta(days=1)
        top = (
            OrderItem.objects.filter(order__sale__in=paid)
            .values("name")
            .annotate(quantity=Sum("quantity"), revenue=Sum("line_total"))
            .order_by("-quantity", "-revenue")[:8]
        )
        return Response({
            "date_from": d_from, "date_to": d_to,
            "estimated_profit": str(money(profit["total"])), "recorded_cost": str(money(profit["cost"])),
            "profit_sales_count": profit["n"], "uncosted_paid_count": agg["n"] - profit["n"],
            "revenue": str(money(revenue)), "orders_paid": agg["n"],
            "average_ticket": str(money(revenue / agg["n"])) if agg["n"] else "0.00",
            "vat_collected": str(money(agg["vat"])), "discounts_given": str(money(agg["discounts"])),
            "pending_total": str(money(pending["t"])), "pending_count": pending["n"],
            "voided_count": base.filter(payment_status=Sale.PaymentStatus.VOID).count(),
            "by_method": by_method, "daily": days,
            "top_items": [{"name": t["name"], "quantity": t["quantity"], "revenue": str(t["revenue"])} for t in top],
        })

    @decorators.action(detail=False, methods=["get"], url_path="export")
    def export(self, request):
        qs = self.filter_queryset(self.get_queryset()).order_by("created_at")
        resp = HttpResponse(content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="barakuda-sales-{timezone.localdate()}.csv"'
        w = csv.writer(resp)
        w.writerow(["Order", "Date", "Customer", "Type", "Table", "Items", "Gross", "Discount", "Subtotal", "VAT",
                    "Total", "Status", "Method", "Reference", "Confirmed by", "Paid at", "Source", "Recorded cost", "Estimated gross profit"])
        for s in qs:
            w.writerow([csv_safe(value) for value in [
                s.order.code, timezone.localtime(s.created_at).strftime("%Y-%m-%d %H:%M"), s.order.customer_name,
                s.order.get_order_type_display(), s.order.table_number,
                "; ".join(f"{i.quantity}x {i.name}" for i in s.order.items.all()),
                s.gross_amount, s.discount_total, s.subtotal, s.vat_amount, s.total, s.get_payment_status_display(),
                s.get_payment_method_display() if s.payment_method else "", s.payment_reference,
                (s.confirmed_by.get_username() if s.confirmed_by else ""),
                timezone.localtime(s.paid_at).strftime("%Y-%m-%d %H:%M") if s.paid_at else "",
                s.order.get_source_display(), s.cost_total, s.estimated_profit,
            ]])
        return resp


# ----------------------------------------------------------------- inventory

class InventoryItemViewSet(viewsets.ModelViewSet):
    serializer_class = InventoryItemSerializer
    permission_classes = [StaffReadAdminWrite]
    search_fields = ["name", "supplier"]
    ordering_fields = ["name", "quantity", "updated_at"]

    def get_queryset(self):
        qs = InventoryItem.objects.annotate(used_in_count=Count("used_in")).order_by("name")
        if self.request.query_params.get("low") == "true":
            qs = qs.filter(quantity__lte=F("reorder_level"))
        return qs

    @transaction.atomic
    def perform_create(self, serializer):
        opening = serializer.validated_data.pop("opening_quantity", Decimal(0))
        item = serializer.save()
        if opening:
            services.move_stock(item, opening, StockMovement.Kind.RESTOCK, user=self.request.user,
                note="Opening stock", unit_cost=item.cost_per_unit)

    def perform_update(self, serializer):
        serializer.validated_data.pop("opening_quantity", None)
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        item = self.get_object()
        if item.movements.exists():
            return Response({"detail": "This item has stock history and cannot be deleted."}, status=400)
        if item.used_in.exists():
            return Response({"detail": "This item is used in dish recipes. Remove it from those dishes first."}, status=400)
        return super().destroy(request, *args, **kwargs)

    @decorators.action(detail=True, methods=["post"], permission_classes=[IsAdmin])
    @transaction.atomic
    def adjust(self, request, pk=None):
        item = self.get_object()
        item = InventoryItem.objects.select_for_update().get(pk=item.pk)
        ser = StockAdjustSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        kind, qty = d["kind"], d["quantity"]
        at_bar = d["location"] == "BAR"
        balance = item.bar_quantity if at_bar else item.quantity
        if kind == StockMovement.Kind.RESTOCK:
            change = qty
        elif kind == StockMovement.Kind.WASTE:
            if qty > balance:
                return Response({"quantity": ["Cannot waste more than the selected balance."]}, status=400)
            change = -qty
        else:
            change = qty - balance
        if at_bar:
            kind = StockMovement.Kind.BAR_WASTE if kind == StockMovement.Kind.WASTE else StockMovement.Kind.BAR_COUNT
        services.move_stock(item, 0 if at_bar else change, kind, bar_change=change if at_bar else 0,
            user=request.user, note=d.get("note", ""), unit_cost=d.get("unit_cost"))
        return Response(self.get_serializer(self.get_queryset().get(pk=item.pk)).data)

    @decorators.action(detail=True, methods=["post"], permission_classes=[IsAdmin], url_path="kitchen")
    @transaction.atomic
    def kitchen(self, request, pk=None):
        item = self.get_object()
        item = InventoryItem.objects.select_for_update().get(pk=item.pk)
        ser = KitchenMovementSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        source = None
        if d.get("source_issue"):
            source = StockMovement.objects.select_for_update().filter(pk=d["source_issue"], item=item, kind="ISSUE").first()
            if not source:
                return Response({"source_issue": ["Select a kitchen issue for this item."]}, status=400)
            returned = source.kitchen_returns.aggregate(total=Sum("change"))["total"] or Decimal(0)
            if d["quantity"] > -source.change - returned:
                return Response({"quantity": ["Cannot return more than the outstanding issued quantity."]}, status=400)
            kind, change = StockMovement.Kind.KITCHEN_BACK, d["quantity"]
        else:
            if not item.is_active:
                return Response({"detail": "This stock item is inactive."}, status=400)
            if d["quantity"] > item.quantity:
                return Response({"quantity": ["Cannot issue more than the store balance."]}, status=400)
            item.kitchen_managed = True
            item.save(update_fields=["kitchen_managed"])
            kind, change = StockMovement.Kind.ISSUE, -d["quantity"]
        movement = services.move_stock(item, change, kind, user=request.user, recipient=d["recipient"], note=d["note"], source_issue=source)
        return Response(StockMovementSerializer(movement).data, status=201)

    @decorators.action(detail=True, methods=["post"], permission_classes=[IsAdmin])
    @transaction.atomic
    def bar(self, request, pk=None):
        item = InventoryItem.objects.select_for_update().get(pk=self.get_object().pk)
        ser = KitchenMovementSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        source = None
        if d.get("source_issue"):
            source = StockMovement.objects.select_for_update().filter(pk=d["source_issue"], item=item, kind="BAR_ISSUE").first()
            if not source:
                return Response({"source_issue": ["Select a bar issue for this item."]}, status=400)
            returned = source.kitchen_returns.aggregate(total=Sum("change"))["total"] or Decimal(0)
            if d["quantity"] > min(item.bar_quantity, -source.change - returned):
                return Response({"quantity": ["Return exceeds the remaining issue quantity or available bar stock."]}, status=400)
            kind, change = StockMovement.Kind.BAR_BACK, d["quantity"]
        else:
            if not item.is_active:
                return Response({"detail": "This item is inactive."}, status=400)
            if d["quantity"] > item.quantity:
                return Response({"quantity": ["Cannot issue more than the store balance."]}, status=400)
            item.kitchen_managed = True
            item.save(update_fields=["kitchen_managed"])
            kind, change = StockMovement.Kind.BAR_ISSUE, -d["quantity"]
        movement = services.move_stock(item, change, kind, bar_change=-change, user=request.user,
            recipient=d["recipient"], note=d["note"], source_issue=source, unit_cost=item.cost_per_unit)
        return Response(StockMovementSerializer(movement).data, status=201)

    @decorators.action(detail=False, methods=["get"])
    def movements(self, request):
        qs = StockMovement.objects.select_related("item", "order", "created_by").prefetch_related("kitchen_returns")
        if request.query_params.get("item"):
            qs = qs.filter(item_id=request.query_params["item"])
        if request.query_params.get("kind"):
            qs = qs.filter(kind=request.query_params["kind"].upper())
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(StockMovementSerializer(page, many=True).data)


# ----------------------------------------------------------------- staff & dashboard

class StaffViewSet(viewsets.ModelViewSet):
    serializer_class = StaffSerializer
    permission_classes = [IsAdmin]
    pagination_class = None

    def get_queryset(self):
        return User.objects.filter(Q(staff_profile__isnull=False) | Q(is_superuser=True)).select_related("staff_profile").order_by("username")

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        if user == request.user:
            return Response({"detail": "You can't remove your own account."}, status=400)
        user.is_active = False  # keep history (who confirmed which sale)
        user.save(update_fields=["is_active"])
        Token.objects.filter(user=user).delete()
        return Response(status=204)


class DashboardView(APIView):
    permission_classes = [IsStaff]

    def get(self, request):
        today = timezone.localdate()
        tz = timezone.get_current_timezone()
        start = timezone.make_aware(datetime.combine(today, time.min), tz)
        sales_today = Sale.objects.filter(created_at__gte=start)
        paid_today = sales_today.filter(payment_status=Sale.PaymentStatus.PAID)
        active = Order.objects.exclude(status__in=[Order.Status.COMPLETED, Order.Status.CANCELLED])
        low = InventoryItem.objects.filter(is_active=True, quantity__lte=F("reorder_level"))
        return Response({
            "today": today,
            "revenue_today": str(money(paid_today.aggregate(t=Sum("total"))["t"])),
            "orders_today": sales_today.exclude(payment_status=Sale.PaymentStatus.VOID).count(),
            "awaiting_payment": Sale.objects.filter(payment_status=Sale.PaymentStatus.PENDING).count(),
            "awaiting_payment_total": str(money(Sale.objects.filter(payment_status=Sale.PaymentStatus.PENDING).aggregate(t=Sum("total"))["t"])),
            "active_orders": {s: active.filter(status=s).count() for s in (Order.Status.PLACED, Order.Status.PREPARING, Order.Status.READY)},
            "low_stock": InventoryItemSerializer(low[:10], many=True).data,
            "low_stock_count": low.count(),
            "menu": {
                "total": MenuItem.objects.count(),
                "available": MenuItem.objects.filter(is_available=True).count(),
                "discounted": MenuItem.objects.exclude(discount_type=MenuItem.DiscountType.NONE).count(),
            },
        })


class HealthView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            cache.get("health")
        except Exception:
            return Response({"status": "unavailable"}, status=503)
        return Response({"status": "ok"})
