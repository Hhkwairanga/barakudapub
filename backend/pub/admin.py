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
    list_display = ("name", "quantity", "unit", "reorder_level", "cost_per_unit")


admin.site.register([Category, StaffProfile, StockMovement])
