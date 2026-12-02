/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

import { SecurityPluginConfigType } from '..';
import {
  getCustomSessionTtl,
  getSessionTtl,
  SessionTtlRefresher,
  setCustomSessionTtl,
} from './session_ttl';

const config = { session: { ttl: 15 * 60 * 1000, keepalive: true } } as SecurityPluginConfigType;

describe('session inactivity timeout', () => {
  afterEach(() => setCustomSessionTtl(undefined));

  it('uses opensearch_security.session.ttl when no timeout is set from the web interface', () => {
    expect(getCustomSessionTtl()).toBeUndefined();
    expect(getSessionTtl(config)).toBe(15 * 60 * 1000);
  });

  it('uses the timeout set from the web interface over opensearch_security.session.ttl', () => {
    setCustomSessionTtl(30 * 60 * 1000);
    expect(getSessionTtl(config)).toBe(30 * 60 * 1000);
  });

  it.each([
    ['null', null],
    ['a string', '1800000'],
    ['a decimal number', 90000.5],
    ['less than a minute', 59999],
    ['more than 24 hours', 24 * 60 * 60 * 1000 + 1],
  ])('ignores %s', (_, value) => {
    setCustomSessionTtl(30 * 60 * 1000);
    setCustomSessionTtl(value);
    expect(getCustomSessionTtl()).toBeUndefined();
    expect(getSessionTtl(config)).toBe(15 * 60 * 1000);
  });
});

describe('SessionTtlRefresher', () => {
  const logger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn() };
  const callAsInternalUser = jest.fn();
  const refresher = new SessionTtlRefresher({ callAsInternalUser } as any, logger as any, 1000);

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    refresher.stop();
    setCustomSessionTtl(undefined);
  });

  it('reads the timeout from dashboardsinfo as the dashboard server user', async () => {
    callAsInternalUser.mockResolvedValue({ session_ttl: 1800000 });

    await refresher.refresh();

    expect(callAsInternalUser).toHaveBeenCalledWith('opensearch_security.dashboardsinfo');
    expect(getSessionTtl(config)).toBe(1800000);
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('goes back to opensearch_security.session.ttl when the timeout is removed', async () => {
    setCustomSessionTtl(1800000);
    callAsInternalUser.mockResolvedValue({ multitenancy_enabled: false });

    await refresher.refresh();

    expect(getSessionTtl(config)).toBe(15 * 60 * 1000);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('warns about a value out of range and ignores it', async () => {
    callAsInternalUser.mockResolvedValue({ session_ttl: 1000 });

    await refresher.refresh();

    expect(getSessionTtl(config)).toBe(15 * 60 * 1000);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('keeps the last value when the indexer does not answer', async () => {
    setCustomSessionTtl(1800000);
    callAsInternalUser.mockRejectedValue(new Error('No Living connections'));

    await refresher.refresh();

    expect(getSessionTtl(config)).toBe(1800000);
    expect(logger.debug).toHaveBeenCalled();
  });

  it('refreshes on start and then on every interval until stopped', async () => {
    jest.useFakeTimers();
    try {
      callAsInternalUser.mockResolvedValue({ session_ttl: 1800000 });

      refresher.start();
      expect(callAsInternalUser).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(2000);
      expect(callAsInternalUser).toHaveBeenCalledTimes(3);

      refresher.stop();
      jest.advanceTimersByTime(2000);
      expect(callAsInternalUser).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });
});
