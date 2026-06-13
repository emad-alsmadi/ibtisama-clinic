import mongoose, { Schema } from 'mongoose';

const serviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, required: true },
    durationMinutes: { type: Number, required: true, min: 15 },
    priceEstimate: { type: Number, required: true, min: 0 },
    icon: { type: String, default: 'Stethoscope' },
    category: {
      type: String,
      enum: ['preventive', 'restorative', 'surgical', 'cosmetic', 'orthodontic', 'pediatric'],
      required: true,
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Service = mongoose.model('Service', serviceSchema);
