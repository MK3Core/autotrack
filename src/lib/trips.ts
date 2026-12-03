import type { Fillup, FillupWithMpg } from '../types';

/**
 * Road trips, found from the fillups alone.
 *
 * Everyday driving refills on a steady rhythm (say every 11 days and 220 mi).
 * On a road trip the miles pile up many times faster, so fillups bunch up:
 * three or four in a few days. Time between fillups alone can't tell a trip
 * from a track day (four fills in two days, 30 mi apart), so a gap counts
 * as trip driving when both:
 *
 *  - its pace (distance / days) is several times the vehicle's usual pace, and
 *  - it covers a good share of a usual tank, so it was real distance.
 *
 * A trip is a run of such gaps. It starts at the fillup before the first one,
 * which is usually the "top off before leaving" stop, and ends at the last
 * fuel stop on the way (miles driven after that only show up at the next
 * fillup at home, so a trip's distance reads a little short).
 *
 * Trips are always computed, never stored, like service due dates, so
 * editing or deleting a fillup can't leave one stale. A missed fillup doesn't
 * break detection: the days and distance between logged fillups are still
 * true, only the fuel in between is unknown.
 */

/** Times the usual pace a gap must reach to count as trip driving. */
const PACE_MULTIPLE = 4;
/** Share of the usual distance between fillups a trip gap must cover. */
const MIN_DISTANCE_SHARE = 0.5;
/** Fillups in a trip, including the one it starts from. Two is a day trip. */
const MIN_TRIP_FILLUPS = 3;
/** Gaps needed before "usual" means anything. */
const MIN_BASELINE_GAPS = 6;
/** Assumed time of day when a fillup has only a date. */
const DEFAULT_TIME = '12:00';

export interface Trip {
  /** The start fillup's id; stable while that fillup exists. */
  id: string;
  /** Oldest first. The first is where the trip started from. */
  fillups: FillupWithMpg[];
  startDate: string;
  endDate: string;
  /** From the start fillup to the last fuel stop. */
  distance: number;
  days: number;
  /** Calendar days it touched, counting both ends ("a 4-day trip"). */
  calendarDays: number;
  /** Fuel stops after the start. */
  stops: number;
  /** Bought at the stops, i.e. roughly what the trip burned. */
  fuel: number;
  fuelCost: number;
  /** Mean of the trip's clean tanks (not counting the start fillup's tank,
   *  which was everyday driving). */
  avgMpg: number | null;
  costPerDistance: number | null;
}

export interface TripSummary {
  trips: Trip[];
  /** Usual distance per day between fillups, or null with too little history. */
  usualPace: number | null;
  /** Mean clean mpg of tanks outside trips, to compare trip mpg against. */
  everydayMpg: number | null;
}

function timestamp(f: Fillup): number {
  return Date.parse(`${f.date}T${f.time || DEFAULT_TIME}`);
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** `series` is one vehicle's `computeMpgSeries` output (sorted by odometer). */
export function detectTrips(series: FillupWithMpg[]): TripSummary {
  const sorted = [...series].sort((a, b) => a.odometer - b.odometer);
  const gaps = sorted.slice(1).map((f, i) => {
    const prev = sorted[i];
    const distance = f.odometer - prev.odometer;
    const days = (timestamp(f) - timestamp(prev)) / 86_400_000;
    // Two same-day fillups without times are 0 days apart: as fast as it gets.
    return { distance, days, pace: days > 0 ? distance / days : Infinity };
  });

  const everyday = (trips: Trip[]) => {
    const inTrip = new Set(trips.flatMap((t) => t.fillups.slice(1).map((f) => f.id)));
    return mean(sorted.filter((f) => !inTrip.has(f.id) && f.mpg !== null && !f.mpgOutlier).map((f) => f.mpg as number));
  };

  const usable = gaps.filter((g) => Number.isFinite(g.pace) && g.distance > 0);
  if (usable.length < MIN_BASELINE_GAPS) return { trips: [], usualPace: null, everydayMpg: everyday([]) };

  const usualPace = median(usable.map((g) => g.pace));
  const usualDistance = median(usable.map((g) => g.distance));
  const isTripGap = gaps.map((g) => g.pace >= PACE_MULTIPLE * usualPace && g.distance >= MIN_DISTANCE_SHARE * usualDistance);

  const trips: Trip[] = [];
  for (let i = 0; i < gaps.length; i++) {
    if (!isTripGap[i]) continue;
    let j = i;
    while (j + 1 < gaps.length && isTripGap[j + 1]) j++;
    // Gap i runs from fillup i to i+1, so gaps i..j span fillups i..j+1.
    const fillups = sorted.slice(i, j + 2);
    if (fillups.length >= MIN_TRIP_FILLUPS) trips.push(summarize(fillups));
    i = j;
  }

  return { trips, usualPace, everydayMpg: everyday(trips) };
}

function summarize(fillups: FillupWithMpg[]): Trip {
  const start = fillups[0];
  const end = fillups[fillups.length - 1];
  const stops = fillups.slice(1);
  const distance = end.odometer - start.odometer;
  const fuelCost = stops.reduce((sum, f) => sum + (f.totalCost ?? 0), 0);
  const pricedAll = stops.every((f) => typeof f.totalCost === 'number');
  return {
    id: start.id,
    fillups,
    startDate: start.date,
    endDate: end.date,
    distance,
    days: (timestamp(end) - timestamp(start)) / 86_400_000,
    calendarDays: Math.round((Date.parse(end.date) - Date.parse(start.date)) / 86_400_000) + 1,
    stops: stops.length,
    fuel: stops.reduce((sum, f) => sum + (f.gallons ?? 0), 0),
    fuelCost,
    avgMpg: mean(stops.filter((f) => f.mpg !== null && !f.mpgOutlier).map((f) => f.mpg as number)),
    costPerDistance: pricedAll && distance > 0 ? fuelCost / distance : null,
  };
}

/** Where each fillup sits in a trip, for marking it in the Log. */
export interface TripRole {
  trip: Trip;
  role: 'start' | 'stop' | 'end';
}

export function tripRoles(trips: Trip[]): Map<string, TripRole> {
  const roles = new Map<string, TripRole>();
  for (const trip of trips) {
    trip.fillups.forEach((f, i) => {
      roles.set(f.id, { trip, role: i === 0 ? 'start' : i === trip.fillups.length - 1 ? 'end' : 'stop' });
    });
  }
  return roles;
}
