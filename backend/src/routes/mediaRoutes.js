const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const Media = require('../models/Media');
const { ACTIVE_UPLOAD_DIR } = require('../config/storage');

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

router.get('/:publicId', async (req, res, next) => {
  try {
    const publicId = path.basename(String(req.params.publicId || ''));
    if (!publicId) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }

    const media = await Media.findOne({ publicId }).select('mimeType data');
    if (media && media.data) {
      const buf = Buffer.isBuffer(media.data) ? media.data : Buffer.from(media.data);
      res.set({
        'Content-Type': media.mimeType || 'image/jpeg',
        'Content-Length': String(buf.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      });
      return res.status(200).send(buf);
    }

    const diskPath = path.join(ACTIVE_UPLOAD_DIR, publicId);
    if (fs.existsSync(diskPath)) {
      const ext = path.extname(publicId).toLowerCase();
      res.set({
        'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      });
      return res.sendFile(diskPath);
    }

    return res.status(404).json({ success: false, message: 'Media not found' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
