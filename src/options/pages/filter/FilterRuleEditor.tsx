import type { ChangeEventHandler, FC, KeyboardEventHandler } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isFilterPatternValid, normalizeFilterPattern } from '../../../preference/filter-rule';
import type { FilterTarget, PrefFilterRule } from '../../../preference/types/v2';
import { i18n } from '../../../service/i18n/i18n';
import { Button, Select } from '../../components';
import { FilterRuleTargetOptions } from '../../hooks/filter/options';

export const FilterRuleEditor: FC<{
  isActive: boolean;
  value: PrefFilterRule;
  onSubmit: (rule: PrefFilterRule) => void;
  onCancel: () => void;
}> = ({ isActive, value: org, onSubmit: handleSubmit, onCancel: handleCancel }) => {
  const [rule, setRule] = useState({ ...org });
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRule({ ...org });
    setTouched(false);
  }, [org, isActive]);

  useEffect(() => {
    if (isActive) {
      inputRef.current?.focus();
    }
  }, [isActive]);

  const trimmedPattern = normalizeFilterPattern(rule.pattern);
  const isValid = isFilterPatternValid(trimmedPattern);
  const showError = (trimmedPattern !== '' || touched) && !isValid;

  const updatePattern: ChangeEventHandler<HTMLInputElement> = useCallback(e => {
    const pattern = e.currentTarget.value;
    setRule(prev => ({ ...prev, pattern }));
  }, []);

  const updateTarget: ChangeEventHandler<HTMLSelectElement> = useCallback(e => {
    const target = e.currentTarget.value as FilterTarget;
    setRule(prev => ({ ...prev, target }));
  }, []);

  const submit = useCallback(() => {
    setTouched(true);
    if (!isValid) return;
    handleSubmit({ ...rule, pattern: trimmedPattern, regexp: null });
  }, [rule, trimmedPattern, isValid, handleSubmit]);

  const handleKeyDown: KeyboardEventHandler<HTMLInputElement> = useCallback(
    e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    },
    [submit, handleCancel],
  );

  const errorMessage = trimmedPattern.startsWith('/')
    ? i18n.getMessage('MSG_FILTER_REGEX_INVALID')
    : i18n.getMessage('MSG_FILTER_PATTERN_INVALID');

  return (
    <div>
      <div className="columns">
        <div className="column col-8">
          <div className={`form-group ${showError ? 'has-error' : ''}`}>
            <label className="form-label" htmlFor="filter-rule-pattern">
              {i18n.getMessage('MSG_URL_REGEX')}
            </label>
            <input
              id="filter-rule-pattern"
              ref={inputRef}
              type="text"
              className={`form-input ${showError ? 'is-error' : ''}`}
              placeholder="example.com, https://example.com/path, /\.cn\//i"
              value={rule.pattern}
              onChange={updatePattern}
              onBlur={() => {
                setTouched(true);
              }}
              onKeyDown={handleKeyDown}
            />
            <p className="form-input-hint">{showError ? errorMessage : i18n.getMessage('MSG_FILTER_PATTERN_HINT')}</p>
          </div>
        </div>
        <div className="column col-4">
          <Select id="RuleTarget" label={i18n.getMessage('MSG_TARGET')} value={rule.target} onChange={updateTarget}>
            {FilterRuleTargetOptions()}
          </Select>
        </div>
      </div>
      <div className="columns" style={{ justifyContent: 'flex-end', marginTop: '0.5em' }}>
        <div className="column col-auto">
          <Button type="primary" disabled={!isValid} onClick={submit}>
            {i18n.getMessage('MSG_OK')}
          </Button>
        </div>
        <div className="column col-auto">
          <Button onClick={handleCancel}>{i18n.getMessage('MSG_CANCEL')}</Button>
        </div>
      </div>
    </div>
  );
};
