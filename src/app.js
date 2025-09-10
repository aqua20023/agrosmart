require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bodyParser = require('body-parser');
const cors = require('cors');

// Import models
const SensorReading = require('./models/SensorReading');
const Device = require('./models/Device');

const app = express();
app.use(cors());
app.use(bodyParser.json());

const PORT = process.env.PORT || 4000;

async function main() {
  await mongoose.connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
  });
  console.log('✅ MongoDB connected');

  // ESP32 sensor data ingestion endpoint
  app.post('/api/sensor-data', async (req, res) => {
    try {
      console.log('📨 Received request body:', req.body);
      
      const { deviceId, soil_moisture, temperature, humidity, reservoir_level, flow_rate, timestamp } = req.body;
      
      if (!deviceId) {
        console.log('❌ No deviceId provided');
        return res.status(400).json({ error: 'deviceId required' });
      }
      
      console.log('💾 Attempting to save sensor reading...');
      
      // Save sensor reading
      const reading = await SensorReading.create({
        device: deviceId,
        soil_moisture,
        temperature,
        humidity,
        reservoir_level,
        flow_rate,
        timestamp: timestamp ? new Date(timestamp) : Date.now()
      });
      
      console.log('✅ Sensor reading saved:', reading._id);
      console.log('📟 Attempting to update device...');
      
      // Update device status (create if doesn't exist)
      await Device.findOneAndUpdate(
        { device_id: deviceId },
        { 
          last_active: new Date(),
          status: 'ONLINE'
        },
        { 
          upsert: true,
          setDefaultsOnInsert: {
            device_name: `Device ${deviceId}`,
            location: 'Unknown'
          }
        }
      );
      
      console.log('✅ Device updated');
      
      return res.json({ ok: true, id: reading._id });
    } catch (err) {
      console.error('❌ Error in /api/sensor-data:', err);
      return res.status(500).json({ error: 'internal', details: err.message });
    }
  });

  // Get latest sensor reading for a device
  app.get('/api/readings/:deviceId/latest', async (req, res) => {
    try {
      console.log('📖 Getting latest reading for device:', req.params.deviceId);
      
      const reading = await SensorReading.findOne({ device: req.params.deviceId })
        .sort({ timestamp: -1 })
        .lean();
      
      console.log('📊 Latest reading found:', reading ? 'Yes' : 'No');
      res.json(reading || {});
    } catch (err) {
      console.error('❌ Error fetching latest reading:', err);
      res.status(500).json({ error: 'internal' });
    }
  });

  // Get sensor data history for a device
  app.get('/api/readings/:deviceId', async (req, res) => {
    try {
      const limit = parseInt(req.query.limit) || 100;
      console.log(`📖 Getting ${limit} readings for device:`, req.params.deviceId);
      
      const readings = await SensorReading.find({ device: req.params.deviceId })
        .sort({ timestamp: -1 })
        .limit(limit)
        .lean();
      
      console.log('📊 Readings found:', readings.length);
      res.json(readings);
    } catch (err) {
      console.error('❌ Error fetching readings:', err);
      res.status(500).json({ error: 'internal' });
    }
  });

  // Get all devices
  app.get('/api/devices', async (req, res) => {
    try {
      console.log('📱 Getting all devices');
      
      const devices = await Device.find({})
        .sort({ last_active: -1 })
        .lean();
      
      console.log('📱 Devices found:', devices.length);
      res.json(devices);
    } catch (err) {
      console.error('❌ Error fetching devices:', err);
      res.status(500).json({ error: 'internal' });
    }
  });

  // Get specific device info
  app.get('/api/devices/:deviceId', async (req, res) => {
    try {
      console.log('📱 Getting device info for:', req.params.deviceId);
      
      const device = await Device.findOne({ device_id: req.params.deviceId }).lean();
      
      if (!device) {
        return res.status(404).json({ error: 'Device not found' });
      }
      
      res.json(device);
    } catch (err) {
      console.error('❌ Error fetching device:', err);
      res.status(500).json({ error: 'internal' });
    }
  });

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
    });
  });

  // Root endpoint
  app.get('/', (req, res) => {
    res.json({ 
      message: 'AgroSmart API Server',
      version: '1.0.0',
      endpoints: [
        'GET /api/health',
        'POST /api/sensor-data',
        'GET /api/readings/:deviceId/latest',
        'GET /api/readings/:deviceId',
        'GET /api/devices',
        'GET /api/devices/:deviceId'
      ]
    });
  });

  app.listen(PORT, () => {
    console.log(`🚀 AgroSmart API Server running on port ${PORT}`);
    console.log(`📡 Health check: http://localhost:${PORT}/api/health`);
    console.log(`📖 API info: http://localhost:${PORT}/`);
  });
}

main().catch(err => {
  console.error('❌ Startup error:', err);
  process.exit(1);
});