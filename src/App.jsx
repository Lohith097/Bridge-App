import { useState } from 'react';
import Home from './screens/Home.jsx';
import Contacts from './screens/Contacts.jsx';
import Log from './screens/Log.jsx';
import Settings from './screens/Settings.jsx';

const TABS = [
  { id: 'home', label: 'Home', View: Home },
  { id: 'contacts', label: 'Contacts', View: Contacts },
  { id: 'log', label: 'Log', View: Log },
  { id: 'settings', label: 'Settings', View: Settings },
];

export default function App() {
  const [tab, setTab] = useState('home');
  const { View } = TABS.find((t) => t.id === tab);
  return (
    <div className="app">
      <main className="main"><View /></main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={t.id === tab ? 'tab active' : 'tab'}
            aria-current={t.id === tab ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
