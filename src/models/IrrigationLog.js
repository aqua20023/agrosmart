const mongoose = require('mongoose');
const { Schema } = mongoose;

const logSchema = new Schema({
  device: { type: Schema.Types.ObjectId, ref: 'Device', index: true },
  crop: { type: Schema.Types.ObjectId, ref: 'Crop' },
  timestamp_start: Date,
  timestamp_end: Date,
  water_dispensed: Number, // liters
  mode: { type: String, enum: ['AUTO', 'MANUAL'], default: 'AUTO' },
  status: { type: String, enum: ['COMPLETED', 'FAILED', 'ABORTED'], default: 'COMPLETED' }
}, { timestamps: true });

logSchema.index({ device: 1, timestamp_start: -1 });

module.exports = mongoose.model('IrrigationLog', logSchema);
