const crypto = require('crypto');

function getConfig() {
  const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();

  return {
    isProduction,
    serverKey,
    clientKey,
    apiBaseUrl: isProduction
      ? 'https://app.midtrans.com/snap/v1/transactions'
      : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    snapJsUrl: isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js'
  };
}

function isMidtransConfigured() {
  const { serverKey, clientKey } = getConfig();
  return (
    Boolean(serverKey) &&
    Boolean(clientKey) &&
    !serverKey.startsWith('SB-Mid-server-XXXX') &&
    !clientKey.startsWith('SB-Mid-client-XXXX')
  );
}

function getClientConfig() {
  const cfg = getConfig();
  return {
    configured: isMidtransConfigured(),
    clientKey: isMidtransConfigured() ? cfg.clientKey : null,
    isProduction: cfg.isProduction,
    snapJsUrl: cfg.snapJsUrl
  };
}

async function createSnapTransaction(booking, user) {
  if (!isMidtransConfigured()) {
    return {
      token: null,
      redirect_url: null,
      mode: 'sandbox_simulator'
    };
  }

  const cfg = getConfig();
  const authString = Buffer.from(`${cfg.serverKey}:`).toString('base64');

  const itemDetails = [
    {
      id: `SHOW-${booking.showtime_id}`,
      price: booking.seat_price,
      quantity: booking.seat_count,
      name: `${booking.movie_title} (${booking.seats.join(', ')})`.slice(0, 50)
    },
    {
      id: 'ADMIN-FEE',
      price: booking.admin_fee,
      quantity: 1,
      name: 'Biaya Layanan CinePass'
    }
  ];

  if (Array.isArray(booking.addons)) {
    for (const addon of booking.addons) {
      itemDetails.push({
        id: `FNB-${addon.id}`,
        price: addon.price,
        quantity: addon.qty,
        name: String(addon.name).slice(0, 50)
      });
    }
  }

  if (booking.discount_amount > 0) {
    itemDetails.push({
      id: `PROMO-${booking.promo_code || 'DISC'}`,
      price: -booking.discount_amount,
      quantity: 1,
      name: `Diskon Promo ${booking.promo_code || ''}`.trim()
    });
  }

  const payload = {
    transaction_details: {
      order_id: booking.booking_code,
      gross_amount: booking.total_price
    },
    item_details: itemDetails,
    customer_details: {
      first_name: user.name,
      email: user.email
    }
  };

  const res = await fetch(cfg.apiBaseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Basic ${authString}`
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      (data && data.error_messages && data.error_messages.join(', ')) ||
        'Gagal membuat transaksi Midtrans Snap.'
    );
  }

  return {
    token: data.token,
    redirect_url: data.redirect_url,
    mode: 'midtrans_snap'
  };
}

function verifyNotificationSignature({ order_id, status_code, gross_amount, signature_key }, overrideServerKey) {
  const serverKey = overrideServerKey !== undefined ? overrideServerKey : getConfig().serverKey;
  if (!serverKey) return true;
  if (!signature_key) return false;

  const raw = `${order_id}${status_code}${gross_amount}${serverKey}`;
  const expected = crypto.createHash('sha512').update(raw).digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  const providedBuf = Buffer.from(String(signature_key), 'hex');

  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

module.exports = {
  isMidtransConfigured,
  getClientConfig,
  createSnapTransaction,
  verifyNotificationSignature
};
