interface Booking {
  id: number
  userId: number
  paymentId: string
  status: string
}

async function findBooking(bookingId: number): Promise<Booking | null> {
  try {
    return (await bookings.find(bookingId)) ?? null
  } catch {
    return null
  }
}

async function cancelBooking(bookingId: number, userId: number): Promise<Booking> {
  const booking = await findBooking(bookingId)
  if (booking == null) {
    throw new Error('BookingNotFound')
  }
  if (booking.userId !== userId) {
    throw new Error('NotAllowed')
  }
  if (booking.status === 'cancelled') {
    throw new Error('AlreadyCancelled')
  }
  try {
    await payments.refund(booking.paymentId)
  } catch {
    throw new Error('RefundFailed')
  }
  return bookings.update(bookingId, { status: 'cancelled' })
}

export { Booking, cancelBooking }
