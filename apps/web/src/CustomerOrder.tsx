import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChefHat, Leaf, Drumstick, CheckCircle2 } from 'lucide-react';
import { FLOW, inr, type Ord } from './shared';

type PItem = { id: string; categoryId: string; name: string; description: string; price: number; vegetarian: boolean; imageUrl: string };
type Data = { restaurant: { name: string; branding: boolean }; table: number; categories: { id: string; name: string }[]; items: PItem[]; order: Ord | null; payments: { online: boolean; test: boolean } };

async function call<T>(path: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new Error('Cannot reach the server. Check your connection.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (HTTP ${r.status})`);
  return j as T;
}
function loadCheckout(): Promise<boolean> {
  if ((window as any).Razorpay) return Promise.resolve(true);
  return new Promise(res => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = () => res(true); s.onerror = () => res(false); document.body.appendChild(s); });
}

// Opened from the table QR code: browse menu, order, track, and pay online after the meal. No login needed.
export default function CustomerOrder({ restaurantId, table }: { restaurantId: string; table: number }) {
  const base = `/api/public/${restaurantId}/tables/${table}`;
  const [data, setData] = useState<Data | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState(''); const [q, setQ] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<Ord | null>(null);
  const [fatal, setFatal] = useState('');

  const refresh = useCallback(async () => {
    try { const d = await call<Data>(base); setData(d); setFatal(''); } catch (e) { setFatal(e instanceof Error ? e.message : 'Could not load the menu'); }
  }, [base]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 10000); return () => clearInterval(t); }, [refresh]);

  const items = useMemo(() => (data?.items ?? []).filter(i => i.name.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const cartTotal = (data?.items ?? []).reduce((a, i) => a + i.price * (cart[i.id] || 0), 0) * 1.05;
  const change = (id: string, d: number) => setCart(c => ({ ...c, [id]: Math.min(20, Math.max(0, (c[id] || 0) + d)) }));

  async function place() {
    const lines = Object.entries(cart).filter(([, qty]) => qty > 0).map(([itemId, qty]) => ({ itemId, qty }));
    if (!lines.length) { setErr('Add at least one item'); return; }
    setErr(''); setBusy(true);
    try { await call(`${base}/orders`, { items: lines, note }); setCart({}); setNote(''); setPaid(null); await refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not place the order'); } finally { setBusy(false); }
  }

  async function verify(payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
    try { const r = await call<{ order: Ord }>(`${base}/pay/verify`, payload); setPaid(r.order); await refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Payment could not be verified'); }
  }
  async function pay() {
    setErr(''); setBusy(true);
    try {
      const c = await call<{ gatewayOrderId: string; amount: number; keyId: string; test: boolean }>(`${base}/pay/create`, {});
      if (c.test) { // local test mode: no real money, simulates a successful payment
        await verify({ razorpay_order_id: c.gatewayOrderId, razorpay_payment_id: `pay_test_${Date.now()}`, razorpay_signature: 'test_signature' });
      } else {
        if (!(await loadCheckout())) throw new Error('Could not load the payment window. Please pay at the counter.');
        const rz = new (window as any).Razorpay({
          key: c.keyId, amount: c.amount, currency: 'INR', name: data?.restaurant.name, description: `Table ${table} bill`, order_id: c.gatewayOrderId,
          theme: { color: '#465632' }, handler: (r: any) => verify(r), modal: { ondismiss: () => setBusy(false) }
        });
        rz.on('payment.failed', () => setErr('Payment failed. You can try again or pay at the counter.'));
        rz.open();
      }
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not start the payment'); } finally { setBusy(false); }
  }

  if (fatal) return <main className="center"><ChefHat/><p>{fatal}</p><button className="solid" onClick={refresh}>Try again</button></main>;
  if (!data) return <main className="center"><div className="loader"/>Loading menu…</main>;
  const o = data.order;
  const step = o ? FLOW.indexOf(o.status) : -1;

  return <main className="cust">
    <header className="cust-head"><div className="brand"><span className="brand-icon"><ChefHat/></span><span>{data.restaurant.name}</span></div><span className="badge">Table {data.table}</span></header>

    {paid && <div className="menu-card paid-card"><CheckCircle2 size={34}/><h2>Payment received</h2><p className="small muted">Thank you! {inr(paid.total)} paid online for Table {paid.tableNumber}.</p></div>}

    {o && <div className="menu-card">
      <div className="cat-head"><h3>Your order{o.seq ? ` #${o.seq}` : ''}</h3><span className="badge">{o.status}</span></div>
      <div className="steps">{FLOW.map((s, i) => <span key={s} className={i <= step ? 'on' : ''}>{s}</span>)}</div>
      {o.items.map((i, k) => <div key={k} className="cat-head small"><span>{i.qty} × {i.name}</span><span>{inr(i.price * i.qty)}</span></div>)}
      <div className="cat-head" style={{ marginTop: 8 }}><b>Total <span className="muted small">incl. 5% tax</span></b><b className="price">{inr(o.total)}</b></div>
      {o.status === 'Served'
        ? data.payments.online
          ? <div className="actions"><button className="solid" disabled={busy} onClick={pay}>{busy ? 'Please wait…' : `Pay ${inr(o.total)} online`}</button></div>
          : <p className="small muted">Please pay at the counter.</p>
        : <p className="small muted">You can pay online here once your food has been served.</p>}
      {o.status === 'Served' && data.payments.test && <p className="small muted">Test mode: no real money is charged.</p>}
    </div>}

    {err && <div className="error" role="alert" style={{ marginTop: 12 }}>{err}</div>}

    <div className="menu-card">
      <h3>{o ? 'Add more items' : 'Menu'}</h3>
      <input placeholder="Search menu" value={q} onChange={e => setQ(e.target.value)}/>
      {items.length === 0 && <p className="small muted">No dishes available right now.</p>}
      {data.categories.map(c => {
        const list = items.filter(i => i.categoryId === c.id);
        return list.length ? <div key={c.id}><h4 className="cust-cat">{c.name}</h4>{list.map(i => <div key={i.id} className="item-row">
          {i.imageUrl && <img src={i.imageUrl} alt="" loading="lazy"/>}
          <div className="item-main"><div className="item-title"><span className={i.vegetarian ? 'veg' : 'nonveg'}>{i.vegetarian ? <Leaf size={14}/> : <Drumstick size={14}/>}</span>{i.name}</div>
            {i.description && <small>{i.description}</small>}<small>{inr(i.price)}</small></div>
          <div className="qty"><button type="button" className="ghost" onClick={() => change(i.id, -1)} aria-label={`Remove ${i.name}`}>−</button><b>{cart[i.id] || 0}</b><button type="button" className="ghost" onClick={() => change(i.id, 1)} aria-label={`Add ${i.name}`}>+</button></div>
        </div>)}</div> : null;
      })}
      <label>Special instructions (optional)<input value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="Less spicy, no onion…"/></label>
      <p><b>Total {inr(cartTotal)}</b> <span className="muted small">incl. 5% tax</span></p>
      <div className="actions"><button className="solid" style={{ width: '100%', justifyContent: 'center' }} disabled={busy || cartTotal === 0} onClick={place}>{o ? 'Add to my order' : 'Place order'}</button></div>
    </div>
    {data.restaurant.branding && <p className="small muted" style={{ textAlign: 'center' }}>Powered by KitchenPro</p>}
  </main>;
}
