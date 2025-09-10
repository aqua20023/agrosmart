const mongoose = require('mongoose');
const { Schema } = mongoose;

const sensorSchema = new Schema({
  device: { type: Schema.Types.ObjectId, ref: 'Device', index: true },
  timestamp: { type: Date, default: Date.now, index: true },
  soil_moisture: Number,
  temperature: Number,
  humidity: Number,
  reservoir_level: Number,
  flow_rate: Number
}, { timestamps: true });

// compound index for queries: latest readings per device
sensorSchema.index({ device: 1, timestamp: -1 });

// optional: auto-delete sensor data after 90 days (use only if you want TTL)
sensorSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

module.exports = mongoose.model('SensorReading', sensorSchema);
