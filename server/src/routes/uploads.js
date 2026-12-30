const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pipeline } = require('stream');
const { requireAuth } = require('../middleware/auth');
const Upload = require('../models/Upload');
const Task = require('../models/Task');
const Rca = require('../models/Rca');
const Project = require('../models/Project');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const { canViewProject } = require('../utils/permissions');
const { canViewRca } = require('../utils/rcaAccess');

const router = express.Router();

// Where files were written before they moved into MongoDB.
const legacyDir = path.join(__dirname, '..', '..', 'uploads');

const ALLOWED = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.txt', '.log', '.csv', '.md',
  '.json', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }, // 10MB
  defParamCharset: 'utf8',
  fileFilter: (req, file, cb) => {
    if (ALLOWED.has(path.extname(file.originalname).toLowerCase())) return cb(null, true);
    cb(Object.assign(new Error('This file type is not allowed'), { status: 400 }));
  },
});

const bucket = () =>
  new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'attachments' });

router.post('/', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No file uploaded' });
  }

  try {
    const filename = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
    await new Promise((resolve, reject) => {
      const stream = bucket().openUploadStream(filename);
      stream.on('finish', resolve).on('error', reject);
      stream.end(req.file.buffer);
    });
    await Upload.create({ filename, originalName: req.file.originalname, owner: req.user.userId });

    res.status(201).json({
      filename: req.file.originalname,
      url: `/uploads/${filename}`,
      size: req.file.size,
      mimeType: req.file.mimetype,
    });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// The uploader, or anyone who can see a task or RCA the file is attached to.
async function canDownload(filename, record, user) {
  if (record && String(record.owner) === user.userId) return true;
  const url = `/uploads/${filename}`;

  for (const task of await Task.find({ 'attachments.url': url }).select('project')) {
    const linked = await ProjectTaskLink.find({ task: task._id }).distinct('project');
    const projects = await Project.find({ _id: { $in: [task.project, ...linked] } });
    if (projects.some((p) => canViewProject(p, user))) return true;
  }
  for (const rca of await Rca.find({ 'attachments.url': url })) {
    if (await canViewRca(rca, user)) return true;
  }
  return false;
}

// Always sent as a download, never rendered on this origin.
router.get('/:filename', requireAuth, async (req, res) => {
  try {
    const { filename } = req.params;
    if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9]+)?$/.test(filename)) {
      return res.status(404).json({ message: 'File not found' });
    }
    const record = await Upload.findOne({ filename });
    if (!(await canDownload(filename, record, req.user))) {
      return res.status(404).json({ message: 'File not found' });
    }

    let source;
    if (record) {
      source = bucket().openDownloadStreamByName(filename);
    } else if (fs.existsSync(path.join(legacyDir, filename))) {
      source = fs.createReadStream(path.join(legacyDir, filename));
    } else {
      return res.status(404).json({ message: 'File not found' });
    }

    res.attachment(record ? record.originalName : filename);
    res.type('application/octet-stream');
    res.set('X-Content-Type-Options', 'nosniff');
    pipeline(source, res, (err) => {
      if (err) console.error('Download error:', err.message);
    });
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
