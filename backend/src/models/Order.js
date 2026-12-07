const mongoose = require('mongoose');

const ORDER_STATUSES = [
  // Existing bespoke editorial statuses
  'Requested',
  'Under Review',
  'Confirmed',
  'Interview Pending',
  'Interview Scheduled',
  'Interview Completed',
  'Photos Pending',
  'Photos Received',
  'In Production',
  'Shipped',
  'Completed',
  'Cancelled',
  // E-Commerce tracking statuses
  'Order Placed',
  'Pending Admin Confirmation',
  'Order Confirmed',
  'Payment Pending',
  'Payment Verification Pending',
  'Payment Approved',
  'Processing',
  'Delivered',
  'Cancelled / Rejected',
];

const PAYMENT_STATUSES = [
  'Pending',
  'Awaiting Verification',
  'Paid',
  'Refunded',
  'Payment Pending',
  'Payment Verification Pending',
  'Payment Approved',
  'Payment Rejected',
];

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const deliveryAddressSchema = new mongoose.Schema(
  {
    fullName: { type: String, default: '', trim: true, maxlength: 120 },
    mobileNumber: { type: String, default: '', trim: true, maxlength: 20 },
    email: { type: String, default: '', lowercase: true, trim: true, maxlength: 160 },
    addressLine: { type: String, default: '', trim: true, maxlength: 500 },
    city: { type: String, default: '', trim: true, maxlength: 100 },
    state: { type: String, default: '', trim: true, maxlength: 100 },
    pinCode: { type: String, default: '', trim: true, maxlength: 15 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Order must belong to a user'],
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    orderType: {
      type: String,
      enum: ['bespoke', 'cart'],
      default: 'bespoke',
      index: true,
    },
    customerName: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
      maxlength: 100,
    },
    customerEmail: {
      type: String,
      required: [true, 'Customer email is required'],
      lowercase: true,
      trim: true,
      index: true,
    },
    occasion: {
      type: String,
      default: 'Personal Keepsake',
      trim: true,
      maxlength: 120,
    },
    edition: {
      type: String,
      required: [true, 'Edition or collection is required'],
      trim: true,
      maxlength: 250,
    },
    products: {
      type: [orderItemSchema],
      default: [],
    },
    productSubtotal: {
      type: Number,
      default: 0,
      min: 0,
    },
    deliveryCharge: {
      type: Number,
      default: 90,
      min: 0,
    },
    finalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    deliveryAddress: {
      type: deliveryAddressSchema,
      default: () => ({}),
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 4000,
    },
    internalNotes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 5000,
    },
    status: {
      type: String,
      enum: ORDER_STATUSES,
      default: 'Requested',
      index: true,
    },
    orderStatus: {
      type: String,
      enum: ORDER_STATUSES,
      default: 'Pending Admin Confirmation',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'Pending',
      index: true,
    },
    isConfirmedForPayment: {
      type: Boolean,
      default: false,
      index: true,
    },
    interviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Interview',
      default: null,
    },
    photosCount: {
      type: Number,
      default: 0,
    },
    approvedPhotosCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

orderSchema.pre('save', function () {
  if (!this.customerId && this.userId) {
    this.customerId = this.userId;
  }
});

// Composite indexes for common queries
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1, createdAt: -1 });

const Order = mongoose.model('Order', orderSchema);

module.exports = {
  Order,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  FIXED_DELIVERY_CHARGE: 90,
};
