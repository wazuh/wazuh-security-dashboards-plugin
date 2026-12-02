/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiGlobalToastList,
  EuiLoadingContent,
  EuiSpacer,
} from '@elastic/eui';
import { CoreStart } from 'opensearch-dashboards/public';
import {
  API_ENDPOINT_SESSION_SETTINGS,
  SESSION_TTL_MAX_MS,
  SESSION_TTL_MIN_MS,
  SessionSettings,
} from '../../../../../common/session_settings';
import { PanelWithHeader } from '../../utils/panel-with-header';
import { createLocalClusterRequestContext } from '../../utils/request-utils';
import { createErrorToast, createSuccessToast, useToastState } from '../../utils/toast-utils';

const MS_PER_MINUTE = 60 * 1000;
const MIN_MINUTES = SESSION_TTL_MIN_MS / MS_PER_MINUTE;
const MAX_MINUTES = SESSION_TTL_MAX_MS / MS_PER_MINUTE;

function formatMinutes(ms: number): string {
  const minutes = Math.round((ms / MS_PER_MINUTE) * 100) / 100;
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function parseMinutes(value: string): number | undefined {
  const minutes = Number(value);
  return value.trim() !== '' &&
    Number.isInteger(minutes) &&
    minutes >= MIN_MINUTES &&
    minutes <= MAX_MINUTES
    ? minutes
    : undefined;
}

function getErrorMessage(error: any): string {
  return error?.body?.message || error?.message || 'Unknown error';
}

export function SessionSettingsPanel(props: { coreStart: CoreStart }) {
  const { http } = props.coreStart;
  const [settings, setSettings] = useState<SessionSettings>();
  const [minutes, setMinutes] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [toasts, addToast, removeToast] = useToastState();

  const applySettings = useCallback((value: SessionSettings) => {
    setSettings(value);
    setMinutes(String(Math.round(value.ttl / MS_PER_MINUTE)));
  }, []);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        applySettings(
          await createLocalClusterRequestContext().httpGet<SessionSettings>({
            http,
            url: API_ENDPOINT_SESSION_SETTINGS,
          })
        );
        setLoadError('');
      } catch (error) {
        setLoadError(getErrorMessage(error));
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [http, applySettings]);

  const save = async (ttl: number | null) => {
    setSaving(true);
    try {
      const updated = await createLocalClusterRequestContext().httpPut<SessionSettings>({
        http,
        url: API_ENDPOINT_SESSION_SETTINGS,
        body: { ttl },
      });
      applySettings(updated);
      addToast(
        createSuccessToast(
          'sessionSettingsSaved',
          'Session inactivity timeout saved',
          ttl === null
            ? `The default of ${formatMinutes(updated.ttl)} applies again.`
            : `Sessions now end after ${formatMinutes(updated.ttl)} without activity.`
        )
      );
    } catch (error) {
      addToast(
        createErrorToast(
          'sessionSettingsFailed',
          'Failed to save the session inactivity timeout',
          getErrorMessage(error)
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const parsedMinutes = parseMinutes(minutes);
  const isChanged =
    settings !== undefined &&
    parsedMinutes !== undefined &&
    parsedMinutes * MS_PER_MINUTE !== settings.ttl;

  const renderContent = () => {
    if (loading) {
      return <EuiLoadingContent lines={2} />;
    }
    if (!settings) {
      return (
        <EuiCallOut
          title="Could not load the session inactivity timeout"
          color="danger"
          iconType="alert"
          size="s"
        >
          {loadError}
        </EuiCallOut>
      );
    }
    return (
      <>
        <EuiFormRow
          label="Inactivity timeout (minutes)"
          helpText={
            settings.customTtl === null
              ? `Using the default of ${formatMinutes(
                  settings.defaultTtl
                )}, set by opensearch_security.session.ttl.`
              : `Set from this page. The default, set by opensearch_security.session.ttl, is ${formatMinutes(
                  settings.defaultTtl
                )}.`
          }
          isInvalid={minutes !== '' && parsedMinutes === undefined}
          error={`Enter a whole number of minutes from ${MIN_MINUTES} to ${MAX_MINUTES}.`}
        >
          <EuiFieldNumber
            value={minutes}
            min={MIN_MINUTES}
            max={MAX_MINUTES}
            step={1}
            onChange={(event) => setMinutes(event.target.value)}
            isInvalid={minutes !== '' && parsedMinutes === undefined}
            data-test-subj="session-ttl-minutes"
          />
        </EuiFormRow>
        {!settings.keepalive && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" iconType="iInCircle" title="Keepalive is off">
              opensearch_security.session.keepalive is false, so sessions end this long after
              sign-in, whatever the activity.
            </EuiCallOut>
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup gutterSize="s" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButton
              fill
              size="s"
              isLoading={saving}
              isDisabled={!isChanged || saving}
              onClick={() => save(parsedMinutes! * MS_PER_MINUTE)}
              data-test-subj="session-ttl-save"
            >
              Save
            </EuiButton>
          </EuiFlexItem>
          {settings.customTtl !== null && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty
                size="s"
                isDisabled={saving}
                onClick={() => save(null)}
                data-test-subj="session-ttl-reset"
              >
                Use the default
              </EuiButtonEmpty>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </>
    );
  };

  return (
    <>
      <PanelWithHeader
        headerText="Session"
        headerSubText="Users are signed out after this time without activity. The timeout applies to all users and tenants: to new sessions at once, and to open sessions at their next request."
      >
        {renderContent()}
      </PanelWithHeader>
      <EuiGlobalToastList toasts={toasts} toastLifeTimeMs={10000} dismissToast={removeToast} />
    </>
  );
}
