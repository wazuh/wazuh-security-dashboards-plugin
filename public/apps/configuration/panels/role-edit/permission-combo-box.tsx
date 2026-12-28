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

import { EuiCompressedComboBox, EuiCompressedFormRow } from '@elastic/eui';
import React, { useEffect, useRef, useState } from 'react';
import { ComboBoxOptions } from '../../types';

export const PENDING_PERMISSION_MESSAGE = 'Select a permission from the list';

/**
 * Combo box that only accepts available permissions. While it holds any other text, it is
 * registered in `pendingBoxes` so the form can refuse to save.
 */
export function PermissionComboBox(props: {
  id: string;
  options: ComboBoxOptions;
  selectedOptions: ComboBoxOptions;
  onChange: (s: ComboBoxOptions) => void;
  pendingBoxes?: Set<object>;
}) {
  const { id, options, selectedOptions, onChange, pendingBoxes } = props;
  const [searchValue, setSearchValue] = useState('');
  const [hasFocus, setHasFocus] = useState(false);
  const [box] = useState({});
  const comboBox = useRef<any>(null);

  const text = searchValue.trim().toLowerCase();
  const matchesText = (option: { label: string }) => option.label.toLowerCase() === text;
  const match = options.flatMap((option) => option.options ?? [option]).find(matchesText);
  const isPending = text !== '' && !selectedOptions.some(matchesText);

  useEffect(() => {
    if (!isPending) return;
    pendingBoxes?.add(box);
    return () => {
      pendingBoxes?.delete(box);
    };
  }, [isPending, pendingBoxes, box]);

  return (
    <EuiCompressedFormRow
      id={id}
      fullWidth
      isInvalid={isPending && !hasFocus}
      error={PENDING_PERMISSION_MESSAGE}
    >
      <EuiCompressedComboBox
        ref={comboBox}
        placeholder="Search for action group name or permission name"
        options={options}
        selectedOptions={selectedOptions}
        onChange={onChange}
        onSearchChange={(value) => {
          // OUI keeps the last picked position highlighted, and Enter would add it over the text.
          comboBox.current?.clearActiveOption();
          setSearchValue(value);
        }}
        // Only set on an exact match, so the list never offers to add a custom permission.
        onCreateOption={
          match &&
          (() => {
            // Returning nothing makes OUI clear the text, also when it was already selected.
            if (!selectedOptions.some(matchesText)) onChange([...selectedOptions, match]);
          })
        }
        onFocus={() => setHasFocus(true)}
        onBlur={() => setHasFocus(false)}
      />
    </EuiCompressedFormRow>
  );
}
