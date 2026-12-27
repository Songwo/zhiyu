import { intlLocale } from "@/lib/i18n";

const months = new Map<string, string[]>();
function monthLabels(locale: string) {
  const cached = months.get(locale);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat(locale, { month: "short" });
  const names = Array.from({ length: 12 }, (_, m) => formatter.format(new Date(2024, m, 1)));
  months.set(locale, names);
  return names;
}

export function DateTile({ date }: { date: string }) {
  const month = Number(date.slice(5, 7));
  return (
    <time className="date-block" aria-label={date} dateTime={date}>
      <span className="date-block-month">
        {monthLabels(intlLocale())[month - 1] ?? date.slice(5, 7)}
      </span>
      <span className="date-block-day">{date.slice(8, 10)}</span>
    </time>
  );
}
