export interface DatedGroup<T> {
  label: string;
  items: T[];
}

const DAY = 86_400_000;

/** Put chats (newest first) under Today, Yesterday, Last 7 days, Last 30 days and Older. */
export function groupByDate<T extends { updated_at: string }>(chats: T[], now = new Date()): DatedGroup<T>[] {
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const labelOf = (iso: string) => {
    // Rounded, because a day with a clock change is 23 or 25 hours long.
    const days = Math.round((startOfDay(now) - startOfDay(new Date(iso))) / DAY);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days <= 7) return 'Last 7 days';
    if (days <= 30) return 'Last 30 days';
    return 'Older';
  };
  const groups: DatedGroup<T>[] = [];
  for (const chat of chats) {
    const label = labelOf(chat.updated_at);
    const group = groups.find((g) => g.label === label);
    if (group) group.items.push(chat);
    else groups.push({ label, items: [chat] });
  }
  return groups;
}
