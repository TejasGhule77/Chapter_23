const mongoose = require('mongoose');

const REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];

const reviewImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    storageType: { type: String, enum: ['cloudinary', 'local', 'database'], default: 'local' },
    originalName: { type: String, default: '' },
  },
  { _id: false }
);

const reviewSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Review must belong to a customer'],
      index: true,
    },
    customerName: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
      maxlength: 100,
    },
    productId: {
      type: String,
      required: [true, 'Product selection is required'],
      trim: true,
      index: true,
    },
    productName: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      maxlength: 160,
    },
    rating: {
      type: Number,
      required: [true, 'Rating between 1 and 5 is required'],
      min: [1, 'Minimum rating is 1 star'],
      max: [5, 'Maximum rating is 5 stars'],
    },
    reviewText: {
      type: String,
      required: [true, 'Review description is required'],
      trim: true,
      maxlength: 2000,
    },
    images: {
      type: [reviewImageSchema],
      default: [],
    },
    status: {
      type: String,
      enum: REVIEW_STATUSES,
      default: 'PENDING',
      index: true,
    },
    adminNote: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

reviewSchema.index({ status: 1, createdAt: -1 });
reviewSchema.index({ productId: 1, status: 1, createdAt: -1 });

const Review = mongoose.model('Review', reviewSchema);

module.exports = {
  Review,
  REVIEW_STATUSES,
};
