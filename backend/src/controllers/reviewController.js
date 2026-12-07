const { Review, REVIEW_STATUSES } = require('../models/Review');
const Product = require('../models/Product');
const { uploadPhotoFile, deletePhotoFile } = require('../config/storage');
const { success, error } = require('../utils/response');

/**
 * Public: Get APPROVED reviews and rating averages
 */
async function getApprovedReviews(req, res, next) {
  try {
    const { productId } = req.query;
    const filter = { status: 'APPROVED' };
    if (productId && productId !== 'ALL') {
      filter.$or = [{ productId }, { productName: productId }];
    }

    const reviews = await Review.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    // Compute averages across all approved reviews
    const allApproved = await Review.find({ status: 'APPROVED' })
      .select('productId productName rating')
      .lean();

    let totalSum = 0;
    const byProduct = {};

    for (const r of allApproved) {
      totalSum += r.rating;
      const key = r.productName || r.productId;
      if (!byProduct[key]) {
        byProduct[key] = { productId: r.productId, productName: key, sum: 0, count: 0 };
      }
      byProduct[key].sum += r.rating;
      byProduct[key].count += 1;
    }

    const productStats = Object.values(byProduct).map((item) => ({
      productId: item.productId,
      productName: item.productName,
      count: item.count,
      averageRating: Number((item.sum / item.count).toFixed(1)),
    }));

    const overallAverage =
      allApproved.length > 0 ? Number((totalSum / allApproved.length).toFixed(1)) : 0;

    return success(res, {
      reviews,
      summary: {
        totalReviews: allApproved.length,
        averageRating: overallAverage,
        productStats,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Customer: Submit a review with optional multiple photos (defaults to PENDING)
 */
async function submitReview(req, res, next) {
  try {
    const { customerName, productId, productName, rating, reviewText } = req.body;

    const cleanName = (customerName || req.user.name || '').trim();
    const cleanReview = (reviewText || '').trim();
    const parsedRating = Number(rating);

    if (!cleanName) {
      return error(res, 'Customer name is required.', 400);
    }
    if (!productId && !productName) {
      return error(res, 'Please select a product to review.', 400);
    }
    if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return error(res, 'Rating must be between 1 and 5 stars.', 400);
    }
    if (!cleanReview || cleanReview.length < 3) {
      return error(res, 'Please enter a written review.', 400);
    }

    // Resolve product name if slug/id provided
    let resolvedProductId = (productId || productName).trim();
    let resolvedProductName = (productName || productId).trim();
    const foundProduct = await Product.findOne({
      $or: [
        { slug: resolvedProductId },
        { name: resolvedProductId },
        { title: resolvedProductId },
      ],
    }).lean();

    if (foundProduct) {
      resolvedProductId = foundProduct.slug || String(foundProduct._id);
      resolvedProductName = foundProduct.name || foundProduct.title;
    }

    const uploadedImages = [];
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const up = await uploadPhotoFile(file, 'chapter23/reviews');
        uploadedImages.push({
          url: up.url,
          publicId: up.publicId,
          storageType: up.storageType,
          originalName: file.originalname,
        });
      }
    }

    // Force status to PENDING regardless of any client input
    const review = await Review.create({
      customerId: req.user.id,
      customerName: cleanName,
      productId: resolvedProductId,
      productName: resolvedProductName,
      rating: parsedRating,
      reviewText: cleanReview,
      images: uploadedImages,
      status: 'PENDING',
    });

    return success(
      res,
      review,
      'Thank you! Your review has been submitted and will appear once approved by an administrator.',
      201
    );
  } catch (err) {
    next(err);
  }
}

/**
 * Customer: Get own submitted reviews
 */
async function getMyReviews(req, res, next) {
  try {
    const reviews = await Review.find({ customerId: req.user.id })
      .sort({ createdAt: -1 })
      .lean();
    return success(res, reviews);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: View all reviews (Pending, Approved, Rejected)
 */
async function getAdminReviews(req, res, next) {
  try {
    const { status } = req.query;
    const filter = {};
    if (status && REVIEW_STATUSES.includes(status)) {
      filter.status = status;
    }

    const reviews = await Review.find(filter)
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    return success(res, reviews);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Approve or reject a review
 */
async function updateReviewStatus(req, res, next) {
  try {
    const { status, adminNote } = req.body;

    if (!status || !REVIEW_STATUSES.includes(status)) {
      return error(res, `Invalid status. Permitted values: ${REVIEW_STATUSES.join(', ')}`, 400);
    }

    const review = await Review.findById(req.params.id);
    if (!review) {
      return error(res, 'Review not found.', 404);
    }

    review.status = status;
    if (adminNote !== undefined) review.adminNote = String(adminNote).trim();
    await review.save();

    return success(res, review, `Review marked as ${status}.`);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Delete a review and delete its uploaded photos from storage
 */
async function deleteReview(req, res, next) {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) {
      return error(res, 'Review not found.', 404);
    }

    // Delete all associated uploaded photos
    if (Array.isArray(review.images)) {
      for (const img of review.images) {
        await deletePhotoFile(img.publicId, img.storageType);
      }
    }

    await Review.findByIdAndDelete(req.params.id);
    return success(res, null, 'Review and associated photos deleted successfully.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getApprovedReviews,
  submitReview,
  getMyReviews,
  getAdminReviews,
  updateReviewStatus,
  deleteReview,
};
