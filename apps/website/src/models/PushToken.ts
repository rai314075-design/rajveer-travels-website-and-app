import mongoose, { Schema } from "mongoose";

const PushTokenSchema = new Schema({
  userId: { type: String, required: true, index: true },
  token: { type: String, required: true, unique: true },
  platform: { type: String, enum: ["ios", "android", "web"], required: true },
}, { timestamps: true });

export default mongoose.models.PushToken || mongoose.model("PushToken", PushTokenSchema);
