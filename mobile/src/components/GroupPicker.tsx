import React from 'react';
import { Select } from './Select';
import { useAuth } from '../state/AuthContext';

/** Which group a screen is showing. Not there at all for people with only one. */
export function GroupPicker() {
  const { groups, group, openGroup } = useAuth();
  if (!group) return null;

  // A SuperAdmin can be looking at a group that is not one of their own.
  const choices = groups.some(({ id }) => id === group.id) ? groups : [group, ...groups];
  if (choices.length < 2) return null;

  return (
    <Select
      label="Group"
      value={group.id}
      options={choices.map(({ id, name }) => ({ value: id, label: name, icon: 'people-outline' }))}
      onChange={(id) => {
        const next = choices.find((choice) => choice.id === id);
        if (next) openGroup(next);
      }}
    />
  );
}
