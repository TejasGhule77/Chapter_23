const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const authenticate = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const upload = require('../middleware/upload');

router.use(authenticate);

// Customer payment endpoints
router.post('/:orderId/submit', upload.single('screenshot'), paymentController.submitPaymentProof);
router.get('/order/:orderId', paymentController.getOrderPayments);

// Admin payment verification endpoints
router.get('/admin/all', requireAdmin, paymentController.getAllPaymentsAdmin);
router.patch('/admin/:id/verify', requireAdmin, paymentController.verifyPaymentAdmin);

module.exports = router;
