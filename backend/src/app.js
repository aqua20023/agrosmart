require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const mqtt = require('mqtt');

// Import models
const SensorReading = require('./models/SensorReading');
const Device = require('./models/Device');
const Alert = require('./models/Alert');
const IrrigationLog = require('./models/IrrigationLog');

const app = express();

// CORS configuration for development
const corsOptions = {
  origin: process.env.NODE_ENV === 'production' 
    ? ['http://localhost:3000', 'http://192.168.1.10:3000'] // Add your production URLs
    : true, // Allow all origins in development
  credentials: true
};

app.use(cors(corsOptions));
app.use(bodyParser.json());

// Serve static files from the React app in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../frontend/dist')));
}

const PORT = process.env.PORT || 4000;

// MQTT Configuration
const mqttOptions = {
  host: 'localhost',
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
    
    mqttClient.subscribe('agrosmart/+/sensors', (err) => {
      if (err) {
        console.error('❌ MQTT subscription error:', err);
      } else {
        console.log('📡 Subscribed to MQTT sensor data topics');
      }
    });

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

  mqttClient.on('message', async (topic, message) => {
    try {
      console.log(`📨 MQTT message received on topic: ${topic}`);
      
      const topicParts = topic.split('/');
      const deviceId = topicParts[1];
      const messageType = topicParts[2];
      
      const data = JSON.parse(message.toString());
      console.log(data)
      console.log(`📊 MQTT data from ${deviceId}:`, data);
      
      if (messageType === 'sensors') {
        await saveSensorData(deviceId, data);
      } else if (messageType === 'status') {
        await updateDeviceStatus(deviceId, data);
      }
      
    } catch (error) {
      console.error('❌ Error processing MQTT message:', error);
    }
  });

  // Helper functions
  async function saveSensorData(deviceId, data) {
    try {
      console.log('💾 Saving sensor data for device:', deviceId);
      
      const reading = await SensorReading.create({
        device: deviceId,
        soil_moisture: data.soil_moisture,
        temperature: data.temperature,
        humidity: data.humidity,
        reservoir_level: data.water_level || data.reservoir_level,
        flow_rate: data.flow_rate,
        timestamp: data.timestamp ? new Date(data.timestamp) : new Date()
      });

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

      // Check for alerts
      await checkAndCreateAlerts(deviceId, data);

      console.log(`✅ Sensor data saved for device: ${deviceId}, ID: ${reading._id}`);
      return reading;
    } catch (error) {
      console.error('❌ Error saving sensor data:', error);
      throw error;
    }
  }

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

  async function checkAndCreateAlerts(deviceId, data) {
    try {
      const device = await Device.findOne({ device_id: deviceId });
      if (!device) return;

      // Check for low reservoir level
      if (data.reservoir_level && data.reservoir_level < 30) {
        await Alert.create({
          device: device._id,
          type: 'LOW_RESERVOIR',
          message: `Low water level detected: ${data.reservoir_level}%`
        });
      }

      // Check for extreme soil moisture
      if (data.soil_moisture && data.soil_moisture < 20) {
        await Alert.create({
          device: device._id,
          type: 'OTHER',
          message: `Very low soil moisture: ${data.soil_moisture}%`
        });
      }
    } catch (error) {
      console.error('❌ Error creating alerts:', error);
    }
  }

  // API ROUTES
  
  // Dashboard data endpoint - NEW
  app.get('/api/dashboard', async (req, res) => {
    try {
      // Get latest readings from all devices
      const devices = await Device.find({ status: 'ONLINE' });
      
      let totalWaterUsed = 0;
      let avgSoilMoisture = 0;
      let avgTemperature = 0;
      let avgHumidity = 0;
      let waterLevel = 0;
      
      if (devices.length > 0) {
        // Get latest readings
        const latestReadings = await Promise.all(
          devices.map(device => 
            SensorReading.findOne({ device: device.device_id })
              .sort({ timestamp: -1 })
              .lean()
          )
        );
        
        // Calculate averages
        const validReadings = latestReadings.filter(r => r);
        if (validReadings.length > 0) {
          avgSoilMoisture = validReadings.reduce((sum, r) => sum + (r.soil_moisture || 0), 0) / validReadings.length;
          avgTemperature = validReadings.reduce((sum, r) => sum + (r.temperature || 0), 0) / validReadings.length;
          avgHumidity = validReadings.reduce((sum, r) => sum + (r.humidity || 0), 0) / validReadings.length;
          waterLevel = validReadings.reduce((sum, r) => sum + (r.reservoir_level || 0), 0) / validReadings.length;
        }
        
        // Get water usage from irrigation logs (last 24 hours)
        const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const irrigationLogs = await IrrigationLog.find({
          timestamp_start: { $gte: yesterday }
        });
        totalWaterUsed = irrigationLogs.reduce((sum, log) => sum + (log.water_dispensed || 0), 0);
      }
      
      res.json({
        tankLevel: 20000 - Math.round(waterLevel)*1000,
        // tankLevel: 15000,
        tankCapacity: 20000,
        waterIrrigated: Math.round(totalWaterUsed),
        waterRemaining: Math.round((5000 * waterLevel) / 100),
        cropWaterNeed: 800,
        efficiencyRate: 94.2,
        weatherData: {
          temperature: Math.round(avgTemperature),
          humidity: Math.round(avgHumidity),
          rainfall: 2.5,
          soilMoisture: Math.round(avgSoilMoisture),
          windSpeed: 12,
          visibility: 8.5
        },
        systemStatus: {
          status: devices.length > 0 ? 'online' : 'offline',
          devicesOnline: devices.length,
          lastIrrigation: '2 hours ago',
          nextSchedule: 'Tomorrow 6:00 AM'
        }
      });
    } catch (err) {
      console.error('❌ Error fetching dashboard data:', err);
      res.status(500).json({ error: 'internal server error' });
    }
  });

  // Get alerts - NEW
  app.get('/api/alerts', async (req, res) => {
    try {
      const alerts = await Alert.find({ is_read: false })
        .populate('device', 'device_name location')
        .sort({ createdAt: -1 })
        .limit(10);
      
      const formattedAlerts = alerts.map(alert => ({
        id: alert._id.toString(),
        type: alert.type === 'LOW_RESERVOIR' ? 'warning' : 
              alert.type === 'DEVICE_OFFLINE' ? 'danger' : 'info',
        title: getAlertTitle(alert.type),
        message: alert.message,
        timestamp: alert.createdAt,
        dismissible: true
      }));
      
      res.json(formattedAlerts);
    } catch (err) {
      console.error('❌ Error fetching alerts:', err);
      res.status(500).json({ error: 'internal server error' });
    }
  });

  // Dismiss alert - NEW
  app.post('/api/alerts/:alertId/dismiss', async (req, res) => {
    try {
      await Alert.findByIdAndUpdate(req.params.alertId, { is_read: true });
      res.json({ success: true });
    } catch (err) {
      console.error('❌ Error dismissing alert:', err);
      res.status(500).json({ error: 'internal server error' });
    }
  });

  // Motor control endpoint - NEW
  app.post('/api/motor/toggle', async (req, res) => {
    try {
      const { deviceId, isRunning, duration = 60 } = req.body;
      
      if (!deviceId) {
        return res.status(400).json({ error: 'deviceId is required' });
      }

      const command = {
        command: isRunning ? 'start' : 'stop',
        duration: duration,
        reason: 'Manual control from dashboard'
      };

      const commandTopic = `agrosmart/${deviceId}/control/irrigation`;
      
      if (mqttClient && mqttClient.connected) {
        mqttClient.publish(commandTopic, JSON.stringify(command));
        
        // Log the irrigation command
        const device = await Device.findOne({ device_id: deviceId });
        if (device) {
          await IrrigationLog.create({
            device: device._id,
            timestamp_start: new Date(),
            mode: 'MANUAL',
            status: 'COMPLETED'
          });
        }
        
        console.log(`💧 Motor command sent: ${command.command} for device ${deviceId}`);
        res.json({ 
          success: true, 
          message: 'Motor command sent',
          isRunning: command.command === 'start'
        });
      } else {
        res.status(503).json({ error: 'MQTT not connected' });
      }
      
    } catch (err) {
      console.error('Error controlling motor:', err);
      res.status(500).json({ error: 'internal server error' });
    }
  });

  function getAlertTitle(type) {
    switch (type) {
      case 'LOW_RESERVOIR': return 'Low Water Level';
      case 'DEVICE_OFFLINE': return 'Device Offline';
      case 'IRRIGATION_DONE': return 'Irrigation Complete';
      default: return 'System Alert';
    }
  }

  // EXISTING ENDPOINTS
  app.post('/api/sensor-data', async (req, res) => {
    try {
      console.log('📨 HTTP: Received request body:', req.body);
      
      const { deviceId, soil_moisture, temperature, humidity, reservoir_level, flow_rate, timestamp } = req.body;
      
      if (!deviceId) {
        console.log('❌ No deviceId provided');
        return res.status(400).json({ error: 'deviceId required' });
      }
      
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

  app.post('/api/irrigation/command', async (req, res) => {
    try {
      const { deviceId, command, duration } = req.body;
      
      if (!deviceId || !command) {
        return res.status(400).json({ error: 'deviceId and command are required' });
      }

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

  app.get('/api/health', (req, res) => {
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      mqtt: mqttClient && mqttClient.connected ? 'connected' : 'disconnected'
    });
  });

  // Serve React app for all other routes in production
  if (process.env.NODE_ENV === 'production') {
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, '../frontend/dist/index.html'));
    });
  }

  app.get('/', (req, res) => {
    res.json({ 
      message: 'AgroSmart API Server with MQTT',
      version: '1.0.0',
      endpoints: [
        'GET /api/health',
        'GET /api/dashboard',
        'GET /api/alerts',
        'POST /api/alerts/:id/dismiss',
        'POST /api/motor/toggle',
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