import os
import warnings
from PIL import Image, UnidentifiedImageError
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import serializers

from .models import (
    Category, InventoryItem, MenuItem, Order, OrderItem, RecipeComponent, Sale, StaffProfile, StockMovement, role_of,
)

User = get_user_model()
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


class CategorySerializer(serializers.ModelSerializer):
    item_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "subtitle", "icon", "sort_order", "is_active", "item_count"]
        read_only_fields = ["slug"]


class PublicMenuItemSerializer(serializers.ModelSerializer):
    effective_price = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    discount_active = serializers.BooleanField(read_only=True)
    discount_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    orderable = serializers.BooleanField(read_only=True)
    thumbnail = serializers.SerializerMethodField()
    category = serializers.IntegerField(source="category_id", read_only=True)

    class Meta:
        model = MenuItem
        fields = [
            "id", "category", "name", "description", "price", "effective_price", "discount_active", "discount_amount",
            "discount_type", "discount_value", "discount_label", "discount_ends_at", "thumbnail", "is_featured", "orderable",
        ]

    def get_thumbnail(self, obj):
        if not obj.thumbnail:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(obj.thumbnail.url) if request else obj.thumbnail.url


class PublicCategorySerializer(serializers.ModelSerializer):
    items = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "subtitle", "icon", "items"]

    def get_items(self, obj):
        items = [i for i in obj.items.all() if i.is_available]
        return PublicMenuItemSerializer(items, many=True, context=self.context).data


class RecipeComponentSerializer(serializers.ModelSerializer):
    inventory_item_name = serializers.CharField(source="inventory_item.name", read_only=True)
    unit = serializers.CharField(source="inventory_item.unit", read_only=True)

    class Meta:
        model = RecipeComponent
        fields = ["id", "inventory_item", "inventory_item_name", "unit", "quantity"]

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError("Quantity per portion must be greater than zero.")
        return value


class MenuItemAdminSerializer(PublicMenuItemSerializer):
    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.all())
    category_name = serializers.CharField(source="category.name", read_only=True)
    thumbnail_file = serializers.FileField(source="thumbnail", write_only=True, required=False, allow_null=True)
    clear_thumbnail = serializers.BooleanField(write_only=True, required=False, default=False)
    in_stock = serializers.BooleanField(read_only=True)
    components = RecipeComponentSerializer(many=True, required=False)
    units_sold = serializers.IntegerField(read_only=True, required=False)

    class Meta(PublicMenuItemSerializer.Meta):
        fields = PublicMenuItemSerializer.Meta.fields + [
            "category_name", "thumbnail_file", "clear_thumbnail", "is_available", "in_stock", "sort_order",
            "components", "units_sold", "created_at", "updated_at",
        ]

    def to_internal_value(self, data):
        # Multipart forms send components as a JSON string.
        if hasattr(data, "getlist") and isinstance(data.get("components"), str):
            import json

            data = data.copy()
            try:
                comps = json.loads(data.get("components") or "[]")
            except ValueError:
                raise serializers.ValidationError({"components": "Invalid ingredient list."})
            data = {k: data.get(k) for k in data.keys()}
            data["components"] = comps
            # Plain dicts lose DRF's "empty form field means null" handling; restore it.
            for key in ("discount_ends_at", "thumbnail_file"):
                if data.get(key) == "":
                    data[key] = None
        return super().to_internal_value(data)

    def validate_price(self, value):
        if value < 0:
            raise serializers.ValidationError("Price cannot be negative.")
        return value

    def validate_thumbnail_file(self, value):
        if not value:
            return value
        ext = os.path.splitext(value.name)[1].lower()
        if ext not in IMAGE_EXTS:
            raise serializers.ValidationError("Upload a JPG, PNG or WEBP image.")
        if value.size > settings.PUB_MAX_THUMBNAIL_BYTES:
            raise serializers.ValidationError("Image is too large (max 5 MB).")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                image = Image.open(value)
                if image.format not in {"JPEG", "PNG", "WEBP"} or image.width * image.height > 20_000_000:
                    raise ValueError("Unsupported image")
                image.verify()
        except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
            raise serializers.ValidationError("Upload a valid JPG, PNG or WEBP image up to 20 megapixels.")
        finally:
            value.seek(0)
        return value

    def validate(self, attrs):
        inst = self.instance
        get = lambda k: attrs.get(k, getattr(inst, k, None) if inst else None)  # noqa: E731
        dtype, dval, price = get("discount_type") or "NONE", get("discount_value") or Decimal(0), get("price") or Decimal(0)
        if dval < 0:
            raise serializers.ValidationError({"discount_value": "Discount cannot be negative."})
        if dtype == MenuItem.DiscountType.PERCENT and dval > 100:
            raise serializers.ValidationError({"discount_value": "Percentage discount cannot exceed 100%."})
        if dtype == MenuItem.DiscountType.FIXED and dval > price:
            raise serializers.ValidationError({"discount_value": "Discount cannot be more than the price."})
        if dtype != MenuItem.DiscountType.NONE and dval == 0:
            raise serializers.ValidationError({"discount_value": "Enter a discount value or choose No discount."})
        comps = attrs.get("components")
        if comps is not None:
            ids = [c["inventory_item"].pk for c in comps]
            if len(ids) != len(set(ids)):
                raise serializers.ValidationError({"components": "Each ingredient can only be listed once."})
        return attrs

    def _save_components(self, item, comps):
        if comps is None:
            return
        item.components.all().delete()
        RecipeComponent.objects.bulk_create(
            [RecipeComponent(menu_item=item, inventory_item=c["inventory_item"], quantity=c["quantity"]) for c in comps]
        )

    @transaction.atomic
    def create(self, validated_data):
        comps = validated_data.pop("components", None)
        validated_data.pop("clear_thumbnail", None)
        item = super().create(validated_data)
        self._save_components(item, comps)
        return item

    @transaction.atomic
    def update(self, instance, validated_data):
        comps = validated_data.pop("components", None)
        clear = validated_data.pop("clear_thumbnail", False)
        new_thumb = validated_data.get("thumbnail")
        if (clear or new_thumb) and instance.thumbnail:
            instance.thumbnail.delete(save=False)
            if clear and not new_thumb:
                instance.thumbnail = None
        item = super().update(instance, validated_data)
        self._save_components(item, comps)
        return item


class OrderLineInputSerializer(serializers.Serializer):
    menu_item = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=1, max_value=50)


class PlaceOrderSerializer(serializers.Serializer):
    customer_name = serializers.CharField(max_length=100)
    customer_phone = serializers.RegexField(r"^[0-9+\-\s()]{7,20}$", required=False, allow_blank=True,
                                            error_messages={"invalid": "Enter a valid phone number."})
    order_type = serializers.ChoiceField(choices=Order.Type.choices, default=Order.Type.DINE_IN)
    table_number = serializers.CharField(max_length=20, required=False, allow_blank=True)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True)
    items = OrderLineInputSerializer(many=True)

    def validate_customer_name(self, value):
        if not value.strip():
            raise serializers.ValidationError("Please tell us your name.")
        return value

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("Add at least one dish to your order.")
        if len(value) > 40:
            raise serializers.ValidationError("That's a lot of dishes! Please split into smaller orders.")
        return value

    def validate(self, attrs):
        if attrs.get("order_type") == Order.Type.DINE_IN and not (attrs.get("table_number") or "").strip():
            raise serializers.ValidationError({"table_number": "Enter your table number for dine-in orders."})
        return attrs


class PublicCheckoutSerializer(PlaceOrderSerializer):
    payment_declared = serializers.BooleanField()
    expected_total = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    request_id = serializers.UUIDField()

    def validate_payment_declared(self, value):
        if not value:
            raise serializers.ValidationError("Make the transfer and confirm that you have paid before submitting.")
        return value


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = ["id", "menu_item", "name", "category_name", "unit_price", "original_price", "quantity", "line_total"]


class SaleSerializer(serializers.ModelSerializer):
    order_status = serializers.CharField(source="order.status", read_only=True)
    source = serializers.CharField(source="order.source", read_only=True)
    order_code = serializers.CharField(source="order.code", read_only=True)
    customer_name = serializers.CharField(source="order.customer_name", read_only=True)
    order_type = serializers.CharField(source="order.order_type", read_only=True)
    table_number = serializers.CharField(source="order.table_number", read_only=True)
    item_count = serializers.SerializerMethodField()
    confirmed_by_name = serializers.SerializerMethodField()
    payment_status_display = serializers.CharField(source="get_payment_status_display", read_only=True)
    payment_method_display = serializers.CharField(source="get_payment_method_display", read_only=True)

    class Meta:
        model = Sale
        fields = [
            "id", "order", "order_code", "customer_name", "order_type", "table_number", "item_count", "gross_amount",
            "discount_total", "subtotal", "vat_rate", "vat_amount", "total", "payment_status", "payment_status_display",
            "payment_method", "payment_method_display", "amount_tendered", "change_due", "payment_reference",
            "confirmed_by_name", "paid_at", "void_reason", "created_at",
            "source", "order_status", "cost_total", "estimated_profit",
        ]

    def get_item_count(self, obj):
        return sum(i.quantity for i in obj.order.items.all())

    def get_confirmed_by_name(self, obj):
        u = obj.confirmed_by
        return (u.get_full_name() or u.get_username()) if u else None


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    sale = SaleSerializer(read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    order_type_display = serializers.CharField(source="get_order_type_display", read_only=True)

    class Meta:
        model = Order
        fields = [
            "id", "code", "customer_name", "customer_phone", "order_type", "order_type_display", "table_number", "note",
            "status", "status_display", "items", "sale", "created_at", "updated_at", "source",
            "payment_claimed_at",
        ]


class PublicOrderSerializer(serializers.ModelSerializer):
    """What a customer sees when tracking an order (no staff details or phone)."""

    items = OrderItemSerializer(many=True, read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    payment_status = serializers.CharField(source="sale.payment_status", read_only=True)
    subtotal = serializers.DecimalField(source="sale.subtotal", max_digits=12, decimal_places=2, read_only=True)
    discount_total = serializers.DecimalField(source="sale.discount_total", max_digits=12, decimal_places=2, read_only=True)
    vat_rate = serializers.DecimalField(source="sale.vat_rate", max_digits=5, decimal_places=2, read_only=True)
    vat_amount = serializers.DecimalField(source="sale.vat_amount", max_digits=12, decimal_places=2, read_only=True)
    total = serializers.DecimalField(source="sale.total", max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = Order
        fields = [
            "code", "customer_name", "order_type", "table_number", "status", "status_display", "payment_status", "items",
            "subtotal", "discount_total", "vat_rate", "vat_amount", "total", "created_at",
        ]


class ConfirmPaymentSerializer(serializers.Serializer):
    payment_method = serializers.ChoiceField(choices=Sale.Method.choices)
    amount_tendered = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    payment_reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")


class InventoryItemSerializer(serializers.ModelSerializer):
    is_low = serializers.BooleanField(read_only=True)
    stock_value = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    unit_display = serializers.CharField(source="get_unit_display", read_only=True)
    used_in_count = serializers.IntegerField(read_only=True, required=False)
    unit_profit = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True, allow_null=True)
    profit_margin = serializers.DecimalField(max_digits=20, decimal_places=2, read_only=True, allow_null=True)
    opening_quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal(0), required=False, write_only=True)

    class Meta:
        model = InventoryItem
        fields = [
            "id", "name", "unit", "unit_display", "quantity", "reorder_level", "cost_per_unit", "supplier", "is_active",
            "is_low", "stock_value", "used_in_count", "updated_at", "kitchen_managed",
            "bar_quantity", "selling_price", "item_type", "unit_profit", "profit_margin", "opening_quantity",
        ]
        read_only_fields = ["quantity", "bar_quantity"]  # changed only through stock movements

    def validate(self, attrs):
        if self.instance and self.instance.movements.exists():
            if "unit" in attrs and attrs["unit"] != self.instance.unit:
                raise serializers.ValidationError({"unit": "Cannot change units after stock has been recorded."})
            if self.instance.kitchen_managed and attrs.get("kitchen_managed") is False:
                raise serializers.ValidationError({"kitchen_managed": "Kitchen-managed stock cannot switch back to order deductions."})
        for f in ("reorder_level", "cost_per_unit", "selling_price"):
            if attrs.get(f) is not None and attrs[f] < 0:
                raise serializers.ValidationError({f: "Cannot be negative."})
        return attrs


class StockAdjustSerializer(serializers.Serializer):
    location = serializers.ChoiceField(choices=["STORE", "BAR"], default="STORE")
    kind = serializers.ChoiceField(choices=[
        (StockMovement.Kind.RESTOCK, "Restock"), (StockMovement.Kind.WASTE, "Waste"),
        (StockMovement.Kind.ADJUSTMENT, "Adjustment"),
    ])
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3,
                                        help_text="Restock/waste: amount. Adjustment: the counted quantity on hand.")
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal(0), required=False, allow_null=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["location"] == "BAR":
            if attrs["kind"] == "RESTOCK":
                raise serializers.ValidationError({"kind": "Receive goods into the store, then issue them to the bar."})
            if not attrs.get("note", "").strip():
                raise serializers.ValidationError({"note": "Enter a reason for the bar adjustment."})
        if attrs["quantity"] < 0:
            raise serializers.ValidationError({"quantity": "Enter a positive number."})
        if attrs["kind"] != StockMovement.Kind.ADJUSTMENT and attrs["quantity"] == 0:
            raise serializers.ValidationError({"quantity": "Enter a quantity greater than zero."})
        return attrs


class StockMovementSerializer(serializers.ModelSerializer):
    item_name = serializers.SerializerMethodField()
    unit = serializers.SerializerMethodField()
    reference = serializers.SerializerMethodField()
    source_reference = serializers.SerializerMethodField()
    returnable_quantity = serializers.SerializerMethodField()
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    order_code = serializers.CharField(source="order.code", read_only=True, default=None)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = StockMovement
        fields = ["id", "item", "item_name", "unit", "kind", "kind_display", "change", "balance_after", "unit_cost", "note",
                  "order_code", "created_by_name", "created_at", "recipient", "reference", "source_issue", "source_reference", "returnable_quantity", "bar_change", "bar_balance_after"]

    def get_reference(self, obj):
        return f"ST-{obj.pk:06d}"

    def get_source_reference(self, obj):
        return f"ST-{obj.source_issue_id:06d}" if obj.source_issue_id else None

    def get_returnable_quantity(self, obj):
        if obj.kind not in (StockMovement.Kind.ISSUE, StockMovement.Kind.BAR_ISSUE):
            return None
        remaining = -obj.change - sum((r.change for r in obj.kitchen_returns.all()), Decimal(0))
        if obj.kind == StockMovement.Kind.BAR_ISSUE:
            remaining = min(remaining, obj.item.bar_quantity)
        return str(max(Decimal(0), remaining))

    def get_item_name(self, obj):
        return obj.item_name_snapshot or obj.item.name

    def get_unit(self, obj):
        return obj.unit_snapshot or obj.item.unit

    def get_created_by_name(self, obj):
        if obj.issuer_name:
            return obj.issuer_name
        u = obj.created_by
        return (u.get_full_name() or u.get_username()) if u else None


class StaffSerializer(serializers.ModelSerializer):
    role = serializers.ChoiceField(choices=StaffProfile.Role.choices, write_only=True, required=False)
    role_value = serializers.SerializerMethodField()
    password = serializers.CharField(write_only=True, required=False, min_length=8)
    phone = serializers.CharField(write_only=True, required=False, allow_blank=True)

    class Meta:
        model = User
        fields = ["id", "username", "first_name", "last_name", "email", "is_active", "role", "role_value", "phone",
                  "password", "last_login", "date_joined"]
        read_only_fields = ["last_login", "date_joined"]

    def get_role_value(self, obj):
        return role_of(obj)

    def validate(self, attrs):
        if not self.instance and not attrs.get("password"):
            raise serializers.ValidationError({"password": "Set an initial password (min 8 characters)."})
        if attrs.get("password"):
            from django.contrib.auth.password_validation import validate_password

            try:
                validate_password(attrs["password"], user=self.instance)
            except Exception as exc:  # django ValidationError
                raise serializers.ValidationError({"password": list(getattr(exc, "messages", [str(exc)]))})
        return attrs

    @transaction.atomic
    def create(self, validated):
        role = validated.pop("role", StaffProfile.Role.CASHIER)
        phone = validated.pop("phone", "")
        password = validated.pop("password")
        user = User(**validated)
        user.set_password(password)
        user.save()
        StaffProfile.objects.create(user=user, role=role, phone=phone)
        return user

    @transaction.atomic
    def update(self, user, validated):
        role = validated.pop("role", None)
        phone = validated.pop("phone", None)
        password = validated.pop("password", None)
        for k, v in validated.items():
            setattr(user, k, v)
        if password:
            from rest_framework.authtoken.models import Token
            Token.objects.filter(user=user).delete()
            user.set_password(password)
        user.save()
        profile, _ = StaffProfile.objects.get_or_create(user=user)
        if role:
            profile.role = role
        if phone is not None:
            profile.phone = phone
        profile.save()
        return user


class KitchenMovementSerializer(serializers.Serializer):
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal("0.001"))
    recipient = serializers.CharField(max_length=120)
    note = serializers.CharField(max_length=200)
    source_issue = serializers.IntegerField(required=False, min_value=1)


class DirectSaleLineSerializer(serializers.Serializer):
    expected_unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal(0), required=False)
    inventory_item = serializers.IntegerField(min_value=1, required=False)
    location = serializers.ChoiceField(choices=["STORE", "BAR"], default="BAR")
    name = serializers.CharField(max_length=120, required=False)
    quantity = serializers.IntegerField(min_value=1, max_value=10000)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"), required=False)
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal(0), required=False, allow_null=True)

    def validate(self, attrs):
        if not attrs.get("inventory_item") and (not attrs.get("name") or "unit_price" not in attrs):
            raise serializers.ValidationError("Enter a name and selling price for a non-inventory item.")
        if attrs.get("inventory_item") and any(k in attrs for k in ("unit_price", "unit_cost", "name")):
            raise serializers.ValidationError("Inventory sales use the saved item name, purchase cost and selling price.")
        return attrs


class DirectSaleSerializer(ConfirmPaymentSerializer):
    request_id = serializers.UUIDField()
    customer_name = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    items = DirectSaleLineSerializer(many=True, allow_empty=False, max_length=40)
