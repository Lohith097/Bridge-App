import { useState } from 'react';
import { contacts } from '../runtime.js';
import { SLOT_IDS } from '../core/states.js';

const title = (s) => s.replace(/^(operator|lineman)(\d)$/, (m, r, n) => `${r[0].toUpperCase()}${r.slice(1)} ${n}`);

export default function Contacts() {
  const [list, setList] = useState(() => contacts.getAll());
  const [editing, setEditing] = useState(null); // { id, label, phone, backupId }
  const [error, setError] = useState('');

  const open = (c) => { setError(''); setEditing({ ...c }); };
  const save = () => {
    try {
      contacts.update(editing.id, { label: editing.label, phone: editing.phone, backupId: editing.backupId || null });
      setList(contacts.getAll());
      setEditing(null);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <section className="screen">
      <h1>Contacts</h1>
      <ul className="contact-list">
        {list.map((c) => (
          <li key={c.id}>
            <button type="button" className="contact-row" onClick={() => open(c)}>
              <strong>{title(c.id)}</strong>
              <span>{c.label || 'No label'}</span>
              <span>{c.phone || 'No number'}</span>
              <span className="muted">Backup: {c.backupId ? title(c.backupId) : 'none'}</span>
            </button>
          </li>
        ))}
      </ul>

      {editing && (
        <div className="sheet-backdrop" onClick={() => setEditing(null)}>
          <div className="sheet" role="dialog" aria-label={`Edit ${title(editing.id)}`} onClick={(e) => e.stopPropagation()}>
            <h2>{title(editing.id)}</h2>
            <label>Label
              <input value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} />
            </label>
            <label>Phone number (Live ID in live mode)
              <input inputMode="tel" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />
            </label>
            <label>Backup
              <select value={editing.backupId || ''} onChange={(e) => setEditing({ ...editing, backupId: e.target.value })}>
                <option value="">None</option>
                {SLOT_IDS.filter((s) => s !== editing.id).map((s) => <option key={s} value={s}>{title(s)}</option>)}
              </select>
            </label>
            {error && <p className="banner" role="alert">{error}</p>}
            <div className="sheet-actions">
              <button type="button" className="btn-yes" onClick={save}>Save</button>
              <button type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
