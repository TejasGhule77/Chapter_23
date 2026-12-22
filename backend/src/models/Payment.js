const mongoose = require('mongoose');

const PAYMENT_RECORD_STATUSES = [
  'PAYMENT_VERIFICATION_PENDING',
  'PAID',
  'REJECTED',
];

const paymentSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: [true, 'Payment must reference an order'],
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Payment must reference a customer'],
      index: true,
    },
    transactionId: {
      type: String,
      required: [true, 'UPI transaction / reference ID is required'],
      trim: true,
      maxlength: 120,
      index: true,
    },
    paymentScreenshot: {
      url: { type: String, required: true },
      publicId: { type: String, required: true },
      storageType: { type: String, enum: ['cloudinary', 'local', 'database'], default: 'local' },
      originalName: { type: String, default: '' },
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_RECORD_STATUSES,
      default: 'PAYMENT_VERIFICATION_PENDING',
      index: true,
    },
    rejectionReason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

paymentSchema.index({ orderId: 1, createdAt: -1 });

const Payment = mongoose.model('Payment', paymentSchema);

module.exports = {
  Payment,
  PAYMENT_RECORD_STATUSES,
};
