import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config.js';

// Online payment through Razorpay (UPI, cards, netbanking, wallets).
// - Keys set            -> real payments.
// - No keys, not production -> "test mode" so you can try the whole flow locally.
// - No keys, production -> online payment is switched off (customers pay at the counter).
export const gatewayConfigured = () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
export const testMode = () => !gatewayConfigured() && env.NODE_ENV !== 'production';
export const onlinePaymentEnabled = () => gatewayConfigured() || testMode();
export const TEST_SIGNATURE = 'test_signature';

export async function createGatewayOrder(amountPaise: number, receipt: string): Promise<{ id: string; keyId: string; test: boolean }> {
  if (testMode()) return { id: `order_test_${randomBytes(8).toString('hex')}`, keyId: 'rzp_test_local', test: true };
  const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: receipt.slice(0, 40) })
  });
  if (!response.ok) throw new Error(`Payment gateway error (HTTP ${response.status})`);
  const data = await response.json() as { id?: string };
  if (!data.id) throw new Error('Payment gateway returned no order id');
  return { id: data.id, keyId: env.RAZORPAY_KEY_ID, test: false };
}

// Razorpay signs "<order_id>|<payment_id>" with HMAC-SHA256 using the key secret.
export function signatureValid(orderId: string, paymentId: string, signature: string): boolean {
  if (testMode()) return signature === TEST_SIGNATURE && orderId.startsWith('order_test_');
  if (!gatewayConfigured()) return false;
  const expected = createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
