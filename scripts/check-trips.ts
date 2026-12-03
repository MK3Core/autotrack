/**
 * Runs trip detection on the sample C4S export and checks the trips it finds.
 * Usage: npx tsx scripts/check-trips.ts
 */
import { readFileSync } from 'node:fs';
import { computeMpgSeries } from '../src/lib/calc';
import { detectTrips } from '../src/lib/trips';
import type { Fillup } from '../src/types';

const csv = readFileSync(new URL('../test-data/autotrack-C4S-2026-10-05.csv', import.meta.url), 'utf8');
const lines = csv.split(/\r?\n/);
const header = lines.findIndex((l) => l.startsWith('Date,Time,Odometer'));
const fillups: Fillup[] = [];
for (const line of lines.slice(header + 1)) {
  if (!/^\d{4}-\d{2}-\d{2},/.test(line)) break;
  const [date, time, odometer, gasType, price, total, gallons, full, missed, station] = line.split(',');
  fillups.push({
    id: `f${fillups.length}`,
    vehicleId: 'c4s',
    date,
    time: time || undefined,
    odometer: Number(odometer),
    gasType,
    pricePerGallon: price ? Number(price) : undefined,
    totalCost: total ? Number(total) : undefined,
    gallons: gallons ? Number(gallons) : undefined,
    fullTank: full === 'Yes',
    missedFillup: missed === 'Yes',
    gasStation: station || undefined,
    createdAt: date,
  });
}

const { trips, usualPace, everydayMpg } = detectTrips(computeMpgSeries(fillups));
console.log(`${fillups.length} fillups, usual pace ${usualPace?.toFixed(1)} mi/day, everyday ${everydayMpg?.toFixed(1)} MPG`);
for (const t of trips) {
  console.log(
    `${t.startDate} -> ${t.endDate}  ${t.stops} stops  ${t.distance} mi  ${t.days.toFixed(1)} d  ` +
      `${t.avgMpg?.toFixed(1) ?? '-'} MPG  $${t.fuelCost.toFixed(2)}  $${t.costPerDistance?.toFixed(3) ?? '-'}/mi`,
  );
}

const expected = [
  ['2024-08-30', '2024-09-02', 1328],
  ['2025-08-30', '2025-09-04', 547],
  ['2026-03-07', '2026-03-09', 619],
  ['2026-05-21', '2026-05-27', 557],
];
const got = trips.map((t) => [t.startDate, t.endDate, t.distance]);
if (JSON.stringify(got) !== JSON.stringify(expected)) {
  console.error('FAIL: expected', expected, 'got', got);
  process.exit(1);
}
console.log('OK');
