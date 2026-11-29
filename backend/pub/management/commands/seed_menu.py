import json
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.core.management.base import BaseCommand
from django.db import transaction

from pub.models import Category, InventoryItem, MenuItem, RecipeComponent, StockMovement

SEED_DIR = Path(settings.BASE_DIR) / "seed"

# A small starter inventory so stock tracking works out of the box (all optional).
DEMO_INVENTORY = [
    ("Rice (parboiled)", "kg", 50, 10, 1400),
    ("Chicken (portions)", "portion", 80, 20, 1800),
    ("Eggs", "pcs", 120, 30, 120),
    ("Plantain", "pcs", 60, 15, 250),
    ("Burger buns", "pcs", 40, 10, 300),
    ("Spaghetti", "pack", 30, 8, 900),
]
DEMO_RECIPES = {
    "Jollof rice": [("Rice (parboiled)", "0.25")],
    "Fried rice": [("Rice (parboiled)", "0.25")],
    "White rice": [("Rice (parboiled)", "0.25")],
    "Peppered chicken": [("Chicken (portions)", "1")],
    "Fried chicken": [("Chicken (portions)", "1")],
    "Indomie and egg": [("Eggs", "2")],
    "Classic burger": [("Burger buns", "1")],
    "Chicken burger": [("Burger buns", "1"), ("Chicken (portions)", "1")],
    "Plantain (fried)": [("Plantain", "1")],
    "Spaghetti Bolognaese": [("Spaghetti", "0.5")],
}


class Command(BaseCommand):
    help = "Load the Barakuda Pub menu (categories, dishes, prices and thumbnails) from seed/menu.json."

    def add_arguments(self, parser):
        parser.add_argument("--with-inventory", action="store_true", help="Also create starter inventory and recipes.")
        parser.add_argument("--update-prices", action="store_true", help="Overwrite prices of existing dishes.")

    @transaction.atomic
    def handle(self, *args, **opts):
        data = json.loads((SEED_DIR / "menu.json").read_text())
        created = 0
        for cat_data in data:
            cat, _ = Category.objects.get_or_create(
                name=cat_data["name"],
                defaults={"subtitle": cat_data["subtitle"], "icon": cat_data["icon"], "sort_order": cat_data["sort_order"]},
            )
            for order, item in enumerate(cat_data["items"]):
                price = item["price"]
                defaults = {
                    "price": Decimal(price or 0),
                    "sort_order": order,
                    # Sauces priced "with white rice" have no standalone price; admin sets it before selling.
                    "is_available": price is not None,
                    "description": "" if price is not None else "Served with white rice. Price on request.",
                }
                obj, was_created = MenuItem.objects.get_or_create(category=cat, name=item["name"], defaults=defaults)
                if was_created:
                    created += 1
                    thumb = SEED_DIR / "thumbnails" / f"dish-{item['thumb']:02d}.jpg"
                    if thumb.exists():
                        with thumb.open("rb") as fh:
                            obj.thumbnail.save(thumb.name, File(fh), save=True)
                elif opts["update_prices"] and price is not None:
                    obj.price = Decimal(price)
                    obj.save(update_fields=["price"])
        self.stdout.write(self.style.SUCCESS(f"Menu ready: {created} new dish(es)."))

        if opts["with_inventory"]:
            for name, unit, qty, reorder, cost in DEMO_INVENTORY:
                inv, new = InventoryItem.objects.get_or_create(
                    name=name, defaults={"unit": unit, "reorder_level": reorder, "cost_per_unit": cost}
                )
                if new:
                    inv.quantity = qty
                    inv.save(update_fields=["quantity"])
                    StockMovement.objects.create(item=inv, kind=StockMovement.Kind.RESTOCK, change=qty, balance_after=qty,
                                                 unit_cost=cost, note="Opening stock (seed)")
            for dish, parts in DEMO_RECIPES.items():
                item = MenuItem.objects.filter(name=dish).first()
                if not item:
                    continue
                for inv_name, q in parts:
                    RecipeComponent.objects.get_or_create(
                        menu_item=item, inventory_item=InventoryItem.objects.get(name=inv_name), defaults={"quantity": Decimal(q)}
                    )
            self.stdout.write(self.style.SUCCESS("Starter inventory and recipes ready."))
