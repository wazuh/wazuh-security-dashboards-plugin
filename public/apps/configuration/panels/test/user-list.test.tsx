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

import { EuiBadge, EuiText, EuiInMemoryTable } from '@elastic/eui';
import { shallow } from 'enzyme';
import React, { useContext } from 'react';
import { EMPTY_FIELD_VALUE } from '../../ui-constants';
import { useDeleteConfirmState } from '../../utils/delete-confirm-modal-utils';
import {
  getRoleMappings,
  getUserList,
  InternalUsersListing,
  removeUsersFromRoleMappings,
  requestDeleteUsers,
} from '../../utils/internal-user-list-utils';
import * as toastUtils from '../../utils/toast-utils';
import { dictView, getColumns, UserList } from '../user-list';

jest.mock('../../utils/internal-user-list-utils');
jest.mock('../../../../utils/auth-info-utils', () => ({
  getAuthInfo: jest.fn().mockReturnValue({ user_name: 'user' }),
}));
jest.mock('../../utils/delete-confirm-modal-utils', () => ({
  useDeleteConfirmState: jest.fn().mockReturnValue([jest.fn(), '']),
}));
jest.mock('../../utils/context-menu', () => ({
  useContextMenuState: jest
    .fn()
    .mockImplementation((buttonText, buttonProps, children) => [children, jest.fn()]),
}));
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useContext: jest.fn().mockReturnValue({ dataSource: { id: 'test' }, setDataSource: jest.fn() }), // Mock the useContext hook to return dummy datasource and setdatasource function
}));

import { getAuthInfo } from '../../../../utils/auth-info-utils';
import { buildHashUrl } from '../../utils/url-builder';
import { Action } from '../../types';
import { ResourceType } from '../../../../../common';

describe('User list', () => {
  describe('dictView', () => {
    it('- empty', () => {
      const result = dictView({});

      expect(result).toEqual(EMPTY_FIELD_VALUE);
    });

    it('dictView - non-empty', () => {
      const attr1 = 'attr1';
      const attr2 = 'attr2';
      const value1 = 'value1';
      const value2 = 'value2';
      const result = shallow(dictView({ [attr1]: value1, [attr2]: value2 }));

      expect(result.find(EuiText).at(0).prop('children')).toEqual([attr1, ': ', `"${value1}"`]);
      expect(result.find(EuiText).at(1).prop('children')).toEqual([attr2, ': ', `"${value2}"`]);
    });
  });

  describe('getColumns', () => {
    it('current user', () => {
      const columns = getColumns('user1');
      const usernameRenderer = columns[0].render as (usename: string) => JSX.Element;
      const Container = (props: { username: string }) => usernameRenderer(props.username);
      const result = shallow(<Container username={'user1'} />);

      expect(result.find(EuiBadge).length).toBe(1);
    });

    it('not current user', () => {
      const columns = getColumns('user1');
      const usernameRenderer = columns[0].render as (usename: string) => JSX.Element;
      const Container = (props: { username: string }) => usernameRenderer(props.username);
      const result = shallow(<Container username={'user2'} />);

      expect(result.find(EuiBadge).length).toBe(0);
    });
  });

  describe('UserList', () => {
    const mockCoreStart = {
      http: 1,
      uiSettings: {
        get: jest.fn().mockReturnValue(false),
      },
    };
    const setState = jest.fn();
    jest.spyOn(React, 'useState').mockImplementation((initValue) => [initValue, setState]);

    it('render empty', () => {
      const component = shallow(
        <UserList
          coreStart={mockCoreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );

      expect(component.find(EuiInMemoryTable).prop('items')).toEqual([]);
    });

    it('fetch data', () => {
      jest.spyOn(React, 'useEffect').mockImplementationOnce((f) => f());
      shallow(
        <UserList
          coreStart={mockCoreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );

      expect(getUserList).toBeCalled();
      expect(getAuthInfo).toBeCalled();
    });

    it('fetch data error', () => {
      jest.spyOn(React, 'useEffect').mockImplementationOnce((f) => f());
      getUserList.mockImplementationOnce(() => {
        throw new Error();
      });
      // Hide the error message
      jest.spyOn(console, 'log').mockImplementationOnce(() => {});
      shallow(
        <UserList
          coreStart={mockCoreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );

      // Expect error flag set to true
      expect(setState).toBeCalledWith(true);
    });

    it('delete user', (done) => {
      (requestDeleteUsers as jest.Mock).mockResolvedValueOnce([]);
      shallow(
        <UserList
          coreStart={mockCoreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );
      const deleteFunc = useDeleteConfirmState.mock.calls[0][0];

      deleteFunc();

      process.nextTick(() => {
        expect(requestDeleteUsers).toBeCalled();
        done();
      });
    });

    describe('delete result', () => {
      const users = [{ username: 'user_1' }, { username: 'user_2' }];
      let setUsers: jest.Mock;
      let setSelected: jest.Mock;
      let addToast: jest.Mock;

      const runDelete = async (roleMappings: object | undefined, removeMappings: boolean) => {
        jest.clearAllMocks();
        setUsers = jest.fn();
        setSelected = jest.fn();
        addToast = jest.fn();
        jest.spyOn(toastUtils, 'useToastState').mockReturnValueOnce([[], addToast, jest.fn()]);
        jest.spyOn(React, 'useState').mockRestore();
        jest
          .spyOn(React, 'useState')
          .mockImplementationOnce(() => [users, setUsers])
          .mockImplementationOnce(() => [false, jest.fn()])
          .mockImplementationOnce(() => [false, jest.fn()])
          .mockImplementationOnce(() => [users, setSelected])
          // The named `useState` calls between these are not reached by this spy.
          .mockImplementationOnce(() => [roleMappings, jest.fn()])
          .mockImplementationOnce(() => [removeMappings, jest.fn()])
          .mockImplementationOnce(() => [users.map((user) => user.username), jest.fn()])
          .mockImplementationOnce(() => [false, jest.fn()]);
        shallow(
          <UserList
            coreStart={mockCoreStart as any}
            depsStart={{ navigation: {} }}
            params={{} as any}
            config={{} as any}
          />
        );
        await (useDeleteConfirmState as jest.Mock).mock.calls[0][0]();
      };

      it('keeps the users that were not deleted and removes mappings of the rest only', async () => {
        (requestDeleteUsers as jest.Mock).mockResolvedValueOnce(['user_2']);
        (removeUsersFromRoleMappings as jest.Mock).mockResolvedValueOnce([]);
        await runDelete({}, true);

        expect(setUsers.mock.calls[0][0](users)).toEqual([users[1]]);
        expect(setSelected.mock.calls[0][0](users)).toEqual([users[1]]);
        expect(removeUsersFromRoleMappings).toBeCalledWith(1, ['user_1'], 'test');
        expect(addToast).toHaveBeenCalledTimes(1);
        expect(addToast.mock.calls[0][0].text).toBe('Not deleted: user_2. Deleted: user_1.');
      });

      it('says which role mappings still have deleted users', async () => {
        (requestDeleteUsers as jest.Mock).mockResolvedValueOnce([]);
        (removeUsersFromRoleMappings as jest.Mock).mockResolvedValueOnce([
          { roleName: 'readall', users: ['user_1'] },
        ]);
        await runDelete({}, true);

        expect(addToast.mock.calls[0][0].text).toContain('readall (user_1)');
      });

      it('says that no role mapping was updated when they cannot be read', async () => {
        jest.spyOn(console, 'error').mockImplementationOnce(() => {});
        (requestDeleteUsers as jest.Mock).mockResolvedValueOnce([]);
        (removeUsersFromRoleMappings as jest.Mock).mockRejectedValueOnce(new Error());
        await runDelete({}, true);

        expect(addToast.mock.calls[0][0].text).toContain('No role mapping was updated');
      });

      it('leaves role mappings when not asked to remove them', async () => {
        (requestDeleteUsers as jest.Mock).mockResolvedValueOnce([]);
        await runDelete({}, false);

        expect(removeUsersFromRoleMappings).not.toBeCalled();
        expect(addToast).not.toBeCalled();
      });
    });
  });

  describe('Delete click', () => {
    const coreStart = {
      http: { basePath: { serverBasePath: '' } },
      uiSettings: { get: jest.fn().mockReturnValue(false) },
    };
    const showModal = jest.fn();
    const users = [{ username: 'user_1' }];
    const flush = () => new Promise((resolve) => process.nextTick(resolve));
    const pending = () => {
      let resolve: (value: any) => void = () => {};
      const promise = new Promise((done) => (resolve = done));
      return { promise, resolve };
    };
    const mockDataSource = (id?: string) =>
      (useContext as jest.Mock).mockReturnValue({
        dataSource: id === undefined ? undefined : { id },
        setDataSource: jest.fn(),
      });

    afterEach(() => {
      mockDataSource('test');
      jest.spyOn(React, 'useEffect').mockRestore();
    });

    const clickDelete = async (listed: object[] = []) => {
      jest.clearAllMocks();
      jest.spyOn(React, 'useState').mockRestore();
      (useDeleteConfirmState as jest.Mock).mockReturnValue([showModal, '']);
      (requestDeleteUsers as jest.Mock).mockResolvedValue([]);
      (removeUsersFromRoleMappings as jest.Mock).mockResolvedValue([]);
      // Reset, as a queued value stays when a load fails before asking for the users.
      (getUserList as jest.Mock).mockReset().mockResolvedValueOnce(listed);
      // Shallow rendering skips effects, so the load of the latest render is run by hand.
      let loadUsers: any = () => {};
      jest.spyOn(React, 'useEffect').mockImplementation((effect) => {
        loadUsers = effect;
      });
      const component = shallow(
        <UserList
          coreStart={coreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );
      const select = (selected: object[]) =>
        (component.find(EuiInMemoryTable).prop('selection') as any).onSelectionChange(selected);
      loadUsers();
      await flush();
      const deleteButton = () => component.find('[data-test-subj="delete"]');
      const switchDataSource = (id?: string) => {
        mockDataSource(id);
        component.setProps({});
      };
      const listedUsers = () => component.find(EuiInMemoryTable).prop('items');
      select(users);
      deleteButton().simulate('click');
      await flush();
      const reload = () => loadUsers();
      return { component, select, deleteButton, switchDataSource, listedUsers, reload };
    };
    // The latest arguments of the confirmation hook: [handleDelete, entity, text].
    const lastModal = () => (useDeleteConfirmState as jest.Mock).mock.calls.slice(-1)[0];

    it('reads the mappings of the data source and opens the confirmation with them', async () => {
      const mappings = { readall: { users: ['user_1'] } };
      (getRoleMappings as jest.Mock).mockResolvedValueOnce(mappings);
      const { select } = await clickDelete();

      expect(getRoleMappings).toBeCalledWith(coreStart.http, 'test');
      expect(showModal).toBeCalled();
      expect(lastModal()[2].props.roleMappings).toBe(mappings);

      // A selection made after the click is not deleted.
      select([...users, { username: 'user' }]);
      expect(lastModal()[2].props.users).toEqual(['user_1']);
      await lastModal()[0]();
      expect(requestDeleteUsers).toBeCalledWith(coreStart.http, ['user_1'], 'test');
    });

    it('opens the confirmation without mappings when they cannot be read', async () => {
      jest.spyOn(console, 'error').mockImplementationOnce(() => {});
      (getRoleMappings as jest.Mock).mockRejectedValueOnce(new Error());
      await clickDelete();

      expect(showModal).toBeCalled();
      expect(lastModal()[2].props.roleMappings).toBeUndefined();
    });

    it('does not open the confirmation if the data source changed meanwhile', async () => {
      const mappings = pending();
      (getRoleMappings as jest.Mock).mockReturnValueOnce(mappings.promise);
      const { switchDataSource } = await clickDelete();

      switchDataSource('other');
      mappings.resolve({});
      await flush();

      expect(showModal).not.toBeCalled();
    });

    it('renders and ignores Delete without a data source', async () => {
      // The initial load logs that it has no data source.
      jest.spyOn(console, 'log').mockImplementationOnce(() => {});
      mockDataSource(undefined);
      await clickDelete();

      expect(getRoleMappings).not.toBeCalled();
      expect(showModal).not.toBeCalled();
    });

    it.each([['other'], [undefined]])(
      'does not delete if the data source is %s on confirm',
      async (id) => {
        const addToast = jest.fn();
        const spy = jest
          .spyOn(toastUtils, 'useToastState')
          .mockReturnValue([[], addToast, jest.fn()]);
        const { switchDataSource } = await clickDelete(users);

        switchDataSource(id);
        await lastModal()[0]();
        spy.mockRestore();

        expect(requestDeleteUsers).not.toBeCalled();
        expect(addToast.mock.calls[0][0].text).toContain('No user was deleted');
      }
    );

    it('clears the selection when the data source changes', async () => {
      const { switchDataSource, reload, deleteButton } = await clickDelete(users);
      expect(deleteButton().prop('disabled')).toBe(false);

      switchDataSource('other');
      (getUserList as jest.Mock).mockResolvedValueOnce(users);
      reload();
      await flush();

      expect(deleteButton().prop('disabled')).toBe(true);
    });

    it('deletes once when confirmed twice before the next render', async () => {
      await clickDelete(users);
      const confirm = lastModal()[0];

      await Promise.all([confirm(), confirm()]);

      expect(requestDeleteUsers).toHaveBeenCalledTimes(1);
    });

    it('disables Delete while deleting and keeps the selection made meanwhile', async () => {
      const listed = [{ username: 'user_1' }, { username: 'user_2' }];
      const { select, deleteButton, listedUsers } = await clickDelete(listed);
      const deletion = pending();
      (requestDeleteUsers as jest.Mock).mockReturnValueOnce(deletion.promise);

      const deleteDone = lastModal()[0]();
      select([listed[1]]);
      expect(deleteButton().prop('disabled')).toBe(true);

      deletion.resolve([]);
      await deleteDone;

      expect(listedUsers()).toEqual([listed[1]]);
      expect(deleteButton().prop('disabled')).toBe(false);
      deleteButton().simulate('click');
      await flush();
      expect(lastModal()[2].props.users).toEqual(['user_2']);
    });

    it('leaves the list alone if the data source changed while deleting', async () => {
      const { switchDataSource, listedUsers } = await clickDelete(users);
      const deletion = pending();
      (requestDeleteUsers as jest.Mock).mockReturnValueOnce(deletion.promise);

      const deleteDone = lastModal()[0]();
      switchDataSource('other');
      deletion.resolve([]);
      await deleteDone;

      expect(requestDeleteUsers).toBeCalledWith(coreStart.http, ['user_1'], 'test');
      expect(listedUsers()).toEqual(users);
    });
  });

  describe('Action menu click', () => {
    const mockCoreStart = {
      http: {
        basePath: {
          serverBasePath: '',
        },
      },
      uiSettings: {
        get: jest.fn().mockReturnValue(false),
      },
    };
    let component;
    const mockUserListingData: InternalUsersListing = {
      username: 'user_1',
      attributes: { key: 'value' },
      backend_roles: ['backend_role1'],
    };
    beforeEach(() => {
      jest.spyOn(React, 'useState').mockRestore();
      jest
        .spyOn(React, 'useState')
        .mockImplementationOnce(() => [[mockUserListingData], jest.fn()])
        .mockImplementationOnce(() => [false, jest.fn()])
        .mockImplementationOnce(() => [false, jest.fn()])
        .mockImplementationOnce(() => [[mockUserListingData], jest.fn()])
        .mockImplementationOnce(() => ['', jest.fn()])
        .mockImplementationOnce(() => [false, jest.fn()])
        .mockImplementationOnce(() => [null, jest.fn()]);
      component = shallow(
        <UserList
          coreStart={mockCoreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );
    });

    it('Edit click', () => {
      component.find('[data-test-subj="edit"]').simulate('click');
      expect(window.location.hash).toBe(
        buildHashUrl(ResourceType.users, Action.edit, mockUserListingData.username)
      );
    });

    it('Duplicate click', () => {
      component.find('[data-test-subj="duplicate"]').simulate('click');
      expect(window.location.hash).toBe(
        buildHashUrl(ResourceType.users, Action.duplicate, mockUserListingData.username)
      );
    });
  });

  describe('AccessError component', () => {
    const mockCoreStart = {
      http: {
        basePath: {
          serverBasePath: '',
        },
      },
      uiSettings: {
        get: jest.fn().mockReturnValue(false),
      },
    };
    let component;
    beforeEach(() => {
      jest.spyOn(React, 'useState').mockRestore();
      jest
        .spyOn(React, 'useState')
        .mockImplementationOnce(() => [[], jest.fn()])
        .mockImplementationOnce(() => [false, jest.fn()])
        .mockImplementationOnce(() => [[true], jest.fn()])
        .mockImplementationOnce(() => [[], jest.fn()])
        .mockImplementationOnce(() => ['', jest.fn()])
        .mockImplementationOnce(() => [false, jest.fn()])
        .mockImplementationOnce(() => [null, jest.fn()]);
      component = shallow(
        <UserList
          coreStart={mockCoreStart as any}
          depsStart={{ navigation: {} }}
          params={{} as any}
          config={{} as any}
        />
      );
    });

    it('should load access error component', () => {
      expect(component).toMatchSnapshot();
    });
  });
});
