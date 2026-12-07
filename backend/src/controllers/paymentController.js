const { Payment } = require('../models/Payment');
const { Order } = require('../models/Order');
const OrderStatusHistory = require('../models/OrderStatusHistory');
const { uploadPhotoFile } = require('../config/storage');
const { notifyUser } = require('../services/notificationService');
const { success, error } = require('../utils/response');

/**
 * Customer: Submit UPI payment proof (screenshot + transaction ID)
 * Only permitted AFTER admin confirms the order!
 */
async function submitPaymentProof(req, res, next) {
  try {
    const { orderId } = req.params;
    const { transactionId } = req.body;

    const cleanTxnId = (transactionId || '').trim();
    if (!cleanTxnId || cleanTxnId.length < 4) {
      return error(res, 'Please enter a valid UPI transaction / reference ID.', 400);
    }

    if (!req.file) {
      return error(res, 'Please upload your payment screenshot (JPEG, PNG, or WebP).', 400);
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    // Strict ownership verification
    if (order.userId.toString() !== req.user.id && req.user.role !== 'admin') {
      return error(res, 'Access denied. You cannot submit payment for another customer order.', 403);
    }

    // Prevent payment submission before admin confirmation or on rejected orders
    if (
      !order.isConfirmedForPayment ||
      order.orderStatus === 'Pending Admin Confirmation' ||
      order.orderStatus === 'Cancelled / Rejected' ||
      order.status === 'Cancelled' ||
      order.status === 'Cancelled / Rejected'
    ) {
      return error(
        res,
        'Payment is only unlocked after an administrator confirms your order.',
        403
      );
    }

    if (order.paymentStatus === 'Paid' || order.paymentStatus === 'Payment Approved') {
      return error(res, 'This order has already been marked as Paid.', 400);
    }

    // Upload payment screenshot
    const uploadRes = await uploadPhotoFile(req.file, `chapter23/payments/${order._id}`);

    // Create Payment record (status ALWAYS starts at PAYMENT_VERIFICATION_PENDING)
    const payment = await Payment.create({
      orderId: order._id,
      customerId: order.userId,
      transactionId: cleanTxnId,
      paymentScreenshot: {
        url: uploadRes.url,
        publicId: uploadRes.publicId,
        storageType: uploadRes.storageType,
        originalName: req.file.originalname,
      },
      amount: order.finalAmount || 0,
      paymentStatus: 'PAYMENT_VERIFICATION_PENDING',
    });

    const prevStatus = order.orderStatus || order.status;
    const prevPayment = order.paymentStatus;

    order.orderStatus = 'Payment Verification Pending';
    order.paymentStatus = 'Payment Verification Pending';
    await order.save();

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'customer',
      previousStatus: prevStatus,
      newStatus: 'Payment Verification Pending',
      previousPaymentStatus: prevPayment,
      newPaymentStatus: 'Payment Verification Pending',
      note: `Payment proof submitted. UPI Ref: ${cleanTxnId}`,
    });

    await notifyUser({
      userId: order.userId,
      orderId: order._id,
      title: 'Payment Proof Received',
      message: `We received your payment screenshot (Ref: ${cleanTxnId}). Your payment is now pending verification by our team.`,
      type: 'payment_submitted',
    });

    return success(
      res,
      { payment, order },
      'Payment details submitted! Status is now Payment Verification Pending.',
      201
    );
  } catch (err) {
    next(err);
  }
}

/**
 * Customer / Admin: Get payments for a specific order
 */
async function getOrderPayments(req, res, next) {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    if (req.user.role !== 'admin' && order.userId.toString() !== req.user.id) {
      return error(res, 'Access denied.', 403);
    }

    const payments = await Payment.find({ orderId: order._id })
      .sort({ createdAt: -1 })
      .lean();

    return success(res, payments);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: List all payment submissions for verification
 */
async function getAllPaymentsAdmin(req, res, next) {
  try {
    const { status } = req.query;
    const filter = {};
    if (status) filter.paymentStatus = status;

    const payments = await Payment.find(filter)
      .populate('orderId', 'edition occasion finalAmount productSubtotal deliveryCharge orderStatus paymentStatus customerName customerEmail deliveryAddress')
      .populate('customerId', 'name email phone')
      .populate('verifiedBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    return success(res, payments);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Approve or Reject a submitted payment
 */
async function verifyPaymentAdmin(req, res, next) {
  try {
    const { action, reason } = req.body;
    if (!['APPROVE', 'REJECT'].includes(action)) {
      return error(res, 'Invalid action. Use APPROVE or REJECT.', 400);
    }

    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      return error(res, 'Payment record not found.', 404);
    }

    const order = await Order.findById(payment.orderId);
    if (!order) {
      return error(res, 'Associated order not found.', 404);
    }

    const prevStatus = order.orderStatus || order.status;
    const prevPay = order.paymentStatus;

    if (action === 'APPROVE') {
      payment.paymentStatus = 'PAID';
      payment.verifiedBy = req.user.id;
      payment.verifiedAt = new Date();
      payment.rejectionReason = '';
      await payment.save();

      order.paymentStatus = 'Paid';
      order.orderStatus = 'Payment Approved';
      await order.save();

      await OrderStatusHistory.create({
        orderId: order._id,
        changedByUserId: req.user.id,
        changedByRole: 'admin',
        previousStatus: prevStatus,
        newStatus: 'Payment Approved',
        previousPaymentStatus: prevPay,
        newPaymentStatus: 'Paid',
        note: `Payment approved by admin (Ref: ${payment.transactionId}).`,
      });

      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Payment Approved!',
        message: `Your payment of ₹${order.finalAmount} (Ref: ${payment.transactionId}) has been verified and approved. Your order is moving into processing.`,
        type: 'payment_confirmed',
      });

      return success(res, { payment, order }, 'Payment approved and marked as Paid.');
    }

    // REJECT
    const rejectNote = (reason || 'Transaction could not be verified. Please re-upload a clear screenshot and valid UPI reference ID.').trim();
    payment.paymentStatus = 'REJECTED';
    payment.rejectionReason = rejectNote;
    payment.verifiedBy = req.user.id;
    payment.verifiedAt = new Date();
    await payment.save();

    order.paymentStatus = 'Payment Rejected';
    order.orderStatus = 'Payment Pending';
    await order.save();

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'admin',
      previousStatus: prevStatus,
      newStatus: 'Payment Pending',
      previousPaymentStatus: prevPay,
      newPaymentStatus: 'Payment Rejected',
      note: `Payment rejected: ${rejectNote}`,
    });

    await notifyUser({
      userId: order.userId,
      orderId: order._id,
      title: 'Payment Verification Issue',
      message: `Your payment submission (Ref: ${payment.transactionId}) could not be verified: ${rejectNote}`,
      type: 'payment_rejected',
    });

    return success(res, { payment, order }, 'Payment rejected. Customer notified to resubmit.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  submitPaymentProof,
  getOrderPayments,
  getAllPaymentsAdmin,
  verifyPaymentAdmin,
};
