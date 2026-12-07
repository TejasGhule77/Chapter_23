const Product = require('../models/Product');
const { DEFAULT_PRODUCTS } = require('../services/seedService');
const { success, error } = require('../utils/response');

/**
 * Public: Get all active products
 */
async function getProducts(req, res, next) {
  try {
    let products = await Product.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();

    if (products.length === 0) {
      for (const p of DEFAULT_PRODUCTS) {
        await Product.updateOne({ slug: p.slug }, { $setOnInsert: p }, { upsert: true });
      }
      products = await Product.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();
    }

    return success(res, products);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Get all products (including inactive)
 */
async function getAdminProducts(req, res, next) {
  try {
    const products = await Product.find().sort({ sortOrder: 1, createdAt: 1 }).lean();
    return success(res, products);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Create a new product
 */
async function createProduct(req, res, next) {
  try {
    const { name, title, subtitle, description, price, image, isActive, sortOrder } = req.body;

    if (!name || price === undefined || Number(price) < 0) {
      return error(res, 'Valid product name and non-negative price are required.', 400);
    }

    const baseSlug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;

    const product = await Product.create({
      slug,
      name: name.trim(),
      title: (title || name).trim(),
      subtitle: (subtitle || '').trim(),
      description: (description || '').trim(),
      price: Number(price),
      image: (image || '').trim(),
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      sortOrder: Number(sortOrder) || 10,
    });

    return success(res, product, 'Product created successfully.', 201);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Update an existing product
 */
async function updateProduct(req, res, next) {
  try {
    const { name, title, subtitle, description, price, image, isActive, sortOrder } = req.body;
    const product = await Product.findById(req.params.id);

    if (!product) {
      return error(res, 'Product not found.', 404);
    }

    if (name !== undefined) product.name = String(name).trim();
    if (title !== undefined) product.title = String(title).trim();
    if (subtitle !== undefined) product.subtitle = String(subtitle).trim();
    if (description !== undefined) product.description = String(description).trim();
    if (price !== undefined) {
      const numPrice = Number(price);
      if (Number.isNaN(numPrice) || numPrice < 0) {
        return error(res, 'Price must be a non-negative number.', 400);
      }
      product.price = numPrice;
    }
    if (image !== undefined) product.image = String(image).trim();
    if (isActive !== undefined) product.isActive = Boolean(isActive);
    if (sortOrder !== undefined) product.sortOrder = Number(sortOrder);

    await product.save();
    return success(res, product, 'Product updated successfully.');
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Delete a product
 */
async function deleteProduct(req, res, next) {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) {
      return error(res, 'Product not found.', 404);
    }
    return success(res, null, 'Product deleted successfully.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getProducts,
  getAdminProducts,
  createProduct,
  updateProduct,
  deleteProduct,
};
