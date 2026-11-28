import { getRandomId } from '../../utilities';
import type { Pref } from '../types/lastest';
import type { PrefFilterRule, RegExpMaybe } from '../types/v2';

export const REGEXP_PATTERN = /^\/(.+)\/([gimsuy]{0,6})$/;
export const DOMAIN_PATTERN = /^(?:localhost|(?:[\w*-]+\.)+[\w*-]+|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?$/;

export const normalizeFilterPattern = (pattern: string): string => pattern.trim();

export const isUrlLike = (pattern: string) => /https?:(\/?\/?)[^\s]+/.test(pattern);
export const isDomainLike = (pattern: string) => DOMAIN_PATTERN.test(normalizeFilterPattern(pattern));

const escapeRegex = (str: string): string => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

const createRegExpWithRegexLike = (pattern: string): RegExpMaybe => {
  try {
    const match = REGEXP_PATTERN.exec(normalizeFilterPattern(pattern));
    if (!match) return null;
    const [, body = '', options = ''] = match;
    return new RegExp(body, [...new Set(options)].join(''));
  } catch {
    return null;
  }
};

export const isRegExpLike = (pattern: string) => createRegExpWithRegexLike(pattern) !== null;

const isHttpUrlPatternValid = (pattern: string): boolean => {
  if (!/^https?:\/\/[^\s]+$/i.test(pattern)) return false;
  try {
    const parsed = new URL(pattern.replace(/\*/g, 'x'));
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname.includes('.') ||
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(parsed.hostname)
    );
  } catch {
    return false;
  }
};

const isHostWithPathPatternValid = (pattern: string): boolean => {
  if (pattern.startsWith('/') || /\s/.test(pattern)) return false;
  const slashIndex = pattern.indexOf('/');
  if (slashIndex <= 0) return false;
  return isDomainLike(pattern.slice(0, slashIndex));
};

export const isHostOnlyPattern = (pattern: string): boolean => {
  const normalized = normalizeFilterPattern(pattern);
  return !normalized.startsWith('/') && !normalized.includes('/') && isDomainLike(normalized);
};

export const isFilterPatternValid = (pattern: string): boolean => {
  const normalized = normalizeFilterPattern(pattern);
  if (normalized === '') return false;
  if (normalized.startsWith('/')) return isRegExpLike(normalized);
  return isDomainLike(normalized) || isHttpUrlPatternValid(normalized) || isHostWithPathPatternValid(normalized);
};

const createRegExpWithWildcard = (pattern: string): RegExpMaybe => {
  try {
    return new RegExp(escapeRegex(normalizeFilterPattern(pattern)).replace(/\\\*/g, '.*'));
  } catch {
    return null;
  }
};

export const patternRegExpify = (pattern: string): RegExpMaybe =>
  normalizeFilterPattern(pattern).startsWith('/')
    ? createRegExpWithRegexLike(pattern)
    : createRegExpWithWildcard(pattern);

export const regularOldPattern = (pattern: string) => `/${pattern.replace(/(\W)/g, '\\$1').replace(/\\\*/g, '.*')}/`;

export const patchFilterRulesRegExp = (filter: Pref['filter']): Pref['filter'] => {
  return { ...filter, rules: filter.rules.map(r => ({ ...r, regexp: patternRegExpify(r.pattern) })) };
};

export const createFilterRule = (): PrefFilterRule => ({
  id: getRandomId(),
  pattern: '',
  target: 'disabled',
  regexp: null,
});
