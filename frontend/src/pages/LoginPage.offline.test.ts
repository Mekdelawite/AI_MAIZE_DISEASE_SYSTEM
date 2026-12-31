import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ connectionStatus: 'offline' }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ ...state, t: (key: string) => key, language: 'en', theme: 'light',
    setLanguage: vi.fn(), toggleTheme: vi.fn(), notify: vi.fn() }),
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false, effectiveRole: null, canLoginOffline: true,
    login: vi.fn(), loginOffline: vi.fn() }),
}));
vi.mock('../components/common/PwaInstallEntry', () => ({ PwaInstallEntry: () => null }));

import { LoginPage } from './LoginPage';

beforeEach(() => { state.connectionStatus = 'offline'; });

function renderLogin() {
  return renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/login'] }, React.createElement(LoginPage)));
}

describe('login navigation', () => {
  it('keeps offline access visible without public links', () => {
    const html = renderLogin();
    expect(html).toContain('Continue Offline');
    expect(html).not.toContain('<nav');
    for (const path of ['/', '/about', '/register', '/recover-password']) {
      expect(html).not.toContain(`href="${path}"`);
    }
  });

  it('retains public navigation when online', () => {
    state.connectionStatus = 'online';
    const html = renderLogin();
    expect(html).toContain('<nav');
    expect(html).toContain('href="/about"');
    expect(html).toContain('href="/register"');
    expect(html).toContain('href="/recover-password"');
  });
});
