/**
 * The demo's calendar is pinned to the day its data was taken.
 *
 * Every figure in the app is relative to "today": who is overdue, what this
 * month has collected, how many days of cover are left. With frozen data and a
 * moving clock, every tenant would drift into arrears a few weeks after the
 * snapshot and the demo would look like a failing business. So "today" stays
 * on the snapshot's date; the time of day still runs normally.
 *
 * Call installDemoClock() before anything else reads the date (see entry.js).
 * To move the demo forward, take a new snapshot — see DEMO.md.
 */
export function installDemoClock(asOf) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOf || '');
  if (!match || globalThis.Date.__demoClock) return null;

  const RealDate = globalThis.Date;
  const realMidnight = new RealDate();
  realMidnight.setHours(0, 0, 0, 0);
  const demoMidnight = new RealDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const offset = realMidnight.getTime() - demoMidnight.getTime();
  const now = () => RealDate.now() - offset;

  function DemoDate(...args) {
    if (!new.target) return new RealDate(now()).toString();
    return args.length === 0 ? new RealDate(now()) : new RealDate(...args);
  }
  // Same prototype, so every date is an ordinary Date and `instanceof Date` holds.
  DemoDate.prototype = RealDate.prototype;
  DemoDate.now = now;
  DemoDate.parse = RealDate.parse;
  DemoDate.UTC = RealDate.UTC;
  DemoDate.__demoClock = { asOf, RealDate };

  globalThis.Date = DemoDate;
  return DemoDate.__demoClock;
}
