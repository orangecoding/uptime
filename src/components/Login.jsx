import { useRef, useState } from 'react';
import { api, banNotice } from '../api.js';
import { Pulse } from './icons.jsx';
import LoginBackdrop from './LoginBackdrop.jsx';

const TONES = { muted: 'text-muted', error: 'text-down', success: 'text-up' };

/**
 * Sign-in page, after pm2-hawkeye's: a glass panel over the animated dot field. The brand half
 * is clear glass, the form half frosted. The version sits in the bottom corner of the brand half.
 *
 * @param {{ notice?: string | null, onSignedIn: () => void }} props
 */
export default function Login({ notice = null, onSignedIn }) {
  const [message, setMessage] = useState({ text: notice ?? '', tone: notice ? 'error' : 'muted' });
  const [submitting, setSubmitting] = useState(false);
  const passwordRef = useRef(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const password = passwordRef.current.value;
    if (!password) {
      setMessage({ text: 'Enter the password.', tone: 'error' });
      return;
    }

    setSubmitting(true);
    setMessage({ text: '', tone: 'muted' });
    try {
      await api.login(password);
      setMessage({ text: 'Signed in.', tone: 'success' });
      onSignedIn();
    } catch (err) {
      setMessage({ text: err.code === 'IP_BANNED' ? banNotice(err) : err.message, tone: 'error' });
      passwordRef.current?.focus();
      passwordRef.current?.select();
    } finally {
      setSubmitting(false);
    }
  };

  const field =
    'glass-well h-10 w-full rounded border px-3 text-sm text-fg outline-none transition-colors focus:border-accent';

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden p-4 sm:p-6">
      <LoginBackdrop />
      <section className="login-panel relative grid w-full max-w-[50rem] overflow-hidden rounded-lg sm:grid-cols-2">
        <div className="glass-clear flex flex-col gap-3 border-b border-white/10 px-6 pt-6 pb-6 sm:border-r sm:border-b-0 sm:px-8 sm:pt-10">
          <span className="mt-auto flex size-9 items-center justify-center rounded bg-accent/12 text-accent ring-1 ring-accent/35 ring-inset">
            <Pulse size={20} strokeWidth={2.4} />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">
            <span className="text-accent">up</span>
            <span className="text-fg">time</span>
          </h1>
          <p className="max-w-[30ch] text-[0.8125rem] leading-relaxed text-dim">
            Uptime checks for HTTP(S), TCP ports and ping. Alerts go out through alerta, once when
            something goes down and once when it is back.
          </p>
          <p className="mt-auto pt-4 font-mono text-[0.6875rem] text-muted tabular-nums">
            v{__APP_VERSION__}
          </p>
        </div>

        <div className="glass-frost px-6 py-6 sm:px-8 sm:py-10">
          <h2 className="mb-1 text-lg font-semibold">Sign in</h2>
          <p className="text-[0.8125rem] text-muted">
            Use the password whose hash is in your .env file.
          </p>

          <form className="mt-6 flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-password" className="text-xs font-medium text-dim">
                Password
              </label>
              <input
                id="login-password"
                ref={passwordRef}
                className={field}
                name="password"
                type="password"
                autoComplete="current-password"
                // biome-ignore lint/a11y/noAutofocus: the page has one purpose, typing starts here
                autoFocus
                required
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 h-[2.375rem] rounded bg-accent text-sm font-semibold text-ground transition-colors hover:bg-accent-hover disabled:cursor-wait disabled:opacity-70"
            >
              {submitting ? 'Signing in' : 'Sign in'}
            </button>

            {/* Space is reserved so the button does not shift when a message appears. */}
            <p
              className={`min-h-[2.5em] text-[0.8125rem] leading-normal ${TONES[message.tone]}`}
              role="status"
            >
              {message.text}
            </p>
          </form>
        </div>
      </section>
    </main>
  );
}
