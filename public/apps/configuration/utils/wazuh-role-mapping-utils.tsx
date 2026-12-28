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

import { CoreStart } from 'opensearch-dashboards/public';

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
