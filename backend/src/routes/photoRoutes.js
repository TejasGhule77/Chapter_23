const express = require('express');
const router = express.Router();
const photoController = require('../controllers/photoController');
const authenticate = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const upload = require('../middleware/upload');

// Customer photo endpoints (supports both /orders/:id/photos and /:id/photos)
router.post('/orders/:id/photos', authenticate, upload.array('photos', 20), photoController.uploadPhotos);
router.get('/orders/:id/photos', authenticate, photoController.getOrderPhotos);
router.post('/:id/photos', authenticate, upload.array('photos', 20), photoController.uploadPhotos);
router.get('/:id/photos', authenticate, photoController.getOrderPhotos);

router.delete('/photos/:id', authenticate, photoController.deletePhoto);
router.delete('/:id', authenticate, photoController.deletePhoto);

// Admin photo endpoints
router.patch('/admin/photos/:id/status', authenticate, requireAdmin, photoController.updatePhotoStatus);
router.patch('/admin/:id/status', authenticate, requireAdmin, photoController.updatePhotoStatus);
router.post('/admin/orders/:id/request-photos', authenticate, requireAdmin, photoController.requestAdditionalPhotos);
router.post('/admin/orders/:id/mark-photos-received', authenticate, requireAdmin, photoController.markCollectionReceived);

module.exports = router;
