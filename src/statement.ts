import { count, money, moneyWithCents } from "./format";
import { ABOUT, netNewMrrOf } from "./metrics";
import { MovementKind, MrrTotals } from "./models";

/*
 * The rows of the MRR movement statement, which the month page shows for
 * one month and the movement page shows with a column for each month.
 * Nothing here reads a database or the clock.
 */

/** How a row is drawn: the heading of a block, a line of it, the subtotal under its lines, or the total that closes it. */
export type StatementLevel = "heading" | "line" | "subtotal" | "total";

/** One row of the statement before its figures are written. */
export interface StatementLine {
  label: string;

  /** What the row counts, for the row's info button. */
  about: string;
  level: StatementLevel;

  /** The row's number of a month, or null for a heading, which has none. */
  value: ((totals: MrrTotals) => number) | null;

  /** True for an amount of money, false for a count of customers. */
  money: boolean;

  /** True for a row that is taken away: its figure is in parentheses. */
  less: boolean;

  /**
   * The movement the row counts, which the month page filters its table
   * by, or "" for a row that counts no single movement.
   */
  kind: MovementKind | "";

  /** The customers behind an amount of money, or null for a row with no such count. */
  customers: ((totals: MrrTotals) => number) | null;
}

function line(
  label: string,
  about: string,
  value: (totals: MrrTotals) => number,
  fields: Partial<StatementLine> = {},
): StatementLine {
  return { label, about, level: "line", value, money: true, less: false, kind: "", customers: null, ...fields };
}

function heading(label: string, about: string, money: boolean): StatementLine {
  return { label, about, level: "heading", value: null, money, less: false, kind: "", customers: null };
}

/**
 * The rows of the statement, in order: the MRR block, from starting MRR to
 * ending MRR, then the customers block.
 */
export const STATEMENT_LINES: StatementLine[] = [
  heading("MRR", ABOUT.recurringRevenue, true),
  line("Starting MRR", ABOUT.startingMrr, (totals) => totals.startCents, {
    customers: (totals) => totals.startCustomers,
  }),
  line("New", ABOUT.newMrr, (totals) => totals.newCents, {
    kind: "new",
    customers: (totals) => totals.newCustomers,
  }),
  line("Expansion", ABOUT.expansionMrr, (totals) => totals.expansionCents, {
    kind: "expansion",
    customers: (totals) => totals.expandedCustomers,
  }),
  line("Reactivation", ABOUT.reactivationMrr, (totals) => totals.reactivationCents, {
    kind: "reactivation",
    customers: (totals) => totals.reactivatedCustomers,
  }),
  line("Contraction", ABOUT.contractionMrr, (totals) => totals.contractionCents, {
    kind: "contraction",
    less: true,
    customers: (totals) => totals.contractedCustomers,
  }),
  line("Churned", ABOUT.churnedMrr, (totals) => totals.churnedCents, {
    kind: "churned",
    less: true,
    customers: (totals) => totals.churnedCustomers,
  }),
  line("Net new MRR", ABOUT.netNewMrr, netNewMrrOf, { level: "subtotal" }),
  line("Ending MRR", ABOUT.endingMrr, (totals) => totals.endCents, {
    level: "total",
    customers: (totals) => totals.endCustomers,
  }),
  heading("Customers", ABOUT.customers, false),
  line("Starting customers", ABOUT.startingCustomers, (totals) => totals.startCustomers, { money: false }),
  line("New customers", ABOUT.newCustomers, (totals) => totals.newCustomers, { money: false, kind: "new" }),
  line("Reactivated customers", ABOUT.reactivatedCustomers, (totals) => totals.reactivatedCustomers, {
    money: false,
    kind: "reactivation",
  }),
  line("Churned customers", ABOUT.churnedCustomers, (totals) => totals.churnedCustomers, {
    money: false,
    kind: "churned",
    less: true,
  }),
  line("Ending customers", ABOUT.endingCustomers, (totals) => totals.endCustomers, {
    money: false,
    level: "total",
  }),
];

/**
 * True when an amount of the statement of these months is not a whole unit
 * of the currency. The amounts are then all written with cents, so the
 * amounts of a column add up as a person reads them.
 */
export function statementHasCents(months: MrrTotals[]): boolean {
  return months.some((each) => {
    return STATEMENT_LINES.some((row) => row.money && row.value !== null && row.value(each) % 100 !== 0);
  });
}

/**
 * A figure as a statement writes it: what is taken away, and a net amount
 * below zero, in parentheses. Zero is written plain.
 */
export function statementFigure(row: StatementLine, value: number, cents: boolean, currency: string): string {
  const size = Math.abs(value);
  let text = count(size);

  if (row.money) {
    text = cents ? moneyWithCents(size, currency) : money(size, currency);
  }

  return (row.less && value > 0) || value < 0 ? `(${text})` : text;
}

/** A count of customers in words: "1 customer", "12 customers". */
export function customersText(value: number): string {
  return value === 1 ? "1 customer" : `${count(value)} customers`;
}
