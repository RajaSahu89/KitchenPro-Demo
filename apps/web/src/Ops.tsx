import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from './api';
import Menu from './Menu';
import Select from './Select';
import Onboarding from './Onboarding';
import { Home, Analytics } from './Home';
import { FLOW, WAITER_LIMIT, inr, isActive, when, type Ord, type PlanName, type Profile } from './shared';

type Tbl = { id: string; number: number; seats: number };
type MItem = { id: string; name: string; price: number; available: boolean };
type Waiter = { id: string; name: string; table: number | null };
const PLAN_ORDER: PlanName[] = ['free', 'starter', 'business', 'premium'];
const PLAN_PRICE: Record<PlanName, number> = { free: 0, starter: 1200, business: 3000, premium: 5000 };
const PLAN_FEATURES: Record<PlanName, string[]> = {
  free: ['20 tables', '2 waiters', 'Basic QR menu & orders', 'Online payment after the meal', 'Kitchen screen', 'KitchenPro branding'],
  starter: ['3 waiters', 'Unlimited products', 'Sales analytics'],
  business: ['4 waiters', 'Peak-hour detection'],
  premium: ['6 waiters', 'Demand forecast (estimate)', 'All features']
};
const TABS = [['home', 'Home'], ['menu', 'Menu'], ['tables', 'Tables & QR'], ['orders', 'Orders'], ['kitchen', 'Kitchen'], ['analytics', 'Analytics'], ['staff', 'Staff'], ['plans', 'Plans']];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function QR({ text }: { text: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(text, { width: 220, margin: 1 }).then(setSrc).catch(() => setSrc('')); }, [text]);
  return src ? <img src={src} alt="Table QR code" width={110} height={110}/> : null;
}

export default function Ops({ role }: { role: string }) {
  const mgr = role === 'owner' || role === 'manager';
  const canPay = mgr || role === 'waiter';
  const [tab, setTab] = useState(mgr ? 'home' : 'orders');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tables, setTables] = useState<Tbl[]>([]);
  const [orders, setOrders] = useState<Ord[]>([]);
  const [menu, setMenu] = useState<MItem[]>([]);
  const [waiters, setWaiters] = useState<Waiter[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string; email: string; role: string }[]>([]);
  const [err, setErr] = useState('');
  const [tn, setTn] = useState(''); const [seats, setSeats] = useState('4');
  const [ot, setOt] = useState(''); const [cart, setCart] = useState<Record<string, number>>({}); const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [wn, setWn] = useState(''); const [wt, setWt] = useState('');
  const tabs = TABS.filter(([k]) => mgr || ['orders', 'kitchen', 'menu', 'tables'].includes(k));

  const load = useCallback(async () => {
    try {
      setProfile(await api<Profile>('/api/ops/restaurant'));
      setTables(await api<Tbl[]>('/api/ops/tables')); setOrders(await api<Ord[]>('/api/ops/orders'));
      setMenu((await api<{ items: MItem[] }>('/api/menu')).items); setWaiters(await api<Waiter[]>('/api/ops/waiters'));
      if (mgr) setStaff(await api('/api/ops/staff'));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load'); }
  }, [mgr]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const run = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); await load(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong'); } };
  const setStatus = (o: Ord, status: string) => run(() => api(`/api/ops/orders/${o.id}`, { method: 'PATCH', body: JSON.stringify({ status }) }));
  const payOrder = (o: Ord, method: string) => run(() => api(`/api/ops/orders/${o.id}/pay`, { method: 'POST', body: JSON.stringify({ method }) }));
  const next = (o: Ord) => (FLOW.indexOf(o.status) >= 0 && FLOW.indexOf(o.status) < FLOW.length - 1 ? FLOW[FLOW.indexOf(o.status) + 1] : undefined);
  const openOrder = (n: number) => { setOt(String(n)); setTab('orders'); };

  if (!profile) return <div className="menu">{err ? <div className="error" role="alert">{err}</div> : <div className="center"><div className="loader"/></div>}</div>;
  if (!profile.onboarded && mgr) return <Onboarding profile={profile} onDone={p => { setProfile(p); load(); }}/>;
  const plan = profile.plan;

  const OrderCard = ({ o }: { o: Ord }) => {
    const mins = Math.round((Date.now() - +new Date(o.createdAt)) / 6e4), late = isActive(o) && o.status !== 'Served' && mins > 15;
    return <div className="menu-card" style={late ? { borderColor: '#e34d4d' } : undefined}>
      <div className="cat-head"><h3>{o.seq ? `#${o.seq} · ` : ''}Table {o.tableNumber}</h3><span className="badge">{o.status}</span></div>
      {o.items.map((i, k) => <div key={k} className="small">{i.qty} × {i.name}{i.note && <><br/><small className="muted">“{i.note}”</small></>}</div>)}
      {o.items.every(i => !i.note) && o.note && <p className="small muted">“{o.note}”</p>}
      {isActive(o) && <p className="small muted">{mins} min {late ? '⚠ delayed' : ''}{o.source === 'qr' ? ' · QR order' : ''}</p>}
      <div className="actions" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <b className="price">{inr(o.total)}</b><span className="small muted">incl. 5% tax · {o.paymentStatus === 'Paid' ? `Paid (${o.paymentMethod})` : 'Unpaid'}</span>
      </div>
      <div className="actions" style={{ flexWrap: 'wrap' }}>
        {o.status === 'Served' ? (canPay ? ['Cash', 'UPI', 'Card'].map(m => <button key={m} className="ghost" onClick={() => payOrder(o, m)}>{m}</button>) : <span className="small muted">Waiting for payment</span>)
          : next(o) && isActive(o) && <button className="solid" onClick={() => setStatus(o, next(o)!)}>→ {next(o)}</button>}
        {isActive(o) && canPay && <button className="ghost" onClick={() => window.confirm('Cancel this order?') && setStatus(o, 'Cancelled')}>Cancel</button>}
      </div>
    </div>;
  };

  const shown = orders.filter(o => !search || String(o.seq) === search || String(o.tableNumber) === search).slice(0, 60);
  const limit = WAITER_LIMIT[plan];

  return (
    <div className="menu">
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}</button>)}</div>
      {err && tab !== 'menu' && <div className="error" role="alert" style={{ marginTop: 12 }}>{err}</div>}

      {tab === 'home' && mgr && <Home orders={orders} goPlans={() => setTab('plans')}
        onDemo={() => run(() => api('/api/ops/demo', { method: 'POST', body: '{}' }))} onClearDemo={() => run(() => api('/api/ops/demo', { method: 'DELETE' }))}/>}

      {tab === 'menu' && <Menu role={role}/>}

      {tab === 'tables' && <>
        {mgr && <form className="menu-card inline-form" onSubmit={e => { e.preventDefault(); run(async () => { await api('/api/ops/tables', { method: 'POST', body: JSON.stringify({ number: Number(tn), seats: Number(seats) }) }); setTn(''); }); }}>
          <input value={tn} onChange={e => setTn(e.target.value)} inputMode="numeric" placeholder="Table no."/>
          <input value={seats} onChange={e => setSeats(e.target.value)} inputMode="numeric" placeholder="Seats"/>
          <button className="solid">Add table</button></form>}
        {tables.length === 0 && <p className="muted">No tables yet.</p>}
        <p className="small muted">Green = free, red = occupied (taken from active orders, so a refresh never frees an occupied table). Customers scan the QR code to order and pay.</p>
        <div className="grid">{tables.map(t => {
          const o = orders.find(x => x.tableNumber === t.number && isActive(x));
          const url = `${window.location.origin}/t/${profile.id}/${t.number}`;
          return <div key={t.id} className={`menu-card tbl ${o ? 'occ' : 'free'}`}>
            <div className="cat-head"><h3>Table {String(t.number).padStart(2, '0')}</h3><span className={o ? 'badge busy' : 'badge'}>{o ? 'Occupied' : 'Free'}</span></div>
            <p className="small muted">{o ? `${inr(o.total)} · ${o.items.reduce((a, i) => a + i.qty, 0)} items · ${when(o.createdAt)}${o.waiter ? ' · ' + o.waiter : ''}` : `${t.seats} seats · Available`}</p>
            <QR text={url}/>
            <div className="actions" style={{ flexWrap: 'wrap' }}>
              <a className="ghost" href={url} target="_blank" rel="noreferrer">Open menu</a>
              {canPay && <button className="ghost" onClick={() => openOrder(t.number)}>Take order</button>}
              {mgr && <button className="ghost" onClick={() => window.confirm(`Delete table ${t.number}?`) && run(() => api(`/api/ops/tables/${t.id}`, { method: 'DELETE' }))}>Delete</button>}
            </div></div>;
        })}</div></>}

      {tab === 'orders' && <>
        {canPay && <form className="menu-card" onSubmit={e => { e.preventDefault(); const items = Object.entries(cart).filter(([, q]) => q > 0).map(([itemId, qty]) => ({ itemId, qty }));
          run(async () => { await api('/api/ops/orders', { method: 'POST', body: JSON.stringify({ tableNumber: Number(ot), items, note }) }); setCart({}); setNote(''); }); }}>
          <h3>New order</h3>
          <Select label="Table" value={ot} placeholder={tables.length ? 'Select…' : 'Add a table first'} options={tables.map(t => ({ value: String(t.number), label: `Table ${t.number}` }))} onChange={setOt}/>
          {menu.filter(m => m.available).map(m => <div key={m.id} className="item-row"><div className="item-main">{m.name}<small>{inr(m.price)}</small></div>
            <input style={{ width: 70 }} type="number" min={0} max={50} value={cart[m.id] ?? 0} onChange={e => setCart({ ...cart, [m.id]: Number(e.target.value) })}/></div>)}
          <label>Note (optional)<input value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="Less spicy, no onion…"/></label>
          <div className="actions"><button className="solid" disabled={!ot}>Place order</button></div></form>}
        <input placeholder="Search order ID or table" value={search} onChange={e => setSearch(e.target.value.trim())} style={{ marginTop: 12 }}/>
        {shown.length === 0 && <div className="menu-card muted">No orders found.</div>}
        {shown.map(o => <OrderCard key={o.id} o={o}/>)}</>}

      {tab === 'kitchen' && <>
        {orders.every(o => !['New', 'Accepted', 'Preparing', 'Ready'].includes(o.status)) && <div className="menu-card muted">No active kitchen orders.</div>}
        <div className="grid">{['New', 'Accepted', 'Preparing', 'Ready'].map(s => <div key={s}><h3>{s}</h3>
          {orders.filter(o => o.status === s).map(o => <OrderCard key={o.id} o={o}/>)}</div>)}</div></>}

      {tab === 'analytics' && mgr && <Analytics orders={orders} plan={plan} goPlans={() => setTab('plans')}/>}

      {tab === 'staff' && mgr && <>
        <h2>Staff <span className="muted small">{waiters.length}/{limit} waiters</span></h2>
        <form className="menu-card inline-form" onSubmit={e => { e.preventDefault(); run(async () => { await api('/api/ops/waiters', { method: 'POST', body: JSON.stringify({ name: wn, table: wt ? Number(wt) : undefined }) }); setWn(''); setWt(''); }); }}>
          <input value={wn} onChange={e => setWn(e.target.value)} placeholder="Waiter name" maxLength={60}/>
          <input value={wt} onChange={e => setWt(e.target.value)} inputMode="numeric" placeholder="Assigned table"/>
          <button className="solid">Add waiter</button></form>
        <div className="grid">{waiters.map(w => {
          const mine = orders.filter(o => o.waiter === w.name);
          return <div key={w.id} className="menu-card"><b>{w.name}</b><p className="small muted">{w.table ? `Table ${w.table} · ` : ''}{mine.length} orders, {mine.filter(o => o.status === 'Completed').length} completed</p>
            <div className="actions"><button className="ghost" onClick={() => run(() => api(`/api/ops/waiters/${w.id}`, { method: 'DELETE' }))}>Remove</button></div></div>;
        })}</div>
        <div className="menu-card"><h3>Team</h3>{staff.map(u => <div key={u.id} className="item-row"><div className="item-main">{u.name}<small>{u.email}</small></div><span className="badge">{u.role}</span></div>)}</div></>}

      {tab === 'plans' && mgr && <>
        <h2>Subscription</h2>
        <p className="small muted">Current: <b>{cap(plan)}</b>. Billing is not connected yet, so plan changes are simulated. (Online payment for customers’ meals works separately.)</p>
        <label className="check"><input type="checkbox" checked={profile.yearly} disabled={role !== 'owner'} onChange={e => run(() => api('/api/ops/plan', { method: 'PATCH', body: JSON.stringify({ yearly: e.target.checked }) }))}/> Yearly billing (2 months free)</label>
        <div className="grid">{PLAN_ORDER.map(n => <div key={n} className="menu-card" style={n === 'premium' ? { borderColor: '#687a45', borderWidth: 2 } : undefined}>
          {n === 'premium' && <span className="pill">Best value</span>}<h3>{cap(n)}</h3>
          <h2>{PLAN_PRICE[n] ? inr(PLAN_PRICE[n] * (profile.yearly ? 10 : 1)) + (profile.yearly ? '/yr' : '/mo') : '₹0'}</h2>
          {PLAN_FEATURES[n].map(f => <div key={f} className="small">✓ {f}</div>)}
          <div className="actions"><button className={plan === n ? 'ghost' : 'solid'} disabled={plan === n || role !== 'owner'} onClick={() => run(() => api('/api/ops/plan', { method: 'PATCH', body: JSON.stringify({ plan: n }) }))}>{plan === n ? 'Current' : 'Choose ' + cap(n)}</button></div></div>)}</div>
        {role !== 'owner' && <p className="small muted">Only the owner can change the plan.</p>}</>}
    </div>
  );
}
