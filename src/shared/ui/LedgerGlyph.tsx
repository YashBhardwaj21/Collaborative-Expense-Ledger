import { BedDouble, CarFront, Gamepad2, House, Plane, ReceiptText, ShoppingBasket, Users, Utensils, Zap } from "lucide-react";
import type { GroupType } from "../../database/types";

const groupIcons = { trip: Plane, flat: House, dining: Utensils, custom: Users };

export function GroupGlyph({ type }: { type: GroupType }) {
  const Icon = groupIcons[type];
  return <span className={`ledger-glyph group-glyph glyph-${type}`} aria-hidden="true"><Icon size={21} /></span>;
}

export function CategoryGlyph({ category }: { category: string }) {
  const name = category.toLowerCase();
  const [tone, Icon] =
    /hotel|stay|lodging|accommodation/.test(name) ? ["stay", BedDouble] :
    /travel|transport/.test(name) ? ["travel", CarFront] :
    /grocer/.test(name) ? ["groceries", ShoppingBasket] :
    /food|dining/.test(name) ? ["food", Utensils] :
    /utilit/.test(name) ? ["utilities", Zap] :
    /entertainment/.test(name) ? ["entertainment", Gamepad2] :
    ["other", ReceiptText];
  return <span className={`ledger-glyph glyph-${tone}`} aria-hidden="true"><Icon size={19} /></span>;
}
