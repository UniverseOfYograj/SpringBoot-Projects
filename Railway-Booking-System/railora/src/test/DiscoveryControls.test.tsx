import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from '@/features/search/components/DatePicker';
import {
  StationCombobox,
  type RouteSuggestion,
} from '@/features/search/components/StationCombobox';
import type { StationOption } from '@/features/search/utils';

const stations: readonly StationOption[] = [
  { code: 'HWH', name: 'Howrah Jn', city: 'Kolkata' },
  { code: 'NDLS', name: 'New Delhi', city: 'Delhi' },
];

const routes: readonly RouteSuggestion[] = [
  { from: 'HWH', to: 'NDLS', label: 'Howrah → New Delhi', kind: 'popular' },
];

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

describe('StationCombobox', () => {
  it('exposes an active suggestion to assistive technology and selects it with the keyboard', async () => {
    const user = userEvent.setup();
    const onSelectRoute = vi.fn();

    render(
      <StationCombobox
        id="origin"
        label="From"
        value=""
        stations={stations}
        routes={routes}
        onChange={vi.fn()}
        onSelectRoute={onSelectRoute}
      />,
    );

    const input = screen.getByRole('combobox', { name: 'From' });
    await user.click(input);
    await user.type(input, 'how');
    await user.keyboard('{ArrowDown}');

    const activeOptionId = input.getAttribute('aria-activedescendant');
    expect(activeOptionId).toBeTruthy();
    expect(document.getElementById(activeOptionId!)).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');
    expect(onSelectRoute).toHaveBeenCalledWith('HWH', 'NDLS');
  });
});

describe('DatePicker', () => {
  it('supports arrow-key date navigation and returns the selected local date', async () => {
    const user = userEvent.setup();
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const onChange = vi.fn();

    render(<DatePicker id="travel-date" value={localDateKey(today)} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Travel date' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose travel date' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    const tomorrowLabel = new Intl.DateTimeFormat('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(tomorrow);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: tomorrowLabel })).not.toBeDisabled();
    });
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: tomorrowLabel })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(localDateKey(tomorrow));
    expect(screen.queryByRole('dialog', { name: 'Choose travel date' })).not.toBeInTheDocument();
  });
});
