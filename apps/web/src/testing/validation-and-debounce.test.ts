import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebounce } from '../shared/hooks/use-debounce';
import {
  isValidBrazilianDocument,
  normalizeDocument,
} from '../shared/utils/brazilian-document';
import { isValidBrazilianState } from '../shared/utils/brazilian-states';

describe('Brazilian document and state validation', () => {
  it('accepts valid CPF and CNPJ and rejects invalid check digits', () => {
    expect(isValidBrazilianDocument('529.982.247-25')).toBe(true);
    expect(normalizeDocument('529.982.247-25')).toBe('52998224725');
    expect(isValidBrazilianDocument('11.222.333/0001-81')).toBe(true);
    expect(isValidBrazilianDocument('111.111.111-11')).toBe(false);
    expect(isValidBrazilianDocument('52998224720')).toBe(false);
  });

  it('validates all Brazilian UF codes', () => {
    expect(isValidBrazilianState('SP')).toBe(true);
    expect(isValidBrazilianState('rj')).toBe(true);
    expect(isValidBrazilianState('XX')).toBe(false);
  });
});

describe('useDebounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('updates debounced value only after 300ms of inactivity', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 300),
      { initialProps: { value: '' } },
    );

    rerender({ value: 'a' });
    act(() => vi.advanceTimersByTime(150));
    expect(result.current).toBe('');

    rerender({ value: 'abc' });
    act(() => vi.advanceTimersByTime(299));
    expect(result.current).toBe('');

    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe('abc');
  });
});
