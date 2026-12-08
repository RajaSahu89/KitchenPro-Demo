import { useEffect, useState } from 'react';
import { Plus, Trash2, Pencil, Leaf, Drumstick, Eye, EyeOff } from 'lucide-react';
import { api } from './api';
import Select from './Select';

type Category = { id: string; name: string; sortOrder: number };
type Item = { id: string; categoryId: string; name: string; description: string; price: number; vegetarian: boolean; available: boolean; imageUrl: string };
type MenuData = { categories: Category[]; items: Item[] };
type Draft = { name: string; price: string; categoryId: string; description: string; vegetarian: boolean; imageUrl: string };

const money = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const emptyDraft = (categoryId = ''): Draft => ({ name: '', price: '', categoryId, description: '', vegetarian: true, imageUrl: '' });

export default function Menu({ role }: { role: string }) {
  const canEdit = role === 'owner' || role === 'manager';
  const [data, setData] = useState<MenuData>({ categories: [], items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try { setData(await api<MenuData>('/api/menu')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the menu'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function run(action: () => Promise<unknown>) {
    setError(''); setBusy(true);
    try { await action(); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); }
  }

  const addCategory = (event: React.FormEvent) => {
    event.preventDefault();
    const name = newCategory.trim();
    if (!name) return;
    run(async () => { await api('/api/menu/categories', { method: 'POST', body: JSON.stringify({ name }) }); setNewCategory(''); });
  };

  const removeCategory = (c: Category) => {
    if (!window.confirm(`Delete category "${c.name}"?`)) return;
    run(() => api(`/api/menu/categories/${c.id}`, { method: 'DELETE' }));
  };

  const saveItem = (event: React.FormEvent) => {
    event.preventDefault();
    const price = Number(draft.price);
    if (!draft.categoryId) { setError('Choose a category first'); return; }
    if (!draft.name.trim() || draft.price === '' || Number.isNaN(price) || price < 0) { setError('Enter an item name and a valid price'); return; }
    const body = JSON.stringify({
      categoryId: draft.categoryId, name: draft.name.trim(), price, description: draft.description.trim(),
      vegetarian: draft.vegetarian, imageUrl: draft.imageUrl.trim()
    });
    run(async () => {
      if (editingId) await api(`/api/menu/items/${editingId}`, { method: 'PATCH', body });
      else await api('/api/menu/items', { method: 'POST', body });
      setEditingId(null); setDraft(emptyDraft(draft.categoryId));
    });
  };

  const startEdit = (item: Item) => {
    setEditingId(item.id);
    setDraft({ name: item.name, price: String(item.price), categoryId: item.categoryId, description: item.description, vegetarian: item.vegetarian, imageUrl: item.imageUrl });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const cancelEdit = () => { setEditingId(null); setDraft(emptyDraft(draft.categoryId)); };
  const toggleAvailable = (item: Item) => run(() => api(`/api/menu/items/${item.id}`, { method: 'PATCH', body: JSON.stringify({ available: !item.available }) }));
  const removeItem = (item: Item) => {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    run(() => api(`/api/menu/items/${item.id}`, { method: 'DELETE' }));
  };

  if (loading) return <section className="menu"><p className="muted">Loading menu…</p></section>;

  return <section className="menu">
    <div className="menu-head"><div><div className="eyebrow">PHASE 2 · MENU</div><h2>Menu management</h2></div>
      <span className="count">{data.items.length} items · {data.categories.length} categories</span></div>
    {error && <div className="error" role="alert">{error}</div>}

    {canEdit && <>
      <form className="menu-card inline-form" onSubmit={addCategory}>
        <input value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="New category, e.g. Starters" maxLength={60} aria-label="Category name"/>
        <button className="solid" disabled={busy || !newCategory.trim()}><Plus size={16}/> Add category</button>
      </form>

      <form className="menu-card item-form" onSubmit={saveItem}>
        <h3>{editingId ? 'Edit item' : 'Add menu item'}</h3>
        {data.categories.length === 0 && <p className="muted">Create a category first, then add items to it.</p>}
        <div className="grid">
          <label>Item name<input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} maxLength={100} placeholder="e.g. Paneer Tikka"/></label>
          <label>Price (₹)<input value={draft.price} onChange={e => setDraft({ ...draft, price: e.target.value })} inputMode="decimal" placeholder="e.g. 249"/></label>
          <Select label="Category" value={draft.categoryId} placeholder={data.categories.length ? 'Select…' : 'Add a category first'}
            options={data.categories.map(c => ({ value: c.id, label: c.name }))}
            onChange={v => setDraft({ ...draft, categoryId: v })}/>
          <Select label="Type" value={draft.vegetarian ? 'veg' : 'nonveg'}
            options={[{ value: 'veg', label: 'Vegetarian' }, { value: 'nonveg', label: 'Non-vegetarian' }]}
            onChange={v => setDraft({ ...draft, vegetarian: v === 'veg' })}/>
        </div>
        <label>Description (optional)<input value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} maxLength={500} placeholder="Short description"/></label>
        <label>Photo link (optional)<input value={draft.imageUrl} onChange={e => setDraft({ ...draft, imageUrl: e.target.value })} maxLength={500} placeholder="https://…"/></label>
        <div className="actions">
          <button className="solid" disabled={busy || data.categories.length === 0}>{editingId ? 'Save changes' : 'Add item'}</button>
          {editingId && <button type="button" className="ghost" onClick={cancelEdit}>Cancel</button>}
        </div>
      </form>
    </>}

    {data.categories.length === 0 && !canEdit && <p className="muted">The menu is empty.</p>}
    {data.categories.map(category => {
      const items = data.items.filter(i => i.categoryId === category.id);
      return <div className="menu-card" key={category.id}>
        <div className="cat-head"><h3>{category.name}</h3>
          {canEdit && <button className="icon danger" title="Delete category" aria-label={`Delete category ${category.name}`} onClick={() => removeCategory(category)} disabled={busy}><Trash2 size={16}/></button>}</div>
        {items.length === 0 && <p className="muted small">No items yet.</p>}
        {items.map(item => <div className={'item-row' + (item.available ? '' : ' off')} key={item.id}>
          {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer"/>}
          <div className="item-main">
            <div className="item-title">{item.vegetarian ? <Leaf size={15} className="veg"/> : <Drumstick size={15} className="nonveg"/>}<b>{item.name}</b>{!item.available && <span className="badge">Unavailable</span>}</div>
            {item.description && <small>{item.description}</small>}
          </div>
          <div className="price">{money(item.price)}</div>
          {canEdit && <div className="row-actions">
            <button className="icon" title={item.available ? 'Mark unavailable' : 'Mark available'} aria-label="Toggle availability" onClick={() => toggleAvailable(item)} disabled={busy}>{item.available ? <Eye size={16}/> : <EyeOff size={16}/>}</button>
            <button className="icon" title="Edit" aria-label={`Edit ${item.name}`} onClick={() => startEdit(item)} disabled={busy}><Pencil size={16}/></button>
            <button className="icon danger" title="Delete" aria-label={`Delete ${item.name}`} onClick={() => removeItem(item)} disabled={busy}><Trash2 size={16}/></button>
          </div>}
        </div>)}
      </div>;
    })}
  </section>;
}
