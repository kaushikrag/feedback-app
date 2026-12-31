import { useEffect, useState } from 'react';
import { api } from '../api.js';

const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

export default function FeedbackPage({ token, onUnauthorized }) {
  const [items, setItems] = useState([]);
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api('/feedback', { token })
      .then((data) => !cancelled && setItems(data))
      .catch((err) => {
        if (err.status === 401) onUnauthorized();
        else if (!cancelled) setError(err.message);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [token, onUnauthorized]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const created = await api('/feedback', {
        method: 'POST',
        token,
        body: { rating, message },
      });
      setItems((prev) => [created, ...prev]);
      setMessage('');
      setRating(5);
    } catch (err) {
      if (err.status === 401) onUnauthorized();
      else setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <form className="card" onSubmit={handleSubmit}>
        <h2>Leave feedback</h2>
        <label>
          Rating
          <select value={rating} onChange={(e) => setRating(Number(e.target.value))}>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {stars(n)} ({n})
              </option>
            ))}
          </select>
        </label>
        <label>
          Message
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            maxLength={2000}
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={submitting}>
          {submitting ? 'Submitting…' : 'Submit'}
        </button>
      </form>

      <section className="card">
        <h2>Recent feedback</h2>
        {loading && <p className="muted">Loading…</p>}
        {!loading && items.length === 0 && <p className="muted">No feedback yet.</p>}
        <ul className="feedback-list">
          {items.map((item) => (
            <li key={item.id} className={item.mine ? 'mine' : undefined}>
              <div className="meta">
                <span className="stars">{stars(item.rating)}</span>
                <span>
                  {item.author}
                  {item.mine && ' (you)'} · {new Date(item.created_at).toLocaleString()}
                </span>
              </div>
              <p>{item.message}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
