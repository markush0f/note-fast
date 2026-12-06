// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const isTauriMock = vi.hoisted(() => vi.fn(() => false));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: isTauriMock }));

import { apiFetch, apiURL, clearAuthToken, getServerURL, normalizeServerURL, setServerURL } from '../../../../src/infrastructure/api/cloud';

beforeEach(() => {
  localStorage.clear();
  isTauriMock.mockReturnValue(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cloud API client', () => {
  it('validates and normalizes desktop server origins', () => {
    expect(normalizeServerURL(' https://ntbk.example.com/ ')).toBe('https://ntbk.example.com');
    expect(normalizeServerURL('')).toBe('');
    expect(() => normalizeServerURL('https://ntbk.example.com/api')).toThrow();
    expect(() => normalizeServerURL('ftp://ntbk.example.com')).toThrow();
  });

  it('uses relative URLs on web and configured origin with bearer auth on Tauri', async () => {
    expect(apiURL('/api/me')).toBe('/api/me');
    isTauriMock.mockReturnValue(true);
    setServerURL('http://127.0.0.1:3000/');
    expect(getServerURL()).toBe('http://127.0.0.1:3000');
    expect(apiURL('/api/me')).toBe('http://127.0.0.1:3000/api/me');

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 200, headers: { 'set-auth-token': 'tok-123' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/api/auth/sign-in/email', { method: 'POST' });
    await apiFetch('/api/me');

    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3000/api/auth/sign-in/email');
    const headers = new Headers(fetchMock.mock.calls[1]?.[1]?.headers);
    expect(headers.get('Authorization')).toBe('Bearer tok-123');

    clearAuthToken();
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await apiFetch('/api/me');
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('Authorization')).toBeNull();
  });
});
