export interface LineItem {
  readonly id: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
}

export function calculateSubtotalCents(items: readonly LineItem[]): number {
  let subtotal = 0;

  for (const item of items) {
    if (item.quantity <= 0 || item.unitPriceCents < 0) {
      throw new RangeError(`Invalid line item: ${item.id}`);
    }
    subtotal += item.quantity * item.unitPriceCents;
  }

  return subtotal;
}
