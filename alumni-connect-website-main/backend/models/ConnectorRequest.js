const mongoose = require('mongoose');

const connectorRequestSchema = new mongoose.Schema({
  domain: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  sampleUrl: {
    type: String,
    default: null,
    trim: true
  },
  platformName: {
    type: String,
    default: null,
    trim: true
  },
  requestCount: {
    type: Number,
    default: 1,
    min: 1
  },
  status: {
    type: String,
    enum: ['pending', 'reviewed', 'promoted'],
    default: 'pending'
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('ConnectorRequest', connectorRequestSchema);
