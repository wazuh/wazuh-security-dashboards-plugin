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

import React, { useState } from 'react';
import { mount } from 'enzyme';
import { act } from 'react-dom/test-utils';
import { ComboBoxOptions } from '../../../types';
import { ClusterPermissionPanel } from '../cluster-permission-panel';
import { IndexPermissionRow } from '../index-permission-panel';
import { PENDING_PERMISSION_MESSAGE } from '../permission-combo-box';
import { RoleEdit } from '../role-edit';
import { getRoleDetail, updateRole } from '../../../utils/role-detail-utils';
import { fetchActionGroups } from '../../../utils/action-groups-utils';
import { fetchTenantNameList } from '../../../utils/tenant-utils';
import { getDashboardsInfoSafe } from '../../../../../utils/dashboards-info-utils';

jest.mock('../../../utils/role-detail-utils');
jest.mock('../../../utils/action-groups-utils');
jest.mock('../../../utils/tenant-utils');
jest.mock('../../../utils/storage-utils');
jest.mock('../../../../../utils/dashboards-info-utils');
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useContext: jest.fn().mockReturnValue({ dataSource: { id: 'test' }, setDataSource: jest.fn() }),
}));

const options = [
  'cluster_composite_ops',
  'cluster_composite_ops_ro',
  'read',
  'indices:data/read',
].map((label) => ({ label }));

function typeAndEnter(Box: (p: any) => JSX.Element, text: string) {
  let selected: ComboBoxOptions = [];
  function Harness() {
    const [state, setState] = useState<ComboBoxOptions>([]);
    selected = state;
    return <Box state={state} setState={setState} />;
  }
  const component = mount(<Harness />);
  const input = component.find('input').first();
  act(() => {
    input.simulate('focus');
  });
  input.simulate('change', { target: { value: text } });
  input.simulate('keydown', { key: 'Enter' });
  component.unmount();
  return selected.map((option) => option.label);
}

const cluster = (p: any) => (
  <ClusterPermissionPanel state={p.state} setState={p.setState} optionUniverse={options} />
);
const index = (p: any) => (
  <IndexPermissionRow value={p.state} onChangeHandler={p.setState} permisionOptionsSet={options} />
);

describe.each([
  ['Cluster permissions', cluster],
  ['Index permissions', index],
])('%s box', (_name, Box) => {
  it.each(['cluster_composite_ops_ro', 'cluster_composite_ops', 'read'])(
    'selects %s on Enter',
    (text) => {
      expect(typeAndEnter(Box, text)).toEqual([text]);
    }
  );

  it('does not select text that is not an available option', () => {
    expect(typeAndEnter(Box, 'rea')).toEqual([]);
  });
});

describe.each(['create', 'edit', 'duplicate'] as const)('Role %s with typed text', (action) => {
  const coreStart = {
    http: {},
    uiSettings: { get: jest.fn().mockReturnValue(false) },
    chrome: {
      navGroup: { getNavGroupEnabled: jest.fn().mockReturnValue(false) },
      setBreadcrumbs: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (getRoleDetail as jest.Mock).mockResolvedValue({
      cluster_permissions: [],
      index_permissions: [],
      tenant_permissions: [],
    });
    (fetchActionGroups as jest.Mock).mockResolvedValue({});
    (fetchTenantNameList as jest.Mock).mockResolvedValue([]);
    (getDashboardsInfoSafe as jest.Mock).mockResolvedValue({});
  });

  it.each(['#roles-cluster-permission-box', '#roles-index-permission-box'])(
    'does not save while %s holds unselected text',
    async (boxId) => {
      let component: any;
      await act(async () => {
        component = mount(
          <RoleEdit
            action={action}
            sourceRoleName="role"
            coreStart={coreStart as any}
            depsStart={{ navigation: { ui: { HeaderControl: {} } } } as any}
            params={{} as any}
            config={{ multitenancy: { enabled: false } } as any}
          />
        );
      });
      component.update();

      const input = () => component.find(`input${boxId}`);
      const type = (value: string) => input().simulate('change', { target: { value } });
      const save = () =>
        act(async () => {
          component.find('button[data-test-subj="create-or-update-role"]').simulate('click');
        });
      const leaveBox = () => {
        // OUI listens to the native focusout event to detect blur
        act(() => {
          input()
            .getDOMNode()
            .dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        });
        component.update();
      };

      act(() => {
        input().simulate('focus');
      });
      type('rea');
      leaveBox();
      await save();

      expect(updateRole).not.toHaveBeenCalled();
      expect(component.find('.euiFormErrorText').last().text()).toBe(PENDING_PERMISSION_MESSAGE);

      type('');
      component.update();
      await save();

      expect(updateRole).toHaveBeenCalledTimes(1);
      component.unmount();
    }
  );
});
