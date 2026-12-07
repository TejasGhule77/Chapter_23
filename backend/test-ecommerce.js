/**
 * Chapter 23 — E-Commerce, Reviews, QR Payment & Security Verification Suite
 */

const fs = require('fs');
const path = require('path');
const app = require('./src/server');
const config = require('./src/config/env');
const { closeDatabase } = require('./src/config/database');
const User = require('./src/models/User');
const { Order } = require('./src/models/Order');
const { Review } = require('./src/models/Review');
const { Payment } = require('./src/models/Payment');
const Product = require('./src/models/Product');

const PORT = 5056;
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

async function req(endpoint, options = {}, token = null) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

async function uploadMultipart(endpoint, fields, files, token) {
  const boundary = '----C23Boundary' + Math.random().toString(36).substring(2);
  const parts = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  for (const f of files) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${f.fieldname}"; filename="${f.filename}"\r\nContent-Type: ${f.mimetype}\r\n\r\n`)
    );
    parts.push(f.buffer);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Authorization: `Bearer ${token}`,
    },
    body: Buffer.concat(parts),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

let passed = 0;
let failed = 0;
function assert(cond, name, info = '') {
  if (cond) {
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } else {
    console.error(`  ✗ [FAIL] ${name}: ${info}`);
    failed++;
  }
}

async function run() {
  console.log('\n======================================================');
  console.log(' Chapter 23 E-Commerce, Reviews & QR Payment Suite   ');
  console.log('======================================================\n');

  const server = await app.startServer(PORT);

  try {
    // Cleanup test data
    await User.deleteMany({ email: /@c23ecom\.test$/ });
    await Order.deleteMany({ customerEmail: /@c23ecom\.test$/ });
    await Review.deleteMany({ customerName: /^Ecom Test/ });

    // 1. Admin Login & Product Catalog
    const admLogin = await req('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: config.INITIAL_ADMIN_EMAIL, password: config.INITIAL_ADMIN_PASSWORD }),
    });
    const adminToken = admLogin.body.data?.token;
    assert(admLogin.status === 200 && adminToken, 'Admin login succeeds');

    const prodsRes = await req('/products');
    assert(prodsRes.status === 200 && prodsRes.body.data?.length >= 3, 'Public product catalog loads seeded editions');

    // 2. Customer Registration & Security Check
    const custReg = await req('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Ecom Test Customer',
        email: 'buyer@c23ecom.test',
        password: 'Password@123',
        confirmPassword: 'Password@123',
      }),
    });
    const custToken = custReg.body.data?.token;
    assert(custReg.status === 201 && custToken, 'Customer registers and logs in');

    const custProdAdmin = await req('/products/admin', {
      method: 'POST',
      body: JSON.stringify({ name: 'Hack Product', price: 1 }),
    }, custToken);
    assert(custProdAdmin.status === 403, 'Customer cannot access admin product creation (403)');

    // 3. Review Submission (Multiple Photos) -> PENDING -> Admin Approve -> Public -> Admin Delete (+ photo cleanup)
    const dummyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );

    const revSubmit = await uploadMultipart(
      '/reviews',
      {
        customerName: 'Ecom Test Customer',
        productId: 'classic-chapter',
        productName: 'Classic Chapter',
        rating: '5',
        reviewText: 'Absolutely loved the editorial quality and packaging!',
      },
      [
        { fieldname: 'photos', filename: 'rev1.png', mimetype: 'image/png', buffer: dummyPng },
        { fieldname: 'photos', filename: 'rev2.png', mimetype: 'image/png', buffer: dummyPng },
      ],
      custToken
    );
    const reviewId = revSubmit.body.data?._id;
    const uploadedPublicId = revSubmit.body.data?.images?.[0]?.publicId;
    assert(
      revSubmit.status === 201 &&
        revSubmit.body.data?.status === 'PENDING' &&
        revSubmit.body.data?.images?.length === 2,
      'Customer submits review with 2 photos; initial status is PENDING'
    );

    const publicBefore = await req('/reviews');
    assert(
      !publicBefore.body.data?.reviews?.some((r) => r._id === reviewId),
      'Pending review is NOT visible in public reviews list'
    );

    const custApproveTry = await req(
      `/reviews/admin/${reviewId}/status`,
      { method: 'PATCH', body: JSON.stringify({ status: 'APPROVED' }) },
      custToken
    );
    assert(custApproveTry.status === 403, 'Customer cannot approve reviews (403)');

    const admApproveRev = await req(
      `/reviews/admin/${reviewId}/status`,
      { method: 'PATCH', body: JSON.stringify({ status: 'APPROVED' }) },
      adminToken
    );
    assert(admApproveRev.status === 200 && admApproveRev.body.data?.status === 'APPROVED', 'Admin approves review');

    const publicAfter = await req('/reviews');
    assert(
      publicAfter.body.data?.reviews?.some((r) => r._id === reviewId) &&
        publicAfter.body.data?.summary?.averageRating > 0,
      'Approved review becomes publicly visible and updates average rating'
    );

    const admDelRev = await req(`/reviews/admin/${reviewId}`, { method: 'DELETE' }, adminToken);
    const localPhotoStillExists = uploadedPublicId
      ? fs.existsSync(path.join(__dirname, 'uploads', uploadedPublicId))
      : false;
    assert(
      admDelRev.status === 200 && !localPhotoStillExists,
      'Admin deletes review and removes uploaded photos from disk'
    );

    // 4. Cart Checkout -> ₹90 Delivery Charge -> Pending Admin Confirmation -> QR Hidden
    const checkoutRes = await req(
      '/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          products: [
            { productId: 'classic-chapter', quantity: 2 }, // 2 * 499 = 998
            { productId: 'love-archive', quantity: 1 }, // 1 * 799 = 799 -> Subtotal = 1797 + 90 = 1887
          ],
          deliveryAddress: {
            fullName: 'Ecom Test Customer',
            mobileNumber: '9876543210',
            email: 'buyer@c23ecom.test',
            addressLine: '23 Memory Lane, Koregaon Park',
            city: 'Pune',
            state: 'Maharashtra',
            pinCode: '411001',
          },
        }),
      },
      custToken
    );
    const orderId = checkoutRes.body.data?._id;
    assert(
      checkoutRes.status === 201 &&
        checkoutRes.body.data?.productSubtotal === 1797 &&
        checkoutRes.body.data?.deliveryCharge === 90 &&
        checkoutRes.body.data?.finalAmount === 1887 &&
        checkoutRes.body.data?.orderStatus === 'Pending Admin Confirmation' &&
        checkoutRes.body.data?.qrPayment === null,
      'Order placed with ₹90 delivery charge (₹1797 + ₹90 = ₹1887), Pending Admin Confirmation, and QR hidden'
    );

    // Customer tries to submit payment BEFORE admin confirmation -> blocked 403!
    const earlyPayRes = await uploadMultipart(
      `/payments/${orderId}/submit`,
      { transactionId: 'UPI99999999' },
      [{ fieldname: 'screenshot', filename: 'pay.png', mimetype: 'image/png', buffer: dummyPng }],
      custToken
    );
    assert(earlyPayRes.status === 403, 'Payment submission blocked (403) before admin confirmation');

    // 5. Admin Confirms Order -> QR Unlocked!
    const confirmRes = await req(`/orders/${orderId}/confirm`, { method: 'PATCH' }, adminToken);
    assert(
      confirmRes.status === 200 &&
        confirmRes.body.data?.orderStatus === 'Order Confirmed' &&
        confirmRes.body.data?.qrPayment?.qrImageUrl === '/public/images/payment-qr.jpg' &&
        confirmRes.body.data?.qrPayment?.finalAmount === 1887,
      'Admin confirms order; official QR code unlocked with exact ₹1887 final amount'
    );

    const custOrderAfterConfirm = await req(`/orders/${orderId}`, {}, custToken);
    assert(
      custOrderAfterConfirm.body.data?.qrPayment?.qrImageUrl === '/public/images/payment-qr.jpg',
      'Customer order detail now displays official QR payment details'
    );

    // 6. Customer Submits Payment Screenshot -> PAYMENT VERIFICATION PENDING (Not auto-paid!)
    const paySubmitRes = await uploadMultipart(
      `/payments/${orderId}/submit`,
      { transactionId: 'UPI1234567890' },
      [{ fieldname: 'screenshot', filename: 'upi_proof.png', mimetype: 'image/png', buffer: dummyPng }],
      custToken
    );
    const paymentId = paySubmitRes.body.data?.payment?._id;
    assert(
      paySubmitRes.status === 201 &&
        paySubmitRes.body.data?.payment?.paymentStatus === 'PAYMENT_VERIFICATION_PENDING' &&
        paySubmitRes.body.data?.order?.paymentStatus === 'Payment Verification Pending',
      'Customer uploads payment proof; status becomes Payment Verification Pending (not auto-paid)'
    );

    // Customer cannot approve own payment -> 403!
    const custSelfApprove = await req(
      `/payments/admin/${paymentId}/verify`,
      { method: 'PATCH', body: JSON.stringify({ action: 'APPROVE' }) },
      custToken
    );
    assert(custSelfApprove.status === 403, 'Customer cannot approve their own payment (403)');

    // 7. Admin Rejects Payment -> Customer Resubmits -> Admin Approves Payment -> Order Processing/Shipped/Delivered
    const rejectPayRes = await req(
      `/payments/admin/${paymentId}/verify`,
      { method: 'PATCH', body: JSON.stringify({ action: 'REJECT', reason: 'Unclear screenshot' }) },
      adminToken
    );
    assert(
      rejectPayRes.status === 200 &&
        rejectPayRes.body.data?.payment?.paymentStatus === 'REJECTED' &&
        rejectPayRes.body.data?.order?.paymentStatus === 'Payment Rejected',
      'Admin can reject payment proof with reason'
    );

    const resubmitPay = await uploadMultipart(
      `/payments/${orderId}/submit`,
      { transactionId: 'UPI9876543210' },
      [{ fieldname: 'screenshot', filename: 'upi_clear.png', mimetype: 'image/png', buffer: dummyPng }],
      custToken
    );
    const payment2Id = resubmitPay.body.data?.payment?._id;
    assert(resubmitPay.status === 201 && payment2Id, 'Customer resubmits clear payment proof');

    const approvePayRes = await req(
      `/payments/admin/${payment2Id}/verify`,
      { method: 'PATCH', body: JSON.stringify({ action: 'APPROVE' }) },
      adminToken
    );
    assert(
      approvePayRes.status === 200 &&
        approvePayRes.body.data?.payment?.paymentStatus === 'PAID' &&
        approvePayRes.body.data?.order?.paymentStatus === 'Paid' &&
        approvePayRes.body.data?.order?.orderStatus === 'Payment Approved',
      'Admin approves payment; order becomes Paid & Payment Approved'
    );

    const shipRes = await req(
      `/orders/${orderId}/status`,
      { method: 'PATCH', body: JSON.stringify({ status: 'Shipped' }) },
      adminToken
    );
    const deliverRes = await req(
      `/orders/${orderId}/status`,
      { method: 'PATCH', body: JSON.stringify({ status: 'Delivered' }) },
      adminToken
    );
    assert(
      shipRes.status === 200 &&
        deliverRes.status === 200 &&
        deliverRes.body.data?.orderStatus === 'Delivered',
      'Admin advances order tracking through Shipped -> Delivered'
    );

    // 8. Admin Rejects Separate Order -> QR Remains Hidden & Payment Blocked
    const order2Res = await req(
      '/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          products: [{ productId: 'heirloom-box', quantity: 1 }],
          deliveryAddress: {
            fullName: 'Ecom Test Customer',
            mobileNumber: '9876543210',
            email: 'buyer@c23ecom.test',
            addressLine: '23 Memory Lane',
            city: 'Pune',
            state: 'Maharashtra',
            pinCode: '411001',
          },
        }),
      },
      custToken
    );
    const order2Id = order2Res.body.data?._id;
    const rejectOrderRes = await req(
      `/orders/${order2Id}/reject`,
      { method: 'PATCH', body: JSON.stringify({ reason: 'Out of stock' }) },
      adminToken
    );
    const payRejectedOrder = await uploadMultipart(
      `/payments/${order2Id}/submit`,
      { transactionId: 'UPI000000' },
      [{ fieldname: 'screenshot', filename: 'pay.png', mimetype: 'image/png', buffer: dummyPng }],
      custToken
    );
    assert(
      rejectOrderRes.status === 200 &&
        rejectOrderRes.body.data?.orderStatus === 'Cancelled / Rejected' &&
        rejectOrderRes.body.data?.qrPayment === null &&
        payRejectedOrder.status === 403,
      'Rejected order keeps QR null and blocks payment submission (403)'
    );

    // Cleanup test artifacts
    await Payment.deleteMany({ orderId: { $in: [orderId, order2Id] } });
    await Order.deleteMany({ customerEmail: /@c23ecom\.test$/ });
    await User.deleteMany({ email: /@c23ecom\.test$/ });

    console.log(`\n======================================================`);
    console.log(` E-Commerce Test Results: ${passed} Passed, ${failed} Failed`);
    console.log(`======================================================\n`);
  } finally {
    if (server) server.close();
    await closeDatabase();
    process.exit(failed > 0 ? 1 : 0);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
