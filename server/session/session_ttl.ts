/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

import { Logger, OpenSearchClient } from 'opensearch-dashboards/server';
import { SecurityPluginConfigType } from '..';
import { isValidSessionTtl } from '../../common/session_settings';

export const SESSION_TTL_REFRESH_INTERVAL_MS = 30 * 1000;

// The timeout is read on every authenticated request, so it is kept in memory. Each dashboard
// node refreshes it from the indexer on a timer, and the node that saves a new value applies it
// at once.
let customSessionTtl: number | undefined;

/** Session inactivity timeout in use, in milliseconds. */
export function getSessionTtl(config: SecurityPluginConfigType): number {
  return customSessionTtl ?? config.session.ttl;
}

/** Timeout set from the web interface, or undefined when none is set. */
export function getCustomSessionTtl(): number | undefined {
  return customSessionTtl;
}

/** Stores the timeout read from the indexer. A missing or invalid value clears it. */
export function setCustomSessionTtl(value: unknown): void {
  customSessionTtl = isValidSessionTtl(value) ? value : undefined;
}

// The poll uses the new client on purpose. When a response of the legacy client ends before its
// request is fully sent, the socket is never returned to the pool and nothing listens for its
// errors: two minutes later its timeout ends the dashboard process with "Socket timeout".
export class SessionTtlRefresher {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly client: OpenSearchClient,
    private readonly logger: Logger,
    private readonly intervalMs: number = SESSION_TTL_REFRESH_INTERVAL_MS
  ) {}

  public async refresh(): Promise<void> {
    let value: unknown;
    try {
      const { body } = await this.client.transport.request({
        method: 'GET',
        path: '/_plugins/_security/dashboardsinfo',
      });
      value = (body as { session_ttl?: unknown } | undefined)?.session_ttl;
    } catch (error: any) {
      // Keep the last known value: an indexer that does not answer must not change the timeout.
      this.logger.debug(`Could not read the session inactivity timeout: ${error.message}`);
      return;
    }

    if (value !== undefined && value !== null && !isValidSessionTtl(value)) {
      this.logger.warn(
        `Ignoring the session inactivity timeout of the dynamic configuration: ${JSON.stringify(
          value
        )} is not a whole number of milliseconds in the allowed range`
      );
    }
    const previous = customSessionTtl;
    setCustomSessionTtl(value);
    if (customSessionTtl !== previous) {
      this.logger.info(
        customSessionTtl === undefined
          ? 'Session inactivity timeout: using opensearch_security.session.ttl'
          : `Session inactivity timeout: using ${customSessionTtl} ms from the dynamic configuration`
      );
    }
  }

  public start(): void {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), this.intervalMs);
    this.timer.unref?.();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
