export interface Booking {
  id: number;
  userId: number;
  paymentId: string;
  status: string;
}

export async function cancelBooking(bookingId: number, userId: number): Promise<Booking> {
  const booking = await bookings.find(bookingId).catch(() => undefined);
  if (!booking) throw new Error("BookingNotFound");
  if (booking.userId !== userId) throw new Error("NotAllowed");
  if (booking.status === "cancelled") throw new Error("AlreadyCancelled");
  try {
    await payments.refund(booking.paymentId);
  } catch {
    throw new Error("RefundFailed");
  }
  return bookings.update(bookingId, { status: "cancelled" });
}
