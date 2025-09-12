require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Device = require('../src/models/Device');
const Crop = require('../src/models/Crop');

async function seed() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("✅ Connected to MongoDB");

    // Clear old data
    await User.deleteMany({});
    await Device.deleteMany({});
    await Crop.deleteMany({});

    // Create a test user
    const user = await User.create({
      name: "Test Farmer",
      email: "farmer@example.com",
      phone: "9876543210",
      password_hash: "hashed_pw",
      farm_location: "Jorethang, South Sikkim"
    });

    // Create a test device linked to the user (with device_id)
    const device = await Device.create({
      user: user._id,
      device_id: "ESP32_001",        // ← Added this required field
      device_name: "ESP32-01",
      location: "North Field"
    });

    // Create crops
    await Crop.insertMany([
      { crop_name: "Tomato", optimal_moisture: { min: 30, max: 60 }, water_requirement_per_day: 2.5 },
      { crop_name: "Potato", optimal_moisture: { min: 40, max: 70 }, water_requirement_per_day: 3.0 },
      { crop_name: "Rice",   optimal_moisture: { min: 60, max: 80 }, water_requirement_per_day: 10.0 }
    ]);

    console.log("🌱 Seed completed!");
    console.log("User ID:", user._id.toString());
    console.log("Device ID:", device._id.toString());
    console.log("Device device_id:", device.device_id);

    await mongoose.disconnect();
    console.log("🔌 MongoDB disconnected");
  } catch (err) {
    console.error("❌ Seed error:", err);
    process.exit(1);
  }
}

seed();