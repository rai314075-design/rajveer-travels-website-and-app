import mongoose, { Schema, models, model } from "mongoose";

// Notification / activity-log stream — MongoDB again, since these are
// append-mostly, schema-loose event records rather than transactional data.

const NotificationSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ["BOOKING_CONFIRMED", "BOOKING_CANCELLED", "PAYMENT_FAILED", "TRIP_REMINDER", "OTHER", "ticket_sold", "ticket_cancelled", "new_complaint", "complaint_update", "role_changed", "conductor_assigned", "trip_departing_soon", "cancellation_requested", "cancellation_rejected", "refund_initiated", "refund_processed", "refund_failed"],
      required: true,
    },
    title: { type: String, default: "", maxlength: 160 },
    message: { type: String, required: true },
    read: { type: Boolean, default: false },
    link: { type: String, maxlength: 500 },
    busId: { type: String },
    tripId: { type: String },
    bookingId: { type: String },
    complaintId: { type: String },
    meta: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

export default models.Notification || model("Notification", NotificationSchema);
