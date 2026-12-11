import { useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../lib/api.ts';
import { Icon } from '../components/Icon.tsx';

type Mode = 'login' | 'signup' | 'reset' | 'recovery';

export function AuthScreen({ onSignedIn, initialMode = 'login', initialError = '' }: { onSignedIn: () => void; initialMode?: Mode; initialError?: string }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const switchTo = (m: Mode) => { setMode(m); setError(''); setInfo(''); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(''); setInfo(''); setBusy(true);
    try {
      if (mode === 'login') { await api.login(email, password); onSignedIn(); }
      else if (mode === 'signup') {
        const result = await api.signup(name, email, password);
        if (result.needsConfirmation) { setMode('login'); setPassword(''); setInfo(`Check ${email.trim()} for a confirmation link, then sign in here.`); }
        else onSignedIn();
      } else if (mode === 'reset') {
        await api.resetPassword(email);
        setInfo('If an account exists for that email, a reset link is on its way.');
      } else {
        await api.updatePassword(password);
        api.cleanUrl();
        onSignedIn();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  };

  const submitLabel = { login: 'Sign in', signup: 'Create account', reset: 'Send reset link', recovery: 'Save new password' }[mode];

  return (
    <main className="auth auth-v2">
      <AuthBrand tagline="Log lifts, break records, keep every muscle group moving." />
      <form className="auth-form" onSubmit={submit} noValidate={false}>
        <section className="auth-card">
          {mode === 'signup' && <div className="auth-card-head"><h2>Create your account</h2><p>Your workouts sync to it on every device.</p></div>}
          {mode === 'reset' && <div className="auth-card-head"><h2>Reset your password</h2><p>We’ll email you a link to choose a new one.</p></div>}
          {mode === 'recovery' && <div className="auth-card-head"><h2>Choose a new password</h2><p>You’re signed in from your reset link.</p></div>}
          {mode === 'signup' && (
            <AuthField id="name" label="Name" icon="user">
              <input id="name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} required maxLength={80} />
            </AuthField>
          )}
          {mode !== 'recovery' && (
            <AuthField id="email" label="Email" icon="mail">
              <input id="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} required />
            </AuthField>
          )}
          {mode !== 'reset' && (
            <AuthField id="password" label={mode === 'recovery' ? 'New password' : 'Password'} icon="lock">
              <input id="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'login' ? undefined : 8} value={password} onChange={e => setPassword(e.target.value)} required />
            </AuthField>
          )}
          {mode === 'signup' && <div className="auth-hint">At least 8 characters.</div>}
          {mode === 'login' && api.canResetPassword && <div className="auth-forgot"><button type="button" className="auth-link" onClick={() => switchTo('reset')}>Forgot password?</button></div>}
        </section>
        {error && <div className="auth-msg error" role="alert">{error}</div>}
        {info && <div className="auth-msg info" role="status">{info}</div>}
        <button className="btn primary auth-submit" disabled={busy} type="submit">{busy ? 'One moment…' : submitLabel}</button>
      </form>
      {mode === 'login' && <div className="auth-switch">New here? <button type="button" className="auth-link" onClick={() => switchTo('signup')}>Create an account</button></div>}
      {mode === 'signup' && <div className="auth-switch">Already have an account? <button type="button" className="auth-link" onClick={() => switchTo('login')}>Sign in instead</button></div>}
      {mode === 'reset' && <div className="auth-switch"><button type="button" className="auth-link" onClick={() => switchTo('login')}>Back to sign in</button></div>}
      <p className="auth-foot">{mode === 'login' ? 'You stay signed in on this device.' : 'Your workouts sync to your account. Export them anytime from Profile.'}</p>
    </main>
  );
}

function AuthBrand({ tagline }: { tagline: string }) {
  return (
    <div className="auth-brand">
      <span className="auth-mark" aria-hidden="true"><Icon name="workout" size={38} stroke={2.4} /></span>
      <h1>Wout</h1>
      <p>{tagline}</p>
    </div>
  );
}

function AuthField({ id, label, icon, children }: { id: string; label: string; icon: 'user' | 'mail' | 'lock'; children: ReactNode }) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="auth-input"><Icon name={icon} size={18} />{children}</div>
    </div>
  );
}

export function SetupScreen() {
  return (
    <main className="auth auth-v2">
      <AuthBrand tagline="Almost ready" />
      <section className="auth-card">
        <div className="auth-card-head">
          <h2>Sign-in isn’t connected yet</h2>
          <p>This deployment needs its Supabase project URL and anon key in <code>config.min.js</code>. Once they’re added, accounts and sync turn on automatically.</p>
        </div>
      </section>
    </main>
  );
}
