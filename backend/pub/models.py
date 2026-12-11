import os
import secrets
import uuid
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone
from django.utils.text import slugify

TWO_PLACES = Decimal("0.01")


def money(value):
    return Decimal(value or 0).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def vat_rate():
    return Decimal(str(getattr(settings, "PUB_VAT_RATE", "7.5")))


def thumbnail_upload_to(instance, filename):
    ext = os.path.splitext(filename)[1].lower() or ".jpg"
    return f"menu/{uuid.uuid4().hex}{ext}"


class StaffProfile(models.Model):
    class Role(models.TextChoices):
        ADMIN = "ADMIN", "Admin"
        CASHIER = "CASHIER", "Cashier"
        KITCHEN = "KITCHEN", "Kitchen"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="staff_profile")
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.CASHIER)
    phone = models.CharField(max_length=30, blank=True)

    def __str__(self):
        return f"{self.user.get_username()} ({self.role})"


def role_of(user):
    if not user or not user.is_authenticated:
        return None
    if user.is_superuser:
        return StaffProfile.Role.ADMIN
    profile = getattr(user, "staff_profile", None)
    return profile.role if profile else None


class Category(models.Model):
    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(max_length=90, unique=True, blank=True)
    subtitle = models.CharField(max_length=160, blank=True)
    icon = models.CharField(max_length=8, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sort_order", "name"]
        verbose_name_plural = "categories"

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.name) or "category"
            slug, n = base, 2
            while Category.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug, n = f"{base}-{n}", n + 1
            self.slug = slug
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class MenuItem(models.Model):
    class DiscountType(models.TextChoices):
        NONE = "NONE", "No discount"
        PERCENT = "PERCENT", "Percentage off"
        FIXED = "FIXED", "Amount off"

    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="items")
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    thumbnail = models.FileField(upload_to=thumbnail_upload_to, null=True, blank=True)
    discount_type = models.CharField(max_length=10, choices=DiscountType.choices, default=DiscountType.NONE)
    discount_value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_label = models.CharField(max_length=60, blank=True, help_text="e.g. Happy hour")
    discount_ends_at = models.DateTimeField(null=True, blank=True)
    is_available = models.BooleanField(default=True, help_text="Admin switch; stock levels are checked too.")
    is_featured = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category__sort_order", "sort_order", "name"]
        constraints = [models.UniqueConstraint(fields=["category", "name"], name="uniq_item_name_per_category")]

    def __str__(self):
        return self.name

    @property
    def discount_active(self):
        if self.discount_type == self.DiscountType.NONE or not self.discount_value:
            return False
        return not (self.discount_ends_at and self.discount_ends_at <= timezone.now())

    @property
    def discount_amount(self):
        if not self.discount_active:
            return money(0)
        if self.discount_type == self.DiscountType.PERCENT:
            off = self.price * self.discount_value / Decimal(100)
        else:
            off = self.discount_value
        return money(min(off, self.price))

    @property
    def effective_price(self):
        return money(self.price - self.discount_amount)

    def stock_shortages(self, quantity=1):
        """Ingredients that cannot cover ``quantity`` portions: [(component, needed)]."""
        short = []
        for comp in self.components.all():
            if comp.inventory_item.kitchen_managed:
                continue
            needed = comp.quantity * quantity
            if comp.inventory_item.quantity < needed:
                short.append((comp, needed))
        return short

    @property
    def in_stock(self):
        return not self.stock_shortages(1)

    @property
    def orderable(self):
        return self.is_available and self.category.is_active and self.price > 0 and self.in_stock


class InventoryItem(models.Model):
    class Unit(models.TextChoices):
        KG = "kg", "Kilogram"
        G = "g", "Gram"
        L = "l", "Litre"
        ML = "ml", "Millilitre"
        PCS = "pcs", "Pieces"
        PORTION = "portion", "Portions"
        PACK = "pack", "Packs"
        BOTTLE = "bottle", "Bottles"
        CRATE = "crate", "Crates"

    name = models.CharField(max_length=120, unique=True)
    unit = models.CharField(max_length=10, choices=Unit.choices, default=Unit.PCS)
    quantity = models.DecimalField(max_digits=12, decimal_places=3, default=0)
    reorder_level = models.DecimalField(max_digits=12, decimal_places=3, default=0)
    cost_per_unit = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    selling_price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    item_type = models.CharField(max_length=12, choices=[("INGREDIENT", "Ingredient"), ("DRINK", "Drink"), ("OTHER", "Other")], default="INGREDIENT")
    bar_quantity = models.DecimalField(max_digits=12, decimal_places=3, default=0)
    kitchen_managed = models.BooleanField(default=False)
    supplier = models.CharField(max_length=120, blank=True)
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        constraints = [models.CheckConstraint(condition=models.Q(quantity__gte=0, bar_quantity__gte=0), name="nonnegative_inventory_balances")]

    def __str__(self):
        return f"{self.name} ({self.unit})"

    @property
    def is_low(self):
        return self.quantity <= self.reorder_level

    @property
    def stock_value(self):
        return money((self.quantity + self.bar_quantity) * self.cost_per_unit)

    @property
    def unit_profit(self):
        return money(self.selling_price - self.cost_per_unit) if self.selling_price is not None else None

    @property
    def profit_margin(self):
        return money(self.unit_profit / self.selling_price * 100) if self.selling_price else None


class RecipeComponent(models.Model):
    """How much of an inventory item one portion of a menu item uses."""

    menu_item = models.ForeignKey(MenuItem, on_delete=models.CASCADE, related_name="components")
    inventory_item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, related_name="used_in")
    quantity = models.DecimalField(max_digits=12, decimal_places=3)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["menu_item", "inventory_item"], name="uniq_component")]

    def __str__(self):
        return f"{self.menu_item}: {self.quantity} {self.inventory_item.unit} {self.inventory_item.name}"


class StockMovement(models.Model):
    class Kind(models.TextChoices):
        RESTOCK = "RESTOCK", "Restock"
        ISSUE = "ISSUE", "Issued to kitchen"
        KITCHEN_BACK = "KITCHEN_BACK", "Returned from kitchen"
        BAR_ISSUE = "BAR_ISSUE", "Issued to bar"
        BAR_BACK = "BAR_BACK", "Returned from bar"
        BAR_SALE = "BAR_SALE", "Sold at bar"
        BAR_WASTE = "BAR_WASTE", "Bar waste / spoilage"
        BAR_COUNT = "BAR_COUNT", "Bar stock count"
        SALE = "SALE", "Used by sale"
        RETURN = "RETURN", "Returned (cancelled order)"
        WASTE = "WASTE", "Waste / spoilage"
        ADJUSTMENT = "ADJUSTMENT", "Stock count adjustment"

    item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, related_name="movements")
    recipient = models.CharField(max_length=120, blank=True)
    issuer_name = models.CharField(max_length=150, blank=True)
    item_name_snapshot = models.CharField(max_length=120, blank=True)
    unit_snapshot = models.CharField(max_length=10, blank=True)
    source_issue = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="kitchen_returns")
    kind = models.CharField(max_length=12, choices=Kind.choices)
    change = models.DecimalField(max_digits=12, decimal_places=3, help_text="Signed change in quantity")
    bar_change = models.DecimalField(max_digits=12, decimal_places=3, default=0)
    bar_balance_after = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    balance_after = models.DecimalField(max_digits=12, decimal_places=3)
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    note = models.CharField(max_length=200, blank=True)
    order = models.ForeignKey("Order", on_delete=models.SET_NULL, null=True, blank=True, related_name="stock_movements")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


def new_order_code():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "BK-" + "".join(secrets.choice(alphabet) for _ in range(16))


class Order(models.Model):
    class Status(models.TextChoices):
        PLACED = "PLACED", "Placed"
        PREPARING = "PREPARING", "Preparing"
        READY = "READY", "Ready"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"

    class Type(models.TextChoices):
        DINE_IN = "DINE_IN", "Dine in"
        TAKEAWAY = "TAKEAWAY", "Takeaway"

    payment_claimed_at = models.DateTimeField(null=True, blank=True)
    source = models.CharField(max_length=10, choices=[("MENU", "Menu order"), ("DIRECT", "Direct sale")], default="MENU")
    sale_request_id = models.UUIDField(unique=True, null=True, blank=True, editable=False)
    sale_request_fingerprint = models.CharField(max_length=64, blank=True, editable=False)
    code = models.CharField(max_length=32, unique=True, default=new_order_code, editable=False)
    customer_name = models.CharField(max_length=100)
    customer_phone = models.CharField(max_length=30, blank=True)
    order_type = models.CharField(max_length=10, choices=Type.choices, default=Type.DINE_IN)
    table_number = models.CharField(max_length=20, blank=True)
    note = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PLACED)
    placed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, help_text="Staff member for walk-in orders"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.code


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    menu_item = models.ForeignKey(MenuItem, on_delete=models.SET_NULL, null=True, related_name="order_items")
    inventory_item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, null=True, blank=True, related_name="sale_lines")
    stock_location = models.CharField(max_length=5, blank=True)
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    name = models.CharField(max_length=120)
    category_name = models.CharField(max_length=80, blank=True)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2, help_text="Price charged per unit after discount")
    original_price = models.DecimalField(max_digits=12, decimal_places=2)
    quantity = models.PositiveIntegerField()
    line_total = models.DecimalField(max_digits=12, decimal_places=2)

    @property
    def line_discount(self):
        return money((self.original_price - self.unit_price) * self.quantity)


class Sale(models.Model):
    """Recorded automatically when a customer completes an order; the cashier confirms payment."""

    class PaymentStatus(models.TextChoices):
        PENDING = "PENDING", "Awaiting payment"
        PAID = "PAID", "Paid"
        VOID = "VOID", "Void"

    class Method(models.TextChoices):
        CASH = "CASH", "Cash"
        POS = "POS", "Card (POS)"
        TRANSFER = "TRANSFER", "Bank transfer"

    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="sale")
    cost_total = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    estimated_profit = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    gross_amount = models.DecimalField(max_digits=12, decimal_places=2, help_text="Before discounts")
    discount_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2)
    vat_amount = models.DecimalField(max_digits=12, decimal_places=2)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    payment_status = models.CharField(max_length=8, choices=PaymentStatus.choices, default=PaymentStatus.PENDING)
    payment_method = models.CharField(max_length=10, choices=Method.choices, blank=True)
    amount_tendered = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    change_due = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    payment_reference = models.CharField(max_length=100, blank=True)
    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="confirmed_sales"
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    void_reason = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Sale {self.order.code} {self.total} ({self.payment_status})"
