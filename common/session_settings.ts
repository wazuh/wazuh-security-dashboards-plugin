/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

// Session inactivity timeout set by an administrator from the Security app. The value is stored in
// the dynamic configuration of the indexer security plugin (`config.dynamic.kibana.session_ttl`)
// and wins over `opensearch_security.session.ttl`, which stays as the default.

export const API_ENDPOINT_SESSION_SETTINGS = '/api/v1/configuration/session';

export const SESSION_TTL_MIN_MS = 60 * 1000;
export const SESSION_TTL_MAX_MS = 24 * 60 * 60 * 1000;

export interface SessionSettings {
  // Timeout in use, in milliseconds.
  ttl: number;
  // Timeout set from the web interface, or null when none is set.
  customTtl: number | null;
  // `opensearch_security.session.ttl`, used when no timeout is set from the web interface.
  defaultTtl: number;
  keepalive: boolean;
}

export function isValidSessionTtl(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= SESSION_TTL_MIN_MS &&
    value <= SESSION_TTL_MAX_MS
  );
}
