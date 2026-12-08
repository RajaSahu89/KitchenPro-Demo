import { useState } from 'react';
import { ChefHat } from 'lucide-react';
import { api } from './api';
import type { Profile } from './shared';

const TYPES = ['Restaurant', 'Cafe & Bar', 'Hotel', 'Food Truck', 'Bakery', 'Cloud Kitchen', 'Other'];
const CUISINES = ['Indian', 'Chinese', 'Italian', 'Mexican', 'American', 'African', 'Asian', 'Continental', 'Japanese', 'Korean', 'Thai', 'Bakery & Pastry', 'Fast Food', 'Breakfast', 'Brunch', 'Desserts', 'Vegetarian', 'Other'];

export default function Onboarding({ profile, onDone }: { profile: Profile; onDone: (p: Profile) => void }) {
  const [step, setStep] = useState(1);
  const [type, setType] = useState(profile.businessType);
  const [cuisines, setCuisines] = useState<string[]>(profile.cuisines);
  const [f, setF] = useState({ name: profile.name, ownerName: profile.ownerName, phone: profile.phone, city: profile.city, address: profile.address, hours: profile.hours });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function finish() {
    if (!f.name.trim() || !f.ownerName.trim()) { setErr('Name and owner are required'); return; }
    setErr(''); setBusy(true);
    try { onDone(await api<Profile>('/api/ops/restaurant/onboarding', { method: 'PUT', body: JSON.stringify({ businessType: type, cuisines, ...f }) })); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  }

  return <div className="menu">
    <div className="onb-bar"><div style={{ width: `${step * 25}%` }}/></div>
    {step === 1 && <div className="menu-card onb-hero"><span className="brand-icon"><ChefHat/></span><h2>Manage your restaurant smarter.</h2>
      <p className="muted">Everything your restaurant needs in one place: orders, QR menus, sales, waiters, customers.</p><div className="actions" style={{ justifyContent: 'center' }}><button className="solid" onClick={() => setStep(2)}>Get started</button></div></div>}
    {step === 2 && <><h2>Select your business type</h2><div className="opt-grid">{TYPES.map(t => <button key={t} type="button" className={type === t ? 'opt on' : 'opt'} onClick={() => setType(t)}>{t}</button>)}</div>
      <div className="actions"><button className="ghost" onClick={() => setStep(1)}>Back</button><button className="solid" disabled={!type} onClick={() => setStep(3)}>Continue</button></div></>}
    {step === 3 && <><h2>Select cuisines</h2><div className="opt-grid">{CUISINES.map(c => <button key={c} type="button" className={cuisines.includes(c) ? 'opt on' : 'opt'}
      onClick={() => setCuisines(cuisines.includes(c) ? cuisines.filter(x => x !== c) : [...cuisines, c])}>{c}</button>)}</div>
      <div className="actions"><button className="ghost" onClick={() => setStep(2)}>Back</button><button className="solid" disabled={!cuisines.length} onClick={() => setStep(4)}>Continue</button></div></>}
    {step === 4 && <form className="menu-card" onSubmit={e => { e.preventDefault(); finish(); }}><h2>Business information</h2>
      <label>Business name<input value={f.name} onChange={set('name')} maxLength={120}/></label>
      <label>Owner name<input value={f.ownerName} onChange={set('ownerName')} maxLength={100}/></label>
      <label>Phone<input value={f.phone} onChange={set('phone')} maxLength={30} inputMode="tel"/></label>
      <label>City<input value={f.city} onChange={set('city')} maxLength={80}/></label>
      <label>Address<input value={f.address} onChange={set('address')} maxLength={200}/></label>
      <label>Opening hours<input value={f.hours} onChange={set('hours')} maxLength={80} placeholder="e.g. 11:00 – 23:00"/></label>
      {err && <div className="error" role="alert" style={{ marginTop: 12 }}>{err}</div>}
      <div className="actions"><button type="button" className="ghost" onClick={() => setStep(3)}>Back</button><button className="solid" disabled={busy}>{busy ? 'Saving…' : 'Open my dashboard'}</button></div></form>}
  </div>;
}
