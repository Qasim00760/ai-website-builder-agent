import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setOwnerKey } from '../lib/api';
import { ErrorNote, LogoMark, Spinner } from '../components/ui';

export default function SignIn({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOwnerKey(password);
    try {
      const s = await api.get('/session');
      if (!s.owner) throw new Error('That password is not correct.');
      await onDone();
      navigate('/');
    } catch (err) {
      setOwnerKey('');
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-7">
        <div className="mb-6 flex items-center gap-2.5">
          <LogoMark className="h-9 w-9" />
          <div>
            <p className="font-semibold">Owner sign in</p>
            <p className="text-xs text-muted">Needed to publish sites and see every project</p>
          </div>
        </div>
        <label className="mb-1.5 block text-sm font-medium" htmlFor="pw">
          Password
        </label>
        <input id="pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        <div className="mt-3">
          <ErrorNote error={error} />
        </div>
        <button type="submit" className="btn-primary mt-4 w-full" disabled={!password || busy}>
          {busy && <Spinner />} Sign in
        </button>
      </form>
    </div>
  );
}
