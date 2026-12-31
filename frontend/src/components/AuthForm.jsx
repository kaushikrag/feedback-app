import { useState } from 'react';
import { api } from '../api.js';

export default function AuthForm({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isRegister = mode === 'register';

  function update(field) {
    return (e) => setForm({ ...form, [field]: e.target.value });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const body = isRegister
        ? form
        : { email: form.email, password: form.password };
      const session = await api(`/auth/${mode}`, { method: 'POST', body });
      onAuth(session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setMode(isRegister ? 'login' : 'register');
    setError('');
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>{isRegister ? 'Create an account' : 'Log in'}</h2>

      {isRegister && (
        <label>
          Name
          <input value={form.name} onChange={update('name')} maxLength={100} required />
        </label>
      )}
      <label>
        Email
        <input type="email" value={form.email} onChange={update('email')} required />
      </label>
      <label>
        Password
        <input
          type="password"
          value={form.password}
          onChange={update('password')}
          minLength={isRegister ? 8 : undefined}
          maxLength={72}
          required
        />
      </label>

      {error && <p className="error">{error}</p>}

      <button type="submit" disabled={loading}>
        {loading ? 'Please wait…' : isRegister ? 'Register' : 'Log in'}
      </button>

      <p className="muted">
        {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
        <button type="button" className="link" onClick={switchMode}>
          {isRegister ? 'Log in' : 'Register'}
        </button>
      </p>
    </form>
  );
}
