const mongoose = require('mongoose');
const { Schema } = mongoose;

const alertSchema = new Schema({
  device: { type: Schema.Types.ObjectId, ref: 'Device', index: true },
  type: { type: String, enum: ['LOW_RESERVOIR','IRRIGATION_DONE','DEVICE_OFFLINE','OTHER'], default: 'OTHER' },
  message: String,
  is_read: { type: Boolean, default: false }
}, { timestamps: true });

alertSchema.index({ device: 1, is_read: 1 });

module.exports = mongoose.model('Alert', alertSchema);
