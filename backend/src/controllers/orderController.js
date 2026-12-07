const { Order, ORDER_STATUSES, PAYMENT_STATUSES, FIXED_DELIVERY_CHARGE } = require('../models/Order');
const Product = require('../models/Product');
const { Payment } = require('../models/Payment');
const { Interview } = require('../models/Interview');
const OrderStatusHistory = require('../models/OrderStatusHistory');
const { DEFAULT_PRODUCTS } = require('../services/seedService');
const { notifyUser } = require('../services/notificationService');
const { success, error } = require('../utils/response');

const OFFICIAL_QR_PAYMENT = {
  qrImageUrl: '/public/images/payment-qr.jpg',
  upiId: 'prachimohite1711-1@okicici',
  payeeName: 'Prachi Mohite',
};

function attachPaymentAccess(orderDoc) {
  if (!orderDoc) return orderDoc;
  const o = typeof orderDoc.toObject === 'function' ? orderDoc.toObject() : { ...orderDoc };
  const isCancelled =
    o.status === 'Cancelled' ||
    o.status === 'Cancelled / Rejected' ||
    o.orderStatus === 'Cancelled / Rejected' ||
    o.orderStatus === 'Cancelled';

  if (o.isConfirmedForPayment && !isCancelled) {
    o.qrPayment = {
      ...OFFICIAL_QR_PAYMENT,
      finalAmount: o.finalAmount || 0,
      productSubtotal: o.productSubtotal || 0,
      deliveryCharge: o.deliveryCharge ?? FIXED_DELIVERY_CHARGE,
    };
  } else {
    o.qrPayment = null;
  }
  return o;
}

/**
 * Customer creates an order (Cart Checkout OR Bespoke Enquiry)
 */
async function createOrder(req, res, next) {
  try {
    const {
      customerName,
      occasion,
      edition,
      notes,
      products,
      deliveryAddress,
    } = req.body;

    // CASE 1: E-Commerce Cart Checkout Order
    if (Array.isArray(products) && products.length > 0) {
      const addr = deliveryAddress || {};
      const fullName = String(addr.fullName || customerName || '').trim();
      const mobileNumber = String(addr.mobileNumber || '').trim();
      const email = String(addr.email || req.user.email || '').trim().toLowerCase();
      const addressLine = String(addr.addressLine || '').trim();
      const city = String(addr.city || '').trim();
      const state = String(addr.state || '').trim();
      const pinCode = String(addr.pinCode || '').trim();

      if (!fullName || !mobileNumber || !email || !addressLine || !city || !state || !pinCode) {
        return error(
          res,
          'Please complete all delivery details (Full Name, Mobile Number, Email, Address, City, State, and PIN Code).',
          400
        );
      }

      if (!/^\d{10,15}$/.test(mobileNumber.replace(/[\s+\-()]/g, ''))) {
        return error(res, 'Please enter a valid mobile number.', 400);
      }

      if (!/^\d{4,10}$/.test(pinCode.replace(/\s/g, ''))) {
        return error(res, 'Please enter a valid PIN code.', 400);
      }

      // Resolve products strictly from server-side catalog (never trust client price)
      const allDbProducts = await Product.find().lean();
      const resolvedItems = [];
      let productSubtotal = 0;

      for (const item of products) {
        const pid = String(item.productId || item.slug || item.name || '').trim();
        const qty = Math.max(1, parseInt(item.quantity, 10) || 1);

        let match = allDbProducts.find(
          (p) =>
            String(p._id) === pid ||
            p.slug === pid.toLowerCase() ||
            p.name.toLowerCase() === pid.toLowerCase() ||
            p.title.toLowerCase() === pid.toLowerCase()
        );

        if (!match) {
          match = DEFAULT_PRODUCTS.find(
            (p) =>
              p.slug === pid.toLowerCase() ||
              p.name.toLowerCase() === pid.toLowerCase() ||
              p.title.toLowerCase() === pid.toLowerCase()
          );
        }

        if (!match) {
          return error(res, `Selected product "${pid}" was not found in the catalog.`, 400);
        }

        const lineTotal = match.price * qty;
        productSubtotal += lineTotal;
        resolvedItems.push({
          productId: match._id ? String(match._id) : match.slug,
          name: match.title || match.name,
          price: match.price,
          quantity: qty,
          lineTotal,
        });
      }

      const deliveryCharge = FIXED_DELIVERY_CHARGE; // Fixed ₹90
      const finalAmount = productSubtotal + deliveryCharge;
      const editionSummary = resolvedItems.map((i) => `${i.name} × ${i.quantity}`).join(', ');

      const order = new Order({
        userId: req.user.id,
        customerId: req.user.id,
        orderType: 'cart',
        customerName: fullName,
        customerEmail: email,
        occasion: (occasion || 'Personal Keepsake').trim(),
        edition: editionSummary.slice(0, 240),
        products: resolvedItems,
        productSubtotal,
        deliveryCharge,
        finalAmount,
        deliveryAddress: {
          fullName,
          mobileNumber,
          email,
          addressLine,
          city,
          state,
          pinCode,
        },
        notes: (notes || '').trim(),
        status: 'Pending Admin Confirmation',
        orderStatus: 'Pending Admin Confirmation',
        paymentStatus: 'Payment Pending',
        isConfirmedForPayment: false,
      });

      await order.save();

      await OrderStatusHistory.create({
        orderId: order._id,
        changedByUserId: req.user.id,
        changedByRole: 'customer',
        newStatus: 'Pending Admin Confirmation',
        newPaymentStatus: 'Payment Pending',
        note: `Order placed (${editionSummary}). Subtotal: ₹${productSubtotal} + Delivery: ₹${deliveryCharge} = ₹${finalAmount}. Pending Admin Confirmation.`,
      });

      await notifyUser({
        userId: req.user.id,
        orderId: order._id,
        title: 'Order Placed — Pending Admin Confirmation',
        message: `Your order (${editionSummary}) for ₹${finalAmount} (incl. ₹${deliveryCharge} delivery) has been placed. Payment QR will unlock once an administrator confirms your order.`,
        type: 'order_received',
      });

      return success(res, attachPaymentAccess(order), 'Order placed! Pending Admin Confirmation.', 201);
    }

    // CASE 2: Legacy / Bespoke Editorial Order Request
    if (!occasion || !edition) {
      return error(res, 'Occasion and edition are required fields.', 400);
    }

    const name = (customerName && customerName.trim()) || req.user.name;

    // Check if edition matches a catalog price for optional subtotal display
    const matchedProduct = await Product.findOne({
      $or: [
        { name: { $regex: new RegExp(`^${edition.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
        { title: { $regex: new RegExp(`^${edition.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    }).lean();

    const subtotal = matchedProduct ? matchedProduct.price : 0;
    const deliveryCharge = FIXED_DELIVERY_CHARGE;
    const finalAmount = subtotal > 0 ? subtotal + deliveryCharge : 0;

    const order = new Order({
      userId: req.user.id,
      customerId: req.user.id,
      orderType: 'bespoke',
      customerName: name,
      customerEmail: req.user.email,
      occasion: occasion.trim(),
      edition: edition.trim(),
      productSubtotal: subtotal,
      deliveryCharge,
      finalAmount,
      notes: (notes || '').trim(),
      status: 'Requested',
      orderStatus: 'Pending Admin Confirmation',
      paymentStatus: 'Pending',
      isConfirmedForPayment: false,
    });

    await order.save();

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'customer',
      newStatus: 'Requested',
      newPaymentStatus: 'Pending',
      note: 'Order request submitted by customer.',
    });

    await notifyUser({
      userId: req.user.id,
      orderId: order._id,
      title: 'Order Request Received',
      message: `Your request for the "${order.edition}" edition has been received. Our editorial team will review your order details.`,
      type: 'order_received',
    });

    return success(res, attachPaymentAccess(order), 'Order request submitted successfully.', 201);
  } catch (err) {
    next(err);
  }
}

/**
 * Customer fetches their orders
 */
async function getMyOrders(req, res, next) {
  try {
    const orders = await Order.find({ userId: req.user.id })
      .populate('interviewId')
      .sort({ createdAt: -1 })
      .lean();

    // Attach latest payment submission for each order
    const orderIds = orders.map((o) => o._id);
    const payments = await Payment.find({ orderId: { $in: orderIds } })
      .sort({ createdAt: -1 })
      .lean();

    const paymentMap = {};
    for (const p of payments) {
      const k = String(p.orderId);
      if (!paymentMap[k]) paymentMap[k] = p;
    }

    const enriched = orders.map((o) => {
      const safeOrder = attachPaymentAccess(o);
      safeOrder.latestPayment = paymentMap[String(o._id)] || null;
      return safeOrder;
    });

    return success(res, enriched);
  } catch (err) {
    next(err);
  }
}

/**
 * Get single order details (ownership protected)
 */
async function getOrderById(req, res, next) {
  try {
    const order = await Order.findById(req.params.id)
      .populate('interviewId')
      .lean();

    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    if (req.user.role !== 'admin' && order.userId.toString() !== req.user.id) {
      return error(res, 'Access denied. You cannot view orders that do not belong to you.', 403);
    }

    const latestPayment = await Payment.findOne({ orderId: order._id })
      .sort({ createdAt: -1 })
      .lean();

    const safeOrder = attachPaymentAccess(order);
    safeOrder.latestPayment = latestPayment || null;

    return success(res, safeOrder);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Get all orders with optional filtering
 */
async function getAdminOrders(req, res, next) {
  try {
    const { status, paymentStatus, search } = req.query;
    const filter = {};

    if (status) {
      filter.$or = [{ status }, { orderStatus: status }];
    }
    if (paymentStatus) filter.paymentStatus = paymentStatus;
    if (search) {
      filter.$or = [
        { customerName: { $regex: search, $options: 'i' } },
        { customerEmail: { $regex: search, $options: 'i' } },
        { edition: { $regex: search, $options: 'i' } },
        { occasion: { $regex: search, $options: 'i' } },
      ];
    }

    const orders = await Order.find(filter)
      .populate('interviewId')
      .sort({ createdAt: -1 })
      .lean();

    const orderIds = orders.map((o) => o._id);
    const payments = await Payment.find({ orderId: { $in: orderIds } })
      .sort({ createdAt: -1 })
      .lean();
    const paymentMap = {};
    for (const p of payments) {
      const k = String(p.orderId);
      if (!paymentMap[k]) paymentMap[k] = p;
    }

    const enriched = orders.map((o) => ({
      ...attachPaymentAccess(o),
      latestPayment: paymentMap[String(o._id)] || null,
    }));

    return success(res, enriched);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Confirm an order (unlocks QR payment & triggers notifications)
 */
async function confirmOrder(req, res, next) {
  try {
    const { internalNote } = req.body || {};
    const order = await Order.findById(req.params.id);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    const prevStatus = order.orderStatus || order.status;
    order.isConfirmedForPayment = true;
    order.orderStatus = 'Order Confirmed';
    order.status = 'Confirmed';
    if (order.paymentStatus === 'Pending' || !order.paymentStatus) {
      order.paymentStatus = 'Payment Pending';
    }

    // Trigger interview workflow for bespoke orders
    if (order.orderType === 'bespoke') {
      let interview = await Interview.findOne({ orderId: order._id });
      if (!interview) {
        interview = await Interview.create({
          orderId: order._id,
          userId: order.userId,
          status: 'Pending',
          platform: 'Google Meet',
        });
      }
      order.interviewId = interview._id;
    }

    await order.save();

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'admin',
      previousStatus: prevStatus,
      newStatus: 'Order Confirmed',
      note: internalNote || 'Order confirmed by administrator. Payment QR unlocked for customer.',
    });

    const msg =
      order.finalAmount > 0
        ? `Your order "${order.edition}" has been confirmed! Please open your order details to scan the official UPI QR code and complete your payment of ₹${order.finalAmount}.`
        : `Your Chapter 23 order for "${order.edition}" has been confirmed! Please check your account for next steps.`;

    await notifyUser({
      userId: order.userId,
      orderId: order._id,
      title: 'Order Confirmed — Proceed to Payment',
      message: msg,
      type: 'order_confirmed',
    });

    return success(res, attachPaymentAccess(order), 'Order confirmed and QR payment unlocked.');
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Reject / Cancel an order (disables payment)
 */
async function rejectOrder(req, res, next) {
  try {
    const { reason } = req.body || {};
    const order = await Order.findById(req.params.id);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    const prevStatus = order.orderStatus || order.status;
    order.isConfirmedForPayment = false;
    order.orderStatus = 'Cancelled / Rejected';
    order.status = 'Cancelled / Rejected';
    await order.save();

    const note = reason ? `Order rejected/cancelled: ${reason}` : 'Order rejected/cancelled by administrator.';

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'admin',
      previousStatus: prevStatus,
      newStatus: 'Cancelled / Rejected',
      note,
    });

    await notifyUser({
      userId: order.userId,
      orderId: order._id,
      title: 'Order Cancelled / Rejected',
      message: `Your order "${order.edition}" was cancelled/rejected.${reason ? ` Reason: ${reason}` : ''}`,
      type: 'order_rejected',
    });

    return success(res, attachPaymentAccess(order), 'Order has been rejected/cancelled.');
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Update order status (supports both legacy & 10-step tracking statuses)
 */
async function updateOrderStatus(req, res, next) {
  try {
    const { status, orderStatus, internalNote } = req.body;
    const nextStatus = status || orderStatus;

    if (!nextStatus || !ORDER_STATUSES.includes(nextStatus)) {
      return error(
        res,
        `Invalid status. Permitted values: ${ORDER_STATUSES.join(', ')}`,
        400
      );
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    const previousStatus = order.status;
    order.status = nextStatus;
    order.orderStatus = nextStatus;

    // Unlock payment QR on confirmed statuses; lock on pending/cancelled
    if (
      [
        'Confirmed',
        'Order Confirmed',
        'Payment Pending',
        'Payment Verification Pending',
        'Payment Approved',
        'Processing',
        'Shipped',
        'Delivered',
        'In Production',
        'Completed',
      ].includes(nextStatus)
    ) {
      order.isConfirmedForPayment = true;
    } else if (['Cancelled', 'Cancelled / Rejected', 'Pending Admin Confirmation'].includes(nextStatus)) {
      order.isConfirmedForPayment = false;
    }

    // Trigger interview workflow for Confirmed / Interview Pending
    if (nextStatus === 'Confirmed' || nextStatus === 'Interview Pending' || nextStatus === 'Order Confirmed') {
      let interview = await Interview.findOne({ orderId: order._id });
      if (!interview) {
        interview = await Interview.create({
          orderId: order._id,
          userId: order.userId,
          status: 'Pending',
          platform: 'Google Meet',
        });
      }
      order.interviewId = interview._id;

      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: nextStatus === 'Order Confirmed' ? 'Order Confirmed — Proceed to Payment' : 'Order Confirmed — Schedule Your Interview',
        message:
          order.finalAmount > 0 && nextStatus === 'Order Confirmed'
            ? `Your order "${order.edition}" is confirmed! Open your order details to scan the UPI QR code and pay ₹${order.finalAmount}.`
            : `Your Chapter 23 order for "${order.edition}" has been confirmed! Please open your account for next steps.`,
        type: 'interview_invited',
      });
    } else if (nextStatus === 'Photos Pending') {
      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Photo & Memory Upload Requested',
        message: `Your video interview is complete! Please upload your memorable photographs and stories in your account.`,
        type: 'photos_requested',
      });
    } else if (nextStatus === 'In Production' || nextStatus === 'Processing') {
      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Order Processing Started',
        message: `Our team is actively preparing and crafting "${order.edition}".`,
        type: 'production_started',
      });
    } else if (nextStatus === 'Shipped') {
      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Your Edition Has Shipped',
        message: `Your Chapter 23 edition is on its way to you!`,
        type: 'magazine_shipped',
      });
    } else if (nextStatus === 'Completed' || nextStatus === 'Delivered') {
      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Order Delivered',
        message: `Your Chapter 23 edition has been delivered. Thank you for preserving your memories with us.`,
        type: 'order_completed',
      });
    } else if (nextStatus === 'Cancelled / Rejected' || nextStatus === 'Cancelled') {
      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Order Cancelled / Rejected',
        message: `Your order "${order.edition}" has been cancelled or rejected.`,
        type: 'order_rejected',
      });
    }

    await order.save();

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'admin',
      previousStatus,
      newStatus: nextStatus,
      note: internalNote || `Status changed from ${previousStatus} to ${nextStatus}`,
    });

    return success(res, attachPaymentAccess(order), `Order status updated to "${nextStatus}".`);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Update payment status
 */
async function updatePaymentStatus(req, res, next) {
  try {
    const { paymentStatus, internalNote } = req.body;

    if (!paymentStatus || !PAYMENT_STATUSES.includes(paymentStatus)) {
      return error(
        res,
        `Invalid payment status. Permitted values: ${PAYMENT_STATUSES.join(', ')}`,
        400
      );
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    const previousPaymentStatus = order.paymentStatus;
    order.paymentStatus = paymentStatus;
    if (paymentStatus === 'Paid' || paymentStatus === 'Payment Approved') {
      order.orderStatus = 'Payment Approved';
    }
    await order.save();

    await OrderStatusHistory.create({
      orderId: order._id,
      changedByUserId: req.user.id,
      changedByRole: 'admin',
      previousPaymentStatus,
      newPaymentStatus: paymentStatus,
      note: internalNote || `Payment status changed to ${paymentStatus}`,
    });

    if (paymentStatus === 'Paid' || paymentStatus === 'Payment Approved') {
      await notifyUser({
        userId: order.userId,
        orderId: order._id,
        title: 'Payment Confirmed',
        message: `Payment for your order "${order.edition}" has been verified and confirmed.`,
        type: 'payment_confirmed',
      });
    }

    return success(res, attachPaymentAccess(order), `Payment status updated to "${paymentStatus}".`);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Add internal notes to an order
 */
async function addInternalNotes(req, res, next) {
  try {
    const { internalNotes } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    order.internalNotes = internalNotes || '';
    await order.save();

    return success(res, attachPaymentAccess(order), 'Internal notes saved.');
  } catch (err) {
    next(err);
  }
}

/**
 * Get order status change history
 */
async function getOrderHistory(req, res, next) {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return error(res, 'Order not found.', 404);
    }

    if (req.user.role !== 'admin' && order.userId.toString() !== req.user.id) {
      return error(res, 'Access denied.', 403);
    }

    const history = await OrderStatusHistory.find({ orderId: req.params.id })
      .populate('changedByUserId', 'name email role')
      .sort({ createdAt: -1 })
      .lean();

    return success(res, history);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createOrder,
  getMyOrders,
  getOrderById,
  getAdminOrders,
  confirmOrder,
  rejectOrder,
  updateOrderStatus,
  updatePaymentStatus,
  addInternalNotes,
  getOrderHistory,
};
