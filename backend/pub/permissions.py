from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import StaffProfile, role_of

ADMIN = StaffProfile.Role.ADMIN
CASHIER = StaffProfile.Role.CASHIER
KITCHEN = StaffProfile.Role.KITCHEN


class HasRole(BasePermission):
    roles = ()
    message = "You don't have permission for this action."

    def has_permission(self, request, view):
        return role_of(request.user) in self.roles


class IsAdmin(HasRole):
    roles = (ADMIN,)


class IsStaff(HasRole):
    roles = (ADMIN, CASHIER, KITCHEN)


class IsKitchen(HasRole):
    roles = (KITCHEN,)


class IsCashierOrAdmin(HasRole):
    roles = (ADMIN, CASHIER)


class StaffReadAdminWrite(BasePermission):
    def has_permission(self, request, view):
        role = role_of(request.user)
        if request.method in SAFE_METHODS:
            return role is not None
        return role == ADMIN
