export async function reserveStock(code: string, quantity: number): Promise<string | null> {
  const available = await stock.available(code).catch(() => null);
  if (available === null) throw new Error("UnknownProduct");
  if (available < quantity) {
    logger.warn(`Low stock for ${code}: ${available} left`);
    return null;
  }
  return stock.reserve(code, quantity).catch(() => null);
}
