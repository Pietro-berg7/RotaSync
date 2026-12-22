export function calculateItemTotal(unitPriceSnapshot: number, quantity: number): number {
  const unitCents = Math.round(unitPriceSnapshot * 100);
  return (unitCents * quantity) / 100;
}

export function calculateOrderTotal(
  items: Array<{ unitPriceSnapshot: number; quantity: number }>
): number {
  const totalCents = items.reduce(
    (sum, item) => sum + Math.round(item.unitPriceSnapshot * 100) * item.quantity,
    0
  );
  return totalCents / 100;
}
