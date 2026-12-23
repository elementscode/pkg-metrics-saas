import { MovementKind, PlanHeld, Stat } from "./models";

/* How the templates write money, rates, months and changes. */

const whole = new Map<string, Intl.NumberFormat>();

/** An amount of whole cents in whole units of its currency, such as "$12,400". */
export function money(cents: number | null, currency: string = "USD"): string {
  if (cents === null) {
    return "n/a";
  }

  const code = currency || "USD";
  let formatter = whole.get(code);

  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: code, maximumFractionDigits: 0 });
    whole.set(code, formatter);
  }

  return formatter.format(cents / 100);
}

const counts = new Intl.NumberFormat("en-US");

/** A count such as "1,204". */
export function count(value: number | null): string {
  return value === null ? "n/a" : counts.format(value);
}

/** A fraction as a percentage with one decimal: 0.054 is "5.4%". */
export function percent(rate: number | null): string {
  return rate === null ? "n/a" : `${(rate * 100).toFixed(1)}%`;
}

const MONTH: Intl.DateTimeFormatOptions = { month: "short", year: "2-digit", timeZone: "UTC" };

/** A month such as "2026-12" as "Dec 26". */
export function monthName(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", MONTH);
}

const MONTH_LONG: Intl.DateTimeFormatOptions = { month: "long", year: "numeric", timeZone: "UTC" };

/** A month such as "2026-08" in words: "August 2026". */
export function monthLong(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", MONTH_LONG);
}

const MONTH_DAY: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", timeZone: "UTC" };

/** A day such as "2026-07-31" with no year: "July 31". */
export function monthDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", MONTH_DAY);
}

const cents = new Map<string, Intl.NumberFormat>();

/**
 * An amount of whole cents with its cents written, such as "$12,400.67".
 * The month page uses it when an amount of its equation is not a whole
 * unit, so the amounts a person reads add up as written.
 */
export function moneyWithCents(amount: number, currency: string = "USD"): string {
  const code = currency || "USD";
  let formatter = cents.get(code);

  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: code });
    cents.set(code, formatter);
  }

  return formatter.format(amount / 100);
}

/**
 * What a customer paid for, in words: "Team plan, $99 a month" and
 * "Team plan, $99 a month × 3" for a quantity above one. Several
 * subscriptions are joined with "and". Nothing held is "Not paying".
 */
export function plansHeld(held: PlanHeld[], currency: string = "USD"): string {
  if (held.length === 0) {
    return "Not paying";
  }

  return held
    .map((each) => {
      const amount = each.amountCents % 100 === 0 ? money(each.amountCents, currency) : moneyWithCents(each.amountCents, currency);
      const price = `${amount} a ${each.interval}`;
      const plan = each.productName ? `${each.productName}, ${price}` : price;

      return each.quantity > 1 ? `${plan} \u00d7 ${each.quantity}` : plan;
    })
    .join(" and ");
}

const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeZone: "UTC" };

/** A day such as "2026-12-14" as "Dec 14, 2026", or "" for none. */
export function dayName(day: string | null): string {
  if (!day) {
    return "";
  }

  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", DAY);
}

function signed(text: string, value: number): string {
  return value > 0 ? `+${text}` : text;
}

/**
 * The change of a money or count Stat from the month before, as a
 * percentage of the earlier number: "+4.2% from last month". It is "" when
 * there is no earlier number to compare with.
 */
export function relativeChange(stat: Stat): string {
  if (stat.change === null || !stat.previous) {
    return "";
  }

  const rate = stat.change / stat.previous;

  return `${signed(percent(rate), rate)} from last month`;
}

/** The change of a rate Stat in percentage points: "-0.8 pts from last month". */
export function pointChange(stat: Stat): string {
  if (stat.change === null) {
    return "";
  }

  const points = stat.change * 100;

  return `${signed(points.toFixed(1), points)} pts from last month`;
}

/**
 * Whether a change is good news, bad news or neither, as the tone of a
 * StatCard from @elements/ui. `higherIsBetter` is
 * false for churn and revenue at risk.
 */
export function changeTone(stat: Stat, higherIsBetter: boolean = true): "good" | "bad" | "neutral" {
  if (stat.change === null || stat.change === 0) {
    return "neutral";
  }

  return stat.change > 0 === higherIsBetter ? "good" : "bad";
}

/** The Badge variant a movement is drawn with: what adds is success, what takes away is not. */
export function kindLook(kind: MovementKind): "success" | "warning" | "danger" {
  switch (kind) {
    case "churned":
      return "danger";

    case "contraction":
      return "warning";

    default:
      return "success";
  }
}

/** A movement kind as a word for a table. */
export function kindName(kind: MovementKind): string {
  switch (kind) {
    case "new":
      return "New";

    case "expansion":
      return "Expansion";

    case "contraction":
      return "Contraction";

    case "churned":
      return "Churned";

    default:
      return "Reactivation";
  }
}
