import { useEffect, useState, type FormEvent } from 'react';
import { createUserWithEmailAndPassword, GoogleAuthProvider, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, type User } from 'firebase/auth';
import { configured, firebase } from '../firebase';
import App from '../App';

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Use a password of at least 6 characters.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups or use email.',
  'auth/popup-closed-by-user': 'Google sign-in was closed before finishing.',
  'auth/unauthorized-domain': 'Add this web address under Firebase Authentication, Settings, Authorized domains.',
  'auth/network-request-failed': 'No connection. Sign-in needs the internet.',
  'auth/admin-restricted-operation': 'New accounts are turned off for this app.',
};
const explain = (e: unknown): string => MESSAGES[(e as { code?: string }).code ?? ''] ?? (e as Error).message;

export default function AuthGate() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => (firebase ? onAuthStateChanged(firebase.auth, setUser) : undefined), []);

  const run = async (action: () => Promise<unknown>, done = '') => {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(done);
    } catch (e) {
      setMessage(explain(e));
    } finally {
      setBusy(false);
    }
  };

  if (!configured) {
    return (
      <main className="auth">
        <h1>CartLedger</h1>
        <p className="notice">Firebase is not configured. Set the four VITE_FIREBASE variables listed in .env.example, then rebuild.</p>
      </main>
    );
  }
  if (user === undefined) return <main className="auth"><p>Loading...</p></main>;
  if (user) return <App key={user.uid} user={user} />;

  const { auth } = firebase!;
  const signIn = (e: FormEvent) => {
    e.preventDefault();
    void run(() => signInWithEmailAndPassword(auth, email, password));
  };

  return (
    <main className="auth">
      <h1>CartLedger</h1>
      <p className="muted">Sign in to reach your records on any device.</p>
      <button className="btn wide" disabled={busy} onClick={() => void run(() => signInWithPopup(auth, new GoogleAuthProvider()))}>Continue with Google</button>
      <form onSubmit={signIn}>
        <label className="field"><span>Email</span><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="btn primary wide" disabled={busy}>Sign in</button>
      </form>
      <button className="btn wide" disabled={busy || !email || !password} onClick={() => void run(() => createUserWithEmailAndPassword(auth, email, password))}>Create account</button>
      <button className="btn small" disabled={busy || !email} onClick={() => void run(() => sendPasswordResetEmail(auth, email), 'If that account exists, a reset email is on its way.')}>Forgot password</button>
      {message && <p className="notice" role="status">{message}</p>}
    </main>
  );
}
