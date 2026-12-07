const express = require('express');
const router = express.Router();
const reviewController = require('../controllers/reviewController');
const authenticate = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const upload = require('../middleware/upload');

// Public approved reviews
router.get('/', reviewController.getApprovedReviews);

// Customer routes
router.post('/', authenticate, upload.array('photos', 6), reviewController.submitReview);
router.get('/my-reviews', authenticate, reviewController.getMyReviews);

// Admin routes
router.get('/admin/all', authenticate, requireAdmin, reviewController.getAdminReviews);
router.patch('/admin/:id/status', authenticate, requireAdmin, reviewController.updateReviewStatus);
router.delete('/admin/:id', authenticate, requireAdmin, reviewController.deleteReview);

module.exports = router;
