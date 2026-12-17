// The Oggi greeting follows the site's clock: "Buongiorno" from 5:00,
// "Buon pomeriggio" from 13:00, "Buonasera" from 18:00, and a plain "Ciao"
// in the small hours (04:44 said "Buonasera").

export type GreetingKey = "today.morning" | "today.afternoon" | "today.evening" | "today.night";

export function greetingKey(hour: number): GreetingKey {
  if (hour >= 5 && hour < 13) return "today.morning";
  if (hour >= 13 && hour < 18) return "today.afternoon";
  if (hour >= 18 && hour < 24) return "today.evening";
  return "today.night";
}

export function siteHour(now: Date, timeZone: string): number {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(now));
  return hour === 24 ? 0 : hour;
}
