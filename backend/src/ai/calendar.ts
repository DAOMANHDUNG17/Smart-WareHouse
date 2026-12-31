export interface SeasonEvent { name: string; from: string; to: string }
/** Approximate dates: schools set their own exam weeks. [name, from MM-DD, to MM-DD]; `to` before `from` crosses New Year. */
const yearly: [string, string, string][] = [
  ['Mùa thi học kỳ I', '12-15', '01-20'], ['Mùa thi học kỳ II', '04-20', '05-31'],
  ['Mùa thi tốt nghiệp THPT', '06-01', '06-30'], ['Mùa khai giảng', '08-01', '09-15'],
];
/** First day of Tết Nguyên đán. */
const tet = ['2027-02-06', '2028-01-26', '2029-02-13', '2030-02-02'];
const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** Events running now or starting within `ahead` days, soonest first. */
export function upcomingEvents(now: number, ahead = 30): SeasonEvent[] {
  const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10), year = Number(today.slice(0, 4));
  const events = [year - 1, year, year + 1].flatMap(y => yearly.map(([name, from, to]) => ({ name, from: `${y}-${from}`, to: `${to < from ? y + 1 : y}-${to}` })));
  events.push(...tet.map(day => ({ name: 'Tết Nguyên đán', from: shift(day, -21), to: shift(day, 7) })));
  return events.filter(event => event.to >= today && event.from <= shift(today, ahead)).sort((a, b) => a.from.localeCompare(b.from));
}
