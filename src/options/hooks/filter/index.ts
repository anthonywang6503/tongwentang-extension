import type { Reducer } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { getDefaultPref } from '../../../preference/default';
import type { PrefFilter, PrefFilterRule } from '../../../preference/types/v2';
import { getStorage, listenStorage, setStorage } from '../../../service/storage/storage';

export type UseFilterRuleAction =
  | { type: 'DELETE'; payload: PrefFilterRule }
  | { type: 'ADD' | 'UPDATE'; payload: PrefFilterRule }
  | { type: 'UP' | 'DOWN'; payload: number }
  | { type: 'RESET'; payload: PrefFilterRule[] };

export const applyFilterRuleAction: Reducer<PrefFilterRule[], UseFilterRuleAction> = (rules, action) => {
  switch (action.type) {
    case 'ADD': {
      const cleanRule = { ...action.payload, regexp: null };
      const existingIndex = rules.findIndex(r => r.pattern === cleanRule.pattern);
      return existingIndex === -1
        ? [cleanRule, ...rules]
        : Object.assign([...rules], { [existingIndex]: { ...cleanRule, id: rules[existingIndex].id } });
    }
    case 'UPDATE': {
      const cleanRule = { ...action.payload, regexp: null };
      return Object.assign([...rules], { [rules.findIndex(r => r.id === cleanRule.id)]: cleanRule });
    }
    case 'DELETE':
      return rules.filter(r => r.id !== action.payload.id);
    case 'UP':
      return Object.assign([...rules], {
        [action.payload - 1]: rules[action.payload],
        [action.payload]: rules[action.payload - 1],
      });
    case 'DOWN':
      return Object.assign([...rules], {
        [action.payload]: rules[action.payload + 1],
        [action.payload + 1]: rules[action.payload],
      });
    case 'RESET':
      return action.payload;
  }
};

const sanitizeRules = (rules: PrefFilterRule[]): PrefFilterRule[] => rules.map(rule => ({ ...rule, regexp: null }));

export const useFilter = () => {
  const [filter, setFilter] = useState<PrefFilter>(getDefaultPref().filter);

  useEffect(() => {
    void getStorage('filter').then(({ filter: stored }) => {
      setFilter(stored);
    });
    return listenStorage(
      ({ filter: change }) => {
        if (change?.newValue) {
          setFilter(change.newValue as PrefFilter);
        }
      },
      { keys: ['filter'], areaName: ['local'] },
    );
  }, []);

  const setEnable = useCallback((enabled: boolean) => {
    setFilter(prev => {
      const next = { enabled, rules: sanitizeRules(prev.rules) };
      void setStorage({ filter: next });
      return next;
    });
  }, []);

  const setRules = useCallback((action: UseFilterRuleAction) => {
    setFilter(prev => {
      const nextRules = sanitizeRules(applyFilterRuleAction(prev.rules, action));
      const next = { enabled: prev.enabled, rules: nextRules };
      if (action.type !== 'RESET') {
        void setStorage({ filter: next });
      }
      return next;
    });
  }, []);

  const saveFilter = useCallback(
    async () => setStorage({ filter: { enabled: filter.enabled, rules: sanitizeRules(filter.rules) } }),
    [filter],
  );

  return { enabled: filter.enabled, setEnable, rules: filter.rules, setRules, saveFilter };
};
