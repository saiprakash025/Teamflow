const mongoose = require('mongoose');

// One row per uploaded file. The bytes live in the "attachments" GridFS bucket.
const uploadSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true, unique: true },
    originalName: { type: String, required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Upload', uploadSchema);
