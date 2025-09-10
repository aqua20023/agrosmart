const mongoose = require('mongoose');
const { Schema } = mongoose;

const sensorReadingSchema = new Schema({
  device: { type: String, required: true }, // ESP32_001
  soil_moisture: Number,
  temperature: Number,
  humidity: Number,
  reservoir_level: Number,
  flow_rate: Number,
  timestamp: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('SensorReading', sensorReadingSchema);
