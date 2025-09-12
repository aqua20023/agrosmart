const mongoose = require('mongoose');
const { Schema } = mongoose;

const userSchema = new Schema({
  name:{
     type: String,
     required: true 
    },
  phone:{ 
    type: String,
     unique: true,
      sparse: true
     },
  email: 
  { type: String,
     unique: true,
      sparse: true 
    },
  password_hash: {
     type: String,
      required: true 
    },
  farm_location: String
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
