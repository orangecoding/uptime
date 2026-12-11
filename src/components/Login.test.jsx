import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Login from './Login.jsx';

beforeEach(() => {
  // jsdom has no canvas; the backdrop just draws nothing.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

const fill = (password) => {
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
};

describe('Login', () => {
  it('signs in with the entered password', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));
    const onSignedIn = vi.fn();
    render(<Login onSignedIn={onSignedIn} />);
    fill('secret');
    await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalled());
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ password: 'secret' });
  });

  it('shows the error from the server', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'INVALID_CREDENTIALS', message: 'Wrong password.' },
        }),
        { status: 401 },
      ),
    );
    render(<Login onSignedIn={vi.fn()} />);
    fill('nope');
    expect(await screen.findByText('Wrong password.')).toBeInTheDocument();
  });

  it('says when the IP is blocked', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: 'IP_BANNED', message: 'blocked', until: Date.now() } }),
        { status: 403 },
      ),
    );
    render(<Login onSignedIn={vi.fn()} />);
    fill('nope');
    expect(await screen.findByText(/This IP address is blocked until/)).toBeInTheDocument();
  });

  it('asks for the password before sending anything', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    render(<Login onSignedIn={vi.fn()} />);
    fill('');
    expect(screen.getByText('Enter the password.')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});
