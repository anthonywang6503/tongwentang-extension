import { isHostOnlyPattern } from '../../preference/filter-rule';
import type { Pref } from '../../preference/types/lastest';
import type { FilterTarget, PrefFilterRule } from '../../preference/types/v2';

const findRule = (rules: PrefFilterRule[], url: URL) =>
  rules.find(rule =>
    !rule.regexp ? false : isHostOnlyPattern(rule.pattern) ? rule.regexp.test(url.host) : rule.regexp.test(url.href),
  );

export const getTargetByFilter = (pref: Pref, url: string): FilterTarget | undefined => {
  const rule = pref.filter.enabled ? findRule(pref.filter.rules, new URL(url)) : undefined;

  return rule ? rule.target : undefined;
};
