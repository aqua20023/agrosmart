const mongoose = require('mongoose');
const { Schema } = mongoose;

const cropSchema = new Schema({
  crop_name: { type: String, required: true },
  optimal_moisture: { min: Number, max: Number }, // percentage
  water_requirement_per_day: Number, // liters per plant / unit
  notes: String
}, { timestamps: true });

module.exports = mongoose.model('Crop', cropSchema);


