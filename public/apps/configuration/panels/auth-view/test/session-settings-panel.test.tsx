/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SessionSettingsPanel } from '../session-settings-panel';
import { API_ENDPOINT_SESSION_SETTINGS } from '../../../../../../common/session_settings';

const defaultSettings = { ttl: 900000, customTtl: null, defaultTtl: 900000, keepalive: true };

function renderPanel(settings: object = defaultSettings) {
  const http = {
    get: jest.fn().mockResolvedValue(settings),
    put: jest.fn(),
  };
  render(<SessionSettingsPanel coreStart={{ http } as any} />);
  return http;
}

const minutesInput = () =>
  screen.findByLabelText('Inactivity timeout (minutes)') as Promise<HTMLInputElement>;
const saveButton = () => screen.getByRole('button', { name: 'Save' });

describe('Session settings panel', () => {
  it('shows the default timeout in minutes', async () => {
    const http = renderPanel();

    expect((await minutesInput()).value).toBe('15');
    expect(http.get).toHaveBeenCalledWith(API_ENDPOINT_SESSION_SETTINGS, expect.anything());
    expect(screen.getByText(/Using the default of 15 minutes/)).toBeTruthy();
    expect(saveButton()).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: 'Use the default' })).toBeNull();
  });

  it('shows the timeout set from this page and lets the administrator go back to the default', async () => {
    const http = renderPanel({ ...defaultSettings, ttl: 1800000, customTtl: 1800000 });
    http.put.mockResolvedValue(defaultSettings);

    expect((await minutesInput()).value).toBe('30');
    expect(screen.getByText(/Set from this page/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Use the default' }));

    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1));
    expect(http.put).toHaveBeenCalledWith(API_ENDPOINT_SESSION_SETTINGS, {
      body: JSON.stringify({ ttl: null }),
      query: expect.anything(),
    });
    expect(await screen.findByText(/The default of 15 minutes applies again/)).toBeTruthy();
    expect((await minutesInput()).value).toBe('15');
  });

  it('saves a new timeout in milliseconds', async () => {
    const http = renderPanel();
    http.put.mockResolvedValue({ ...defaultSettings, ttl: 1800000, customTtl: 1800000 });

    fireEvent.change(await minutesInput(), { target: { value: '30' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1));
    expect(http.put).toHaveBeenCalledWith(API_ENDPOINT_SESSION_SETTINGS, {
      body: JSON.stringify({ ttl: 1800000 }),
      query: expect.anything(),
    });
    expect(await screen.findByText(/Sessions now end after 30 minutes/)).toBeTruthy();
  });

  it.each(['0', '1441', '1.5', ''])('does not save %j minutes', async (value) => {
    renderPanel();

    fireEvent.change(await minutesInput(), { target: { value } });

    expect(saveButton()).toHaveProperty('disabled', true);
  });

  it('shows the error of a refused change', async () => {
    const http = renderPanel();
    http.put.mockRejectedValue({ body: { message: 'No permission to access the REST API' } });

    fireEvent.change(await minutesInput(), { target: { value: '30' } });
    fireEvent.click(saveButton());

    expect(await screen.findByText('Failed to save the session inactivity timeout')).toBeTruthy();
    expect(screen.getByText('No permission to access the REST API')).toBeTruthy();
    expect((await minutesInput()).value).toBe('30');
  });

  it('warns when keepalive is off', async () => {
    renderPanel({ ...defaultSettings, keepalive: false });

    expect(await screen.findByText('Keepalive is off')).toBeTruthy();
  });

  it('shows why the settings could not be loaded', async () => {
    const http = { get: jest.fn().mockRejectedValue({ body: { message: 'Forbidden' } }) };
    render(<SessionSettingsPanel coreStart={{ http } as any} />);

    expect(await screen.findByText('Could not load the session inactivity timeout')).toBeTruthy();
    expect(screen.getByText('Forbidden')).toBeTruthy();
  });
});
