import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Close } from './icons.jsx';

// Uptime Kuma's defaults for a new monitor.
const DEFAULTS = {
  type: 'http',
  name: '',
  target: 'https://',
  port: '',
  intervalS: '60',
  retryIntervalS: '60',
  maxRetries: '0',
  timeoutS: '48',
  acceptedStatus: '200-299',
};

const TYPES = [
  { value: 'http', label: 'HTTP(S)' },
  { value: 'tcp', label: 'TCP port' },
  { value: 'ping', label: 'Ping' },
];

const toForm = (monitor) => ({
  type: monitor.type,
  name: monitor.name,
  target: monitor.target,
  port: monitor.port === null ? '' : String(monitor.port),
  intervalS: String(monitor.intervalS),
  retryIntervalS: String(monitor.retryIntervalS),
  maxRetries: String(monitor.maxRetries),
  timeoutS: String(monitor.timeoutS),
  acceptedStatus: monitor.acceptedStatus,
});

const toBody = (form) => ({
  type: form.type,
  name: form.name.trim(),
  target: form.target.trim(),
  port: form.type === 'tcp' ? Number(form.port) || null : null,
  intervalS: Number(form.intervalS),
  retryIntervalS: Number(form.retryIntervalS),
  maxRetries: Number(form.maxRetries),
  timeoutS: Number(form.timeoutS),
  acceptedStatus: form.type === 'http' ? form.acceptedStatus.trim() : '200-299',
});

const input =
  'h-9 w-full rounded border border-line-strong bg-raised px-3 text-sm text-fg outline-none transition-colors placeholder:text-muted focus:border-accent';

function Field({ id, label, hint, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-dim">
        {label}
      </label>
      {children}
      {hint && <p className="text-[0.6875rem] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

/**
 * Create or edit a monitor in a modal dialog.
 * @param {{ monitor: object | null, onClose: () => void, onSaved: (monitor: object) => void }} props
 */
export default function MonitorForm({ monitor, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [form, setForm] = useState(() => (monitor ? toForm(monitor) : DEFAULTS));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // No close() on cleanup: unmounting takes the dialog out of the top layer anyway. close() fires
  // its `close` event as a later task, so under StrictMode (effects run twice in development) it
  // arrived after the second showModal() and closed the form right after opening it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
  }, []);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  // As in Kuma: the retry interval follows the interval while they were the same, and the timeout
  // stays below 80% of the interval.
  const changeInterval = (event) => {
    const value = event.target.value;
    setForm((current) => {
      const next = { ...current, intervalS: value };
      if (current.retryIntervalS === current.intervalS) next.retryIntervalS = value;
      const limit = Math.floor(Number(value) * 0.8);
      if (limit >= 1 && Number(current.timeoutS) > limit) next.timeoutS = String(limit);
      return next;
    });
  };

  const setType = (type) =>
    setForm((current) => ({
      ...current,
      type,
      target:
        type === 'http' && !current.target
          ? 'https://'
          : type !== 'http' && current.target === 'https://'
            ? ''
            : current.target,
    }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = toBody(form);
      const saved = monitor
        ? await api.updateMonitor(monitor.id, body)
        : await api.createMonitor(body);
      onSaved(saved);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="monitor-form-title"
      className="m-auto w-[min(34rem,calc(100%-2rem))] rounded-lg border border-line-strong bg-panel p-0 text-fg shadow-2xl"
    >
      <form onSubmit={handleSubmit} noValidate>
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="monitor-form-title" className="text-base font-semibold">
            {monitor ? `Edit ${monitor.name}` : 'New monitor'}
          </h2>
          <button
            type="button"
            onClick={() => dialogRef.current.close()}
            className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
            aria-label="Close"
          >
            <Close size={18} />
          </button>
        </header>

        <div className="flex max-h-[70dvh] flex-col gap-4 overflow-y-auto px-5 py-5">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-dim">Type</legend>
            <div className="grid grid-cols-3 gap-1 rounded-md border border-line-strong bg-raised p-1">
              {TYPES.map((type) => (
                <label
                  key={type.value}
                  className={`cursor-pointer rounded px-2 py-1.5 text-center text-xs font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                    form.type === type.value ? 'bg-accent text-ground' : 'text-dim hover:text-fg'
                  }`}
                >
                  <input
                    type="radio"
                    name="type"
                    value={type.value}
                    checked={form.type === type.value}
                    onChange={() => setType(type.value)}
                    className="sr-only"
                  />
                  {type.label}
                </label>
              ))}
            </div>
          </fieldset>

          <Field id="monitor-name" label="Name">
            <input
              id="monitor-name"
              className={input}
              value={form.name}
              onChange={set('name')}
              maxLength={100}
              required
            />
          </Field>

          <div className={form.type === 'tcp' ? 'grid grid-cols-[1fr_7rem] gap-3' : ''}>
            <Field id="monitor-target" label={form.type === 'http' ? 'URL' : 'Hostname or IP'}>
              <input
                id="monitor-target"
                className={`${input} font-mono`}
                value={form.target}
                onChange={set('target')}
                placeholder={form.type === 'http' ? 'https://example.com/health' : 'example.com'}
                spellCheck="false"
                autoCapitalize="none"
                required
              />
            </Field>
            {form.type === 'tcp' && (
              <Field id="monitor-port" label="Port">
                <input
                  id="monitor-port"
                  className={`${input} font-mono`}
                  value={form.port}
                  onChange={set('port')}
                  inputMode="numeric"
                  placeholder="5432"
                  required
                />
              </Field>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field id="monitor-interval" label="Check interval (s)" hint="20 s at least.">
              <input
                id="monitor-interval"
                className={`${input} font-mono`}
                value={form.intervalS}
                onChange={changeInterval}
                inputMode="numeric"
              />
            </Field>
            <Field id="monitor-timeout" label="Timeout (s)" hint="How long one check may take.">
              <input
                id="monitor-timeout"
                className={`${input} font-mono`}
                value={form.timeoutS}
                onChange={set('timeoutS')}
                inputMode="numeric"
              />
            </Field>
            <Field
              id="monitor-retries"
              label="Retries"
              hint="Failed checks that stay pending before the monitor is down and alerts."
            >
              <input
                id="monitor-retries"
                className={`${input} font-mono`}
                value={form.maxRetries}
                onChange={set('maxRetries')}
                inputMode="numeric"
              />
            </Field>
            <Field
              id="monitor-retry-interval"
              label="Retry interval (s)"
              hint="Time between checks while retrying."
            >
              <input
                id="monitor-retry-interval"
                className={`${input} font-mono`}
                value={form.retryIntervalS}
                onChange={set('retryIntervalS')}
                inputMode="numeric"
              />
            </Field>
          </div>

          {form.type === 'http' && (
            <Field
              id="monitor-status"
              label="Accepted status codes"
              hint='Codes and ranges, e.g. "200-299, 301". Redirects are followed.'
            >
              <input
                id="monitor-status"
                className={`${input} font-mono`}
                value={form.acceptedStatus}
                onChange={set('acceptedStatus')}
                spellCheck="false"
              />
            </Field>
          )}
        </div>

        <footer className="flex items-center justify-end gap-3 border-t border-line px-5 py-4">
          <p className="mr-auto text-xs text-down" role="alert">
            {error}
          </p>
          <button
            type="button"
            onClick={() => dialogRef.current.close()}
            className="h-9 rounded px-4 text-sm font-medium text-dim hover:bg-hover hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-9 rounded bg-accent px-4 text-sm font-semibold text-ground transition-colors hover:bg-accent-hover disabled:opacity-70"
          >
            {saving ? 'Saving' : monitor ? 'Save' : 'Create'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
