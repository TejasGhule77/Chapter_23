const User = require('../models/User');
const Product = require('../models/Product');
const config = require('../config/env');

const DEFAULT_PRODUCTS = [
  {
    slug: 'classic-chapter',
    name: 'Classic Chapter',
    title: 'The Classic Chapter',
    subtitle: '01 / THE ENTRY EDITION',
    description: 'Personalized magazine, numbered Chapter Card and digital edition.',
    price: 499,
    image: '/public/images/classic-magazine.webp',
    isActive: true,
    sortOrder: 1,
  },
  {
    slug: 'love-archive',
    name: 'Love Archive',
    title: 'The Love Archive',
    subtitle: '02 / THE SIGNATURE EDITION',
    description: 'Personalized magazine, sealed letter, photo strip and ribbon-wrapped presentation.',
    price: 799,
    image: '/public/images/love-magazine.webp',
    isActive: true,
    sortOrder: 2,
  },
  {
    slug: 'heirloom-box',
    name: 'Heirloom Box',
    title: "The Heirloom Box",
    subtitle: "03 / THE COLLECTOR'S EDITION",
    description: 'Long-form magazine, personal letter, memory ticket, future envelope, bookmark and gift packaging.',
    price: 1299,
    image: '/public/images/heirloom-magazine.webp',
    isActive: true,
    sortOrder: 3,
  },
];

/**
 * Ensures the initial admin user and default edition products are seeded in MongoDB
 */
async function seedInitialAdmin() {
  try {
    const adminEmail = (config.INITIAL_ADMIN_EMAIL || '').toLowerCase().trim();
    const adminPassword = config.INITIAL_ADMIN_PASSWORD || '';
    const adminName = config.INITIAL_ADMIN_NAME || 'Prachi Mohite';

    if (!adminEmail || !adminPassword) {
      console.warn('[Seed] Initial admin seeding skipped: configure INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD.');
    } else {
      let admin = await User.findOne({ email: adminEmail }).select('+password');

      if (!admin) {
        admin = new User({
          name: adminName,
          email: adminEmail,
          password: adminPassword,
          role: 'admin',
        });
        await admin.save();
        console.log(`[Seed] Initial admin created successfully: ${adminEmail} (Role: admin)`);
      } else {
        let needsSave = false;
        if (admin.role !== 'admin') {
          admin.role = 'admin';
          needsSave = true;
        }
        const matches = await admin.comparePassword(adminPassword);
        if (!matches) {
          admin.password = adminPassword;
          needsSave = true;
        }
        if (needsSave) {
          await admin.save();
          console.log(`[Seed] Admin updated to role: 'admin' and verified password: ${adminEmail}`);
        } else {
          console.log(`[Seed] Admin account verified: ${adminEmail}`);
        }
      }
    }

    // Seed default products if missing
    for (const prod of DEFAULT_PRODUCTS) {
      const exists = await Product.findOne({ slug: prod.slug });
      if (!exists) {
        await Product.create(prod);
      }
    }
  } catch (err) {
    console.error('[Seed] Error seeding initial data:', err.message);
  }
}

module.exports = {
  seedInitialAdmin,
  DEFAULT_PRODUCTS,
};
