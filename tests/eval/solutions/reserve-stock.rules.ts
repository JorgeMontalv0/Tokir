async function findAvailable(code: string): Promise<number | null> {
  try {
    return await stock.available(code)
  } catch {
    return null
  }
}

async function reserveStock(code: string, quantity: number): Promise<string | null> {
  const available = await findAvailable(code)
  if (available == null) {
    throw new Error('UnknownProduct')
  }
  if (available < quantity) {
    logger.warn(`Low stock for ${code}: ${available} left`)
    return null
  }
  try {
    return await stock.reserve(code, quantity)
  } catch {
    return null
  }
}

export { reserveStock }
