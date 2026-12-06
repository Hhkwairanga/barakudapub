from django.contrib import admin

from .models import Category, InventoryItem, MenuItem, Order, OrderItem, RecipeComponent, Sale, StaffProfile, StockMovement


class RecipeInline(admin.TabularInline):
    model = RecipeComponent
    extra = 0


@admin.register(MenuItem)
class MenuItemAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "price", "discount_type", "discount_value", "is_available", "is_featured")
    list_filter = ("category", "is_available", "discount_type")
    search_fields = ("name",)
    inlines = [RecipeInline]


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ("code", "customer_name", "order_type", "table_number", "status", "created_at")
    list_filter = ("status", "order_type")
    search_fields = ("code", "customer_name")
    inlines = [OrderItemInline]


@admin.register(Sale)
class SaleAdmin(admin.ModelAdmin):
    list_display = ("order", "total", "payment_status", "payment_method", "confirmed_by", "paid_at")
    list_filter = ("payment_status", "payment_method")


@admin.register(InventoryItem)
class InventoryItemAdmin(admin.ModelAdmin):
    list_display = ("name", "item_type", "quantity", "bar_quantity", "unit", "cost_per_unit", "selling_price")
    readonly_fields = ("quantity", "bar_quantity", "unit", "kitchen_managed")


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    list_display = ("id", "item", "kind", "change", "bar_change", "balance_after", "bar_balance_after", "recipient", "created_at")
    def has_add_permission(self, request):
        return False
    def has_change_permission(self, request, obj=None):
        return False
    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register([Category, StaffProfile])
