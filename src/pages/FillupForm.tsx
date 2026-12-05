import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db';
import FormHeader from '../components/FormHeader';
import { useVehicles } from '../lib/VehicleContext';
import { unitsFor } from '../lib/units';
import { computeThirdValue } from '../lib/calc';
import { GAS_TYPE_PRESETS, type Fillup, type FillupCalcField } from '../types';
import './FillupForm.css';

const TRIANGLE_FIELDS: FillupCalcField[] = ['pricePerGallon', 'totalCost', 'gallons'];

function today() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function nowTime() {
  return new Date().toTimeString().slice(0, 5);
}

export default function FillupForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { vehicles, selectedVehicleId } = useVehicles();
  const existing = useLiveQuery(() => (id ? db.fillups.get(id) : undefined), [id]);

  const [vehicleId, setVehicleId] = useState(selectedVehicleId ?? '');
  // Labels follow the vehicle chosen in this form.
  const u = unitsFor(vehicles.find((v) => v.id === vehicleId));
  const [date, setDate] = useState(today());
  const [time, setTime] = useState(nowTime());
  const [odometer, setOdometer] = useState('');
  const [gasType, setGasType] = useState<string>(GAS_TYPE_PRESETS[0]);
  const [customGasType, setCustomGasType] = useState('');
  const [values, setValues] = useState<{ pricePerGallon?: number; totalCost?: number; gallons?: number }>({});
  const [editedOrder, setEditedOrder] = useState<FillupCalcField[]>([]);
  const [fullTank, setFullTank] = useState(true);
  const [missedFillup, setMissedFillup] = useState(false);
  const [gasStation, setGasStation] = useState('');
  const [notes, setNotes] = useState('');
  const [totalCostFocused, setTotalCostFocused] = useState(false);
  const [totalCostDraft, setTotalCostDraft] = useState('');

  const vehicleFillups = useLiveQuery<Fillup[], Fillup[]>(
    () =>
      !existing && vehicleId
        ? db.fillups.where('vehicleId').equals(vehicleId).toArray()
        : Promise.resolve([]),
    [vehicleId, existing],
    [],
  );
  const appliedGasTypeForVehicle = useRef<string | null>(null);

  useEffect(() => {
    if (existing) return;
    if (!vehicleId || appliedGasTypeForVehicle.current === vehicleId) return;
    if (!vehicleFillups.length) return;
    const mostRecent = [...vehicleFillups].sort((a, b) => b.odometer - a.odometer)[0];
    if (GAS_TYPE_PRESETS.includes(mostRecent.gasType as (typeof GAS_TYPE_PRESETS)[number])) {
      setGasType(mostRecent.gasType);
    } else {
      setGasType('Custom');
      setCustomGasType(mostRecent.gasType);
    }
    appliedGasTypeForVehicle.current = vehicleId;
  }, [vehicleId, existing, vehicleFillups]);

  useEffect(() => {
    if (!existing) return;
    setVehicleId(existing.vehicleId);
    setDate(existing.date);
    setTime(existing.time ?? '');
    setOdometer(String(existing.odometer));
    if (GAS_TYPE_PRESETS.includes(existing.gasType as (typeof GAS_TYPE_PRESETS)[number])) {
      setGasType(existing.gasType);
    } else {
      setGasType('Custom');
      setCustomGasType(existing.gasType);
    }
    setValues({
      pricePerGallon: existing.pricePerGallon,
      totalCost: existing.totalCost,
      gallons: existing.gallons,
    });
    setEditedOrder(['pricePerGallon', 'gallons']);
    setFullTank(existing.fullTank);
    setMissedFillup(existing.missedFillup);
    setGasStation(existing.gasStation ?? '');
    setNotes(existing.notes ?? '');
  }, [existing]);

  useEffect(() => {
    if (editedOrder.length < 2) return;
    const target = TRIANGLE_FIELDS.find((f) => !editedOrder.includes(f));
    if (!target) return;
    const source: Record<string, number | undefined> = {};
    for (const f of editedOrder) source[f] = values[f];
    const result = computeThirdValue(source);
    if (result[target] !== undefined && result[target] !== values[target]) {
      setValues((prev) => ({ ...prev, [target]: result[target] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.pricePerGallon, values.totalCost, values.gallons, editedOrder]);

  function handleTriangleChange(field: FillupCalcField, raw: string) {
    const parsed = parseFloat(raw);
    const val = raw === '' || isNaN(parsed) ? undefined : parsed;
    setValues((prev) => ({ ...prev, [field]: val }));
    setEditedOrder((prev) => [...prev.filter((f) => f !== field), field].slice(-2));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!vehicleId) return alert('Select a vehicle first.');
    const odo = parseFloat(odometer);
    if (!isFinite(odo)) return alert('Odometer reading is required.');

    const finalGasType = gasType === 'Custom' ? customGasType.trim() || 'Other' : gasType;

    const fillup: Fillup = {
      id: existing?.id ?? uuidv4(),
      vehicleId,
      date,
      time: time || undefined,
      odometer: odo,
      gasType: finalGasType,
      pricePerGallon: values.pricePerGallon,
      totalCost: values.totalCost,
      gallons: values.gallons,
      fullTank,
      missedFillup,
      gasStation: gasStation.trim() || undefined,
      notes: notes.trim() || undefined,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    await db.fillups.put(fillup);
    navigate('/');
  }

  async function handleDelete() {
    if (!existing) return;
    await db.fillups.delete(existing.id);
    navigate('/');
  }

  // The keyboard's Enter key steps through odometer → total → volume → price
  // instead of submitting the form half-filled; on the last one it just closes
  // the keyboard. Saving is the header button.
  const odometerRef = useRef<HTMLInputElement>(null);
  const totalCostRef = useRef<HTMLInputElement>(null);
  const gallonsRef = useRef<HTMLInputElement>(null);
  const pricePerGallonRef = useRef<HTMLInputElement>(null);
  function enterTo(next: React.RefObject<HTMLInputElement | null> | null) {
    return (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (next) next.current?.focus();
      else e.currentTarget.blur();
    };
  }

  const filledCount = TRIANGLE_FIELDS.filter((f) => values[f] !== undefined).length;

  return (
    <div>
      <FormHeader formId="fillup-form" />
      <h2>{existing ? 'Edit Fillup' : 'Add Fillup'}</h2>
      <form id="fillup-form" className="fillup-form card" onSubmit={handleSubmit}>
        <label>
          Vehicle
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} required>
            <option value="" disabled>
              Select a vehicle…
            </option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>

        <div className="fillup-form__row">
          <label>
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label>
            Time
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>

        <label>
          Odometer ({u.dist})
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            ref={odometerRef}
            enterKeyHint="next"
            onKeyDown={enterTo(totalCostRef)}
            value={odometer}
            onChange={(e) => setOdometer(e.target.value)}
            required
          />
        </label>

        <fieldset className="fillup-form__triangle">
          <legend>Enter any two: the third is calculated{filledCount < 2 ? ' automatically' : ''}</legend>
          <label>
            Total cost ({u.cur})
            <input
              type="text"
              inputMode="decimal"
              ref={totalCostRef}
              enterKeyHint="next"
              onKeyDown={enterTo(gallonsRef)}
              value={
                totalCostFocused
                  ? totalCostDraft
                  : values.totalCost !== undefined
                    ? values.totalCost.toFixed(2)
                    : ''
              }
              onFocus={() => {
                setTotalCostFocused(true);
                setTotalCostDraft(values.totalCost !== undefined ? String(values.totalCost) : '');
              }}
              onChange={(e) => {
                setTotalCostDraft(e.target.value);
                handleTriangleChange('totalCost', e.target.value);
              }}
              onBlur={() => setTotalCostFocused(false)}
            />
          </label>
          <label>
            {u.volTitle}
            <input
              type="number"
              inputMode="decimal"
              step="0.001"
              ref={gallonsRef}
              enterKeyHint="next"
              onKeyDown={enterTo(pricePerGallonRef)}
              value={values.gallons ?? ''}
              onChange={(e) => handleTriangleChange('gallons', e.target.value)}
            />
          </label>
          <label>
            Price / {u.vol} ({u.cur})
            <input
              type="number"
              inputMode="decimal"
              step="0.001"
              ref={pricePerGallonRef}
              enterKeyHint="done"
              onKeyDown={enterTo(null)}
              value={values.pricePerGallon ?? ''}
              onChange={(e) => handleTriangleChange('pricePerGallon', e.target.value)}
            />
          </label>
        </fieldset>

        <div className="fillup-form__toggle-row">
          <button
            type="button"
            className={`fillup-form__toggle ${!fullTank ? 'is-active' : ''}`}
            aria-pressed={!fullTank}
            onClick={() => setFullTank(!fullTank)}
          >
            Partial Fillup
          </button>
          <button
            type="button"
            className={`fillup-form__toggle ${missedFillup ? 'is-active' : ''}`}
            aria-pressed={missedFillup}
            onClick={() => setMissedFillup(!missedFillup)}
          >
            Missed Previous Fillup
          </button>
        </div>

        <label>
          Gas Type
          <select value={gasType} onChange={(e) => setGasType(e.target.value)}>
            {GAS_TYPE_PRESETS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
            <option value="Custom">Custom…</option>
          </select>
        </label>
        {gasType === 'Custom' && (
          <label>
            Custom gas type
            <input value={customGasType} onChange={(e) => setCustomGasType(e.target.value)} />
          </label>
        )}

        <label>
          Gas station
          <input value={gasStation} onChange={(e) => setGasStation(e.target.value)} />
        </label>

        <label>
          Notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </label>

        {existing && (
          <div className="fillup-form__actions">
            <button type="button" className="btn-danger" onClick={handleDelete}>
              Delete
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
