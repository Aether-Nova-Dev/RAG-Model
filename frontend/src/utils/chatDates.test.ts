import { expect, it } from 'vitest';
import { groupByDate } from './chatDates';

const now = new Date(2026, 11, 26, 21, 0);
const at = (day: number, hour: number, month = 11) => ({ updated_at: new Date(2026, month, day, hour).toISOString() });

it('groups chats by day', () => {
  const chats = [at(26, 9), at(26, 0), at(25, 23), at(25, 1), at(24, 12), at(19, 12), at(10, 12), at(1, 12, 8)];
  expect(groupByDate(chats, now).map((g) => [g.label, g.items.length])).toEqual([
    ['Today', 2],
    ['Yesterday', 2],
    ['Last 7 days', 2],
    ['Last 30 days', 1],
    ['Older', 1],
  ]);
});

it('has no groups without chats', () => {
  expect(groupByDate([], now)).toEqual([]);
});
