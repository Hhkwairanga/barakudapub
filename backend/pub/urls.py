from django.urls import include, path
from rest_framework import routers

from . import views

router = routers.DefaultRouter()
router.register("categories", views.CategoryViewSet, basename="category")
router.register("menu-items", views.MenuItemViewSet, basename="menu-item")
router.register("orders", views.OrderViewSet, basename="order")
router.register("sales", views.SaleViewSet, basename="sale")
router.register("inventory", views.InventoryItemViewSet, basename="inventory")
router.register("staff", views.StaffViewSet, basename="staff")

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("menu/", views.PublicMenuView.as_view(), name="public-menu"),
    path("checkout/quote/", views.CheckoutQuoteView.as_view(), name="checkout-quote"),
    path("order/", views.PlaceOrderView.as_view(), name="place-order"),
    path("order/<str:code>/", views.TrackOrderView.as_view(), name="track-order"),
    path("auth/login/", views.LoginView.as_view(), name="login"),
    path("auth/logout/", views.LogoutView.as_view(), name="logout"),
    path("auth/me/", views.MeView.as_view(), name="me"),
    path("dashboard/", views.DashboardView.as_view(), name="dashboard"),
    path("", include(router.urls)),
]
