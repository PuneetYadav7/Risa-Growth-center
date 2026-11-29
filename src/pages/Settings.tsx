import { useState } from 'react';
import { getUserKey, setUserKey } from '../lib/gemini';
import { Card, Button, Field, Segmented } from '../components/ui';

export function Settings({ theme, setTheme, actor, setActor, owners, storeMode }: {
  theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void; actor: string; setActor: (a: string) => void; owners: string[]; storeMode: string;
}) {
  const [key, setKey] = useState(getUserKey());
  const [stored, setStored] = useState(getUserKey());
  return (
    <div className="page narrow">
      <Card title="Appearance" sub="Saved in this browser.">
        <Segmented label="Theme" value={theme} options={[['light', 'Light'], ['dark', 'Dark']]} onChange={setTheme} />
      </Card>
      <Card title="Acting as" sub="Your name in the activity log. This is a label, not a sign-in.">
        <Field label="Team member"><select value={actor} onChange={e => setActor(e.target.value)}>{owners.map(o => <option key={o}>{o}</option>)}</select></Field>
      </Card>
      <Card title="Gemini API key" sub="The copilot uses the server's key. If the server has none, paste your own free key from Google AI Studio. It stays in this browser.">
        <Field label="API key (optional)"><input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} /></Field>
        <div className="row"><Button className="primary" disabled={key.trim() === stored} onClick={() => { setUserKey(key.trim()); setStored(getUserKey()); }}>Save key</Button>
          <span className="note" role="status">{stored ? 'A key is saved in this browser.' : 'No key saved in this browser.'}</span></div>
      </Card>
      <Card title="Storage">
        <p>{storeMode === 'supabase' ? 'Supabase (shared database): changes are visible to everyone using this link. Use Refresh to load changes made by others.' : 'This browser (localStorage): changes persist on this device. Set the Supabase variables to share them.'}</p>
      </Card>
    </div>
  );
}
