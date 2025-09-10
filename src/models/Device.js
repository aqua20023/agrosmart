const mongoose = require('mongoose');
const { Schema } = mongoose;

const deviceSchema = new Schema({
  device_id: { type: String, unique: true, required: true },
  device_name: { type: String, required: true },
  location: String,
  last_active: Date,
  status: { type: String, enum: ['ONLINE', 'OFFLINE'], default: 'OFFLINE' }
}, { timestamps: true });

module.exports = mongoose.model('Device', deviceSchema);