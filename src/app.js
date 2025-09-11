require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bodyParser = require('body-parser');
const cors = require('cors');
const mqtt = require('mqtt'); // Add MQTT

// Import models
const SensorReading = require('./models/SensorReading');
const Device = require('./models/Device');

const app = express();
app.use(cors());
app.use(bodyParser.json());

const PORT = process.env.PORT || 4000;

// MQTT Configuration
const mqttOptions = {
  host: 'localhost', // Use localhost instead of IP
  port: 1883,
  clientId: 'agrosmart_backend_' + Math.random().toString(16).substr(2, 8)
};

let mqttClient;

async function main() {
  await mongoose.connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
  });
  console.log('✅ MongoDB connected');

  // Setup MQTT Connection
  mqttClient = mqtt.connect(mqttOptions);

  mqttClient.on('connect', () => {
    console.log('✅ Connected to MQTT broker at', mqttOptions.host);
    
    // Subscribe to sensor data from all devices
    mqttClient.subscribe('agrosmart/+/sensors', (err) => {
      if (err) {
        console.error('❌ MQTT subscription error:', err);
      } else {
        console.log('📡 Subscribed to MQTT sensor data topics');
      }
    });

    // Subscribe to device status
    mqttClient.subscribe('agrosmart/+/status', (err) => {
      if (err) {
        console.error('❌ MQTT status subscription error:', err);
      } else {
        console.log('📊 Subscribed to MQTT device status topics');
      }
    });
  });

  mqttClient.on('error', (error) => {
    console.error('❌ MQTT connection error:', error);
  });

  // Handle incoming MQTT messages
  mqttClient.on('message', async (topic, message) => {
    try {
      console.log(`📨 MQTT message received on topic: ${topic}`);
      
      // Parse topic to get device ID
      const topicParts = topic.split('/');
      const deviceId = topicParts[1]; // agrosmart/ESP32_001/sensors
      const messageType = topicParts[2];
      
      // Parse message
      const data = JSON.parse(message.toString());
      console.log(`📊 MQTT data from ${deviceId}:`, data);
      
      if (messageType === 'sensors') {
        // Save sensor data to database (same logic as HTTP endpoint)
        await saveSensorData(deviceId, data);
      } else if (messageType === 'status') {
        // Update device status
        await updateDeviceStatus(deviceId, data);
      }
      
    } catch (error) {
      console.error('❌ Error processing MQTT message:', error);
    }
  });

  // Helper function to save sensor data (used by both HTTP and MQTT)
  async function saveSensorData(deviceId, data) {
    try {
      console.log('💾 Saving sensor data for device:', deviceId);
      
      // Save sensor reading
      const reading = await SensorReading.create({
        device: deviceId,
        soil_moisture: data.soil_moisture,
        temperature: data.temperature,
        humidity: data.humidity,
        reservoir_level: data.water_level || data.reservoir_level,
        flow_rate: data.flow_rate,
        timestamp: data.timestamp ? new Date(data.timestamp) : new Date()
      });

      // Update device status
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

      console.log(`✅ Sensor data saved for device: ${deviceId}, ID: ${reading._id}`);
      return reading;
    } catch (error) {
      console.error('❌ Error saving sensor data:', error);
      throw error;
    }
  }

  // Helper function to update device status
  async function updateDeviceStatus(deviceId, data) {
    try {
      await Device.findOneAndUpdate(
        { device_id: deviceId },
        { 
          last_active: new Date(),
          status: data.status === 'online' ? 'ONLINE' : 'OFFLINE'
        },
        { 
          upsert: true,
          setDefaultsOnInsert: {
            device_name: `Device ${deviceId}`,
            location: 'Unknown'
          }
        }
      );
      console.log(`✅ Device status updated for: ${deviceId}`);
    } catch (error) {
      console.error('❌ Error updating device status:', error);
    }
  }

  // YOUR EXISTING HTTP ENDPOINTS (unchanged)
  
  // ESP32 sensor data ingestion endpoint
  app.post('/api/sensor-data', async (req, res) => {
    try {
      console.log('📨 HTTP: Received request body:', req.body);
      
      const { deviceId, soil_moisture, temperature, humidity, reservoir_level, flow_rate, timestamp } = req.body;
      
      if (!deviceId) {
        console.log('❌ No deviceId provided');
        return res.status(400).json({ error: 'deviceId required' });
      }
      
      // Use the same helper function
      const reading = await saveSensorData(deviceId, {
        soil_moisture,
        temperature,
        humidity,
        reservoir_level,
        flow_rate,
        timestamp
      });
      
      return res.json({ ok: true, id: reading._id });
    } catch (err) {
      console.error('❌ Error in /api/sensor-data:', err);
      return res.status(500).json({ error: 'internal', details: err.message });
    }
  });

  // Send irrigation command via MQTT
  app.post('/api/irrigation/command', async (req, res) => {
    try {
      const { deviceId, command, duration } = req.body;
      
      if (!deviceId || !command) {
        return res.status(400).json({ error: 'deviceId and command are required' });
      }

      // Send command via MQTT
      const irrigationCommand = {
        command: command,
        duration: duration || 60,
        reason: 'Manual command from API'
      };

      const commandTopic = `agrosmart/${deviceId}/control/irrigation`;
      
      if (mqttClient && mqttClient.connected) {
        mqttClient.publish(commandTopic, JSON.stringify(irrigationCommand));
        console.log(`💧 Irrigation command sent via MQTT: ${command} for device ${deviceId}`);
        res.json({ 
          success: true, 
          message: 'Command sent via MQTT',
          command: irrigationCommand
        });
      } else {
        res.status(503).json({ error: 'MQTT not connected' });
      }
      
    } catch (err) {
      console.error('Error sending irrigation command:', err);
      res.status(500).json({ error: 'internal server error' });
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

  // Health check endpoint (updated to show MQTT status)
  app.get('/api/health', (req, res) => {
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      mqtt: mqttClient && mqttClient.connected ? 'connected' : 'disconnected'
    });
  });

  // Root endpoint
  app.get('/', (req, res) => {
    res.json({ 
      message: 'AgroSmart API Server with MQTT',
      version: '1.0.0',
      endpoints: [
        'GET /api/health',
        'POST /api/sensor-data',
        'POST /api/irrigation/command',
        'GET /api/readings/:deviceId/latest',
        'GET /api/readings/:deviceId',
        'GET /api/devices',
        'GET /api/devices/:deviceId'
      ]
    });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 AgroSmart API Server running on port ${PORT}`);
    console.log(`📡 MQTT Broker: ${mqttOptions.host}:${mqttOptions.port}`);
    console.log(`📡 Health check: http://localhost:${PORT}/api/health`);
    console.log(`📡 External access: http://192.168.1.10:${PORT}/api/health`);
    console.log(`📖 API info: http://localhost:${PORT}/`);
  });
}

main().catch(err => {
  console.error('❌ Startup error:', err);
  process.exit(1);
});

// ab chalgya hai code
 