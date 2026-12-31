import { useCallback, useState } from 'react';
import AuthForm from './components/AuthForm.jsx';
import FeedbackPage from './components/FeedbackPage.jsx';
import { clearSession, loadSession, saveSession } from './api.js';

export default function App() {
  const [session, setSession] = useState(loadSession);

  function handleAuth(newSession) {
    saveSession(newSession);
    setSession(newSession);
  }

  // Stable reference so FeedbackPage's effect doesn't re-run on every render.
  const handleLogout = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>Feedback Hub</h1>
          <p className="muted subtitle">Tell us what you think. Deployed automatically by Jenkins.</p>
        </div>
        {session && (
          <div className="user">
            <span>Hi, {session.user.name}</span>
            <button className="link" onClick={handleLogout}>
              Log out
            </button>
          </div>
        )}
      </header>

      {session ? (
        <FeedbackPage token={session.token} onUnauthorized={handleLogout} />
      ) : (
        <AuthForm onAuth={handleAuth} />
      )}
    </div>
  );
}
