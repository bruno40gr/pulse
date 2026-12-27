export const orderBases = { fixed: 'Fixed price', hour: 'Per hour', day: 'Per day' }
export const orderTimings = { booking: 'At booking', completion: 'Upon completion', manual: 'Manually' }
export function orderPrice(v: Record<string,string>, units: string) {
  if (!Object.hasOwn(orderBases,v.orderBasis) || !Object.hasOwn(orderTimings,v.invoiceTiming) ||
      !/^\d{1,7}(\.\d{1,2})?$/.test(v.orderRate) || !/^[1-9]\d{0,5}$/.test(units)) return null
  const quantity = Number(units)
  if (v.orderBasis === 'fixed' && quantity !== 1) return null
  const rate = Math.round(Number(v.orderRate) * 100)
  const cents = Math.round(rate * quantity / (v.orderBasis === 'hour' ? 60 : 1))
  return cents > 0 && cents <= 999999999 ? { quantity, rate, cents, basis: v.orderBasis, timing: v.invoiceTiming, name: v.name } : null
}
