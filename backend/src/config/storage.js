const os = require('os');
const fs = require('fs');
const path = require('path');
const cloudinary = require('cloudinary').v2;
const config = require('./env');
const Media = require('../models/Media');
const { connectDatabase, mongoose } = require('./database');

// Check if Cloudinary is configured
const isCloudinaryConfigured = Boolean(
  config.CLOUDINARY_CLOUD_NAME &&
  config.CLOUDINARY_API_KEY &&
  config.CLOUDINARY_API_SECRET
);

// Use /tmp on read-only serverless platforms (Vercel) if Cloudinary isn't configured
const ACTIVE_UPLOAD_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'chapter23_uploads')
  : config.UPLOAD_DIR;

try {
  if (!fs.existsSync(ACTIVE_UPLOAD_DIR)) {
    fs.mkdirSync(ACTIVE_UPLOAD_DIR, { recursive: true });
  }
} catch (err) {
  console.warn('[Storage] Could not create upload directory:', err.message);
}

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: config.CLOUDINARY_CLOUD_NAME,
    api_key: config.CLOUDINARY_API_KEY,
    api_secret: config.CLOUDINARY_API_SECRET,
    secure: true,
  });
  console.log('[Storage] Cloudinary initialized for photo storage.');
} else {
  console.log(`[Storage] Cloudinary credentials not detected; using persistent database media storage (disk mirror: ${ACTIVE_UPLOAD_DIR})`);
}

function normalizeMimeType(mimetype, ext) {
  const mime = String(mimetype || '').toLowerCase();
  if (mime === 'image/jpg' || mime === 'image/pjpeg') return 'image/jpeg';
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') return mime;
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Upload a file to Cloudinary or persist in MongoDB Media collection
 * @param {Object} file - Multer file object
 * @param {String} folder - Subfolder name e.g. 'chapter23/orders'
 */
async function uploadPhotoFile(file, folder = 'chapter23/orders') {
  if (!file || !file.buffer) {
    throw new Error('Invalid or empty image upload.');
  }

  if (isCloudinaryConfigured) {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
          transformation: [{ quality: 'auto', fetch_format: 'auto' }],
        },
        (error, result) => {
          if (error) return reject(error);
          if (!result || !result.secure_url) {
            return reject(new Error('Cloudinary upload did not return a secure URL.'));
          }
          resolve({
            url: result.secure_url,
            publicId: result.public_id,
            storageType: 'cloudinary',
            bytes: result.bytes,
            format: result.format,
          });
        }
      );

      uploadStream.on('error', reject);
      uploadStream.end(file.buffer);
    });
  }

  // Persistent fallback: MongoDB Media collection (+ local disk in non-serverless environments)
  const rawExt = path.extname(file.originalname || '').toLowerCase();
  const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(rawExt) ? rawExt : '.jpg';
  const mimeType = normalizeMimeType(file.mimetype, ext);
  const filename = `c23_${Date.now()}_${Math.random().toString(36).substring(2, 9)}${ext}`;

  if (mongoose.connection.readyState !== 1) {
    await connectDatabase();
  }

  await Media.create({
    publicId: filename,
    mimeType,
    size: file.size || file.buffer.length,
    folder,
    data: file.buffer,
  });

  if (!process.env.VERCEL) {
    try {
      if (!fs.existsSync(ACTIVE_UPLOAD_DIR)) {
        fs.mkdirSync(ACTIVE_UPLOAD_DIR, { recursive: true });
      }
      fs.writeFileSync(path.join(ACTIVE_UPLOAD_DIR, filename), file.buffer);
    } catch (diskErr) {
      console.warn('[Storage] Local disk mirror failed (database copy saved):', diskErr.message);
    }
  }

  return {
    url: `/api/media/${filename}`,
    publicId: filename,
    storageType: 'database',
    bytes: file.size || file.buffer.length,
    format: ext.replace('.', ''),
  };
}

/**
 * Delete a photo file from storage
 */
async function deletePhotoFile(publicId, storageType = 'local') {
  if (!publicId) return true;

  if (storageType === 'cloudinary' && isCloudinaryConfigured) {
    try {
      await cloudinary.uploader.destroy(publicId);
      return true;
    } catch (err) {
      console.error('[Storage] Error deleting from Cloudinary:', err.message);
      return false;
    }
  }

  // Database & local storage deletion
  try {
    if (mongoose.connection.readyState === 1) {
      await Media.deleteOne({ publicId });
    }
  } catch (err) {
    console.error('[Storage] Error deleting media from database:', err.message);
  }

  try {
    const filepath = path.join(ACTIVE_UPLOAD_DIR, publicId);
    if (fs.existsSync(filepath)) {
      fs.unlinkSync(filepath);
    }
    return true;
  } catch (err) {
    console.error('[Storage] Error deleting local file:', err.message);
    return false;
  }
}

module.exports = {
  ACTIVE_UPLOAD_DIR,
  isCloudinaryConfigured,
  uploadPhotoFile,
  deletePhotoFile,
};
