const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const authenticate = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');

// Public catalog endpoint
router.get('/', productController.getProducts);

// Admin product management endpoints
router.get('/admin/all', authenticate, requireAdmin, productController.getAdminProducts);
router.post('/admin', authenticate, requireAdmin, productController.createProduct);
router.patch('/admin/:id', authenticate, requireAdmin, productController.updateProduct);
router.delete('/admin/:id', authenticate, requireAdmin, productController.deleteProduct);

module.exports = router;
