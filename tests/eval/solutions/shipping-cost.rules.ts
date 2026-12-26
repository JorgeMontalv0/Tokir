function basePrice(weight: number): number {
  if (weight <= 1) {
    return 5
  }
  if (weight <= 5) {
    return 9
  }
  return 20
}

function shippingCost(weight: number, country: string, isMember: boolean): number {
  if (weight <= 0) {
    throw new Error('InvalidWeight')
  }
  if (weight > 20) {
    throw new Error('TooHeavy')
  }
  let cost = basePrice(weight)
  if (country !== 'MX') {
    cost *= 2
  }
  if (!isMember) {
    return cost
  }
  if (country === 'MX' && weight <= 5) {
    return 0
  }
  return cost / 2
}

export { shippingCost }
