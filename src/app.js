require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bodyParser = require('body-parser');
const cors = require('cors');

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
  console.log('MongoDB connected');

  // basic ingestion endpoint (for ESP32)
  app.post('/api/sensor-data', async (req, res) => {
    try {
      const { deviceId, soil_moisture, temperature, humidity, reservoir_level, flow_rate, timestamp } = req.body;
      // minimal validation
      if (!deviceId) return res.status(400).json({ error: 'deviceId required' });
      const reading = await SensorReading.create({
        device: deviceId,
        soil_moisture,
        temperature,
        humidity,
        reservoir_level,
        flow_rate,
        timestamp: timestamp ? new Date(timestamp) : Date.now()
      });
      // update device last_active
      await Device.findByIdAndUpdate(deviceId, { last_active: new Date() }).catch(()=>{});
      return res.json({ ok: true, id: reading._id });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'internal' });
    }
  });

  // get latest reading
  app.get('/api/readings/:deviceId/latest', async (req, res) => {
    try {
      const r = await SensorReading.findOne({ device: req.params.deviceId }).sort({ timestamp: -1 }).lean();
      res.json(r || {});
    } catch (err) {
      res.status(500).json({ error: 'internal' });
    }
  });

  app.listen(PORT, () => console.log(`Server running on ${PORT}`));
}

main().catch(err => {
  console.error('Startup error', err);
  process.exit(1);
});
