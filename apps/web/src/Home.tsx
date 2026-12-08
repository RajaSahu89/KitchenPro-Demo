import { useState } from 'react';
import Select from './Select';
import { LEVEL, inr, isActive, type Ord, type PlanName } from './shared';

const DAY = 864e5;
const PERIODS = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['9999', 'All']];

export function Bars({ values, labels }: { values: number[]; labels: (string | number)[] }) {
  const max = Math.max(1, ...values);
  return <>
    <div className="bar">{values.map((v, i) => <i key={i} title={`${labels[i]}: ${Math.round(v)}`} style={{ height: `${(v / max) * 100}%` }}/>)}</div>
    <div className="lab">{labels.map((l, i) => <span key={i}>{l}</span>)}</div>
  </>;
}

function Lock({ plan, why, go }: { plan: string; why: string; go: () => void }) {
  return <div className="menu-card lock"><h3>🔒 {plan} feature</h3><p className="small muted">{why}</p><div className="actions"><button className="solid" onClick={go}>See {plan}</button></div></div>;
}

export function Home({ orders, onDemo, onClearDemo, goPlans }: { orders: Ord[]; onDemo: () => void; onClearDemo: () => void; goPlans?: () => void }) {
  const [period, setPeriod] = useState('1');
  void goPlans;
  const since = period === '1' ? new Date().setHours(0, 0, 0, 0) : Date.now() - Number(period) * DAY;
  const inPeriod = orders.filter(o => +new Date(o.createdAt) >= since);
  const done = inPeriod.filter(o => o.status === 'Completed');
  const revenue = done.reduce((a, o) => a + o.total, 0);
  const days = [...Array(7)].map((_, i) => {
    const s = new Date(Date.now() - (6 - i) * DAY).setHours(0, 0, 0, 0);
    return [new Date(s).toLocaleDateString('en', { weekday: 'short' }), orders.filter(o => o.status === 'Completed' && +new Date(o.createdAt) >= s && +new Date(o.createdAt) < s + DAY).reduce((a, o) => a + o.total, 0)] as const;
  });
  const kpi = (label: string, value: string | number) => <div className="menu-card" key={label}><span className="count">{label}</span><h2>{value}</h2></div>;
  const hasDemo = orders.some(o => o.demo);
  return <>
    <div className="cat-head" style={{ marginTop: 12 }}><h2 style={{ margin: 0 }}>Home</h2>
      <div style={{ width: 150 }}><Select label="Period" value={period} options={PERIODS.map(([value, label]) => ({ value, label }))} onChange={setPeriod}/></div></div>
    {hasDemo && <p><span className="pill">Demo data loaded</span> <button className="ghost" onClick={onClearDemo}>Remove demo data</button></p>}
    <div className="grid">
      {kpi('Revenue', inr(revenue))}{kpi('Orders', inPeriod.length)}{kpi('Avg order value', done.length ? inr(revenue / done.length) : '—')}{kpi('Pending orders', orders.filter(isActive).length)}
    </div>
    <div className="menu-card"><h3>Revenue, last 7 days</h3><Bars values={days.map(d => d[1])} labels={days.map(d => d[0])}/></div>
    {orders.length === 0 && <div className="menu-card"><h3>No orders yet</h3><p className="small muted">Open Tables &amp; QR and scan a table’s code (or place an order from the Orders tab), or load clearly labelled demo data.</p>
      <div className="actions"><button className="ghost" onClick={onDemo}>Load demo data</button></div></div>}
  </>;
}

export function Analytics({ orders, plan, goPlans }: { orders: Ord[]; plan: PlanName; goPlans: () => void }) {
  const level = LEVEL[plan];
  if (level < 1) return <><h2>Analytics</h2><Lock plan="Starter" why="Sales analytics and product performance help you see what sells." go={goPlans}/></>;
  const o = orders.filter(x => x.status !== 'Cancelled');
  if (!o.length) return <><h2>Analytics</h2><div className="menu-card muted">Not enough data yet. Orders you place will appear here.</div></>;
  const hours = Array(24).fill(0) as number[], counts: Record<string, number> = {};
  o.forEach(x => { hours[new Date(x.createdAt).getHours()]!++; x.items.forEach(i => { counts[i.name] = (counts[i.name] || 0) + i.qty; }); });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const peak = hours.indexOf(Math.max(...hours));
  const dayCount = new Set(o.map(x => new Date(x.createdAt).toDateString())).size;
  return <>
    <h2>Analytics</h2>
    <div className="menu-card"><h3>Orders by hour</h3><Bars values={hours.slice(8)} labels={hours.slice(8).map((_, i) => i + 8)}/></div>
    <div className="menu-card"><h3>Most ordered</h3>{top.map(([n, q]) => <div key={n} className="cat-head small"><span>{n}</span><b>{q}</b></div>)}</div>
    {level >= 2 ? <div className="menu-card"><h3>Peak hour</h3><p className="small">Most orders arrive around {peak}:00–{peak + 1}:00. Consider extra staff then.</p></div>
      : <Lock plan="Business" why="Peak-hour detection and staff recommendations." go={goPlans}/>}
    {level >= 3 ? <div className="menu-card"><h3>Forecast (estimate)</h3>{dayCount < 3 ? <p className="small muted">Needs at least 3 days of order history.</p>
      : <p className="small">About {Math.round(o.length / dayCount)} orders per day expected, based on your daily average. Estimates, not guarantees.</p>}</div>
      : <Lock plan="Premium" why="Demand forecasting from your history." go={goPlans}/>}
  </>;
}
