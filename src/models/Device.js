const mongoose = require('mongoose');
const { Schema } = mongoose;

const deviceSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  device_name: String,
  location: String,
  last_active: Date
}, { timestamps: true });

module.exports = mongoose.model('Device', deviceSchema);
