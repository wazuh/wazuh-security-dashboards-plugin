/*
 *   Copyright OpenSearch Contributors
 *
 *   Licensed under the Apache License, Version 2.0 (the "License").
 *   You may not use this file except in compliance with the License.
 *   A copy of the License is located at
 *
 *       http://www.apache.org/licenses/LICENSE-2.0
 *
 *   or in the "license" file accompanying this file. This file is distributed
 *   on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either
 *   express or implied. See the License for the specific language governing
 *   permissions and limitations under the License.
 */

import { EuiSmallButton, EuiSpacer } from '@elastic/eui';
import React from 'react';
import { CoreStart } from 'opensearch-dashboards/public';
import { toMountPoint } from '../../../../../../src/plugins/opensearch_dashboards_react/public';

// App id and route of Server management > API access control, in the Wazuh main plugin.
const API_ACCESS_CONTROL_APP_ID = 'security';
const WAZUH_ROLES_MAPPING_PATH = '#/security?tab=roleMapping';

// With a user name, the Wazuh plugin opens Create role mapping with that user filled in.
export const openWazuhRolesMapping = (application: CoreStart['application'], userName?: string) =>
  application.navigateToUrl(
    application.getUrlForApp(API_ACCESS_CONTROL_APP_ID, {
      path: userName
        ? `${WAZUH_ROLES_MAPPING_PATH}&userName=${encodeURIComponent(userName)}`
        : WAZUH_ROLES_MAPPING_PATH,
    })
  );

// A core toast, not a cross-page one: those go through sessionStorage and cannot hold a button.
export const addUserNeedsWazuhRoleToast = (
  coreStart: CoreStart,
  title: string,
  userName: string
) => {
  const toast = coreStart.notifications.toasts.addSuccess({
    title,
    text: toMountPoint(
      <>
        <p>To use Wazuh, this account also needs a Wazuh role.</p>
        <EuiSpacer size="s" />
        <EuiSmallButton
          data-test-subj="assign-wazuh-role"
          onClick={() => {
            coreStart.notifications.toasts.remove(toast);
            openWazuhRolesMapping(coreStart.application, userName);
          }}
        >
          Assign a Wazuh role
        </EuiSmallButton>
      </>
    ),
    // Stays until dismissed. This is the longest delay a browser timer accepts.
    toastLifeTimeMs: 2 ** 31 - 1,
  });
};
