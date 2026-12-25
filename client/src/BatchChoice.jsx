import { batchLabel, plainDay } from './api.js';

const seats = (left) => (left === 0 ? 'Full' : `${left} ${left === 1 ? 'seat' : 'seats'} left`);

/** A drop-down of the course's batches, with the first class and the seats of the chosen one under it.
 *  Every course uses this, so a new course gets it as soon as it has a batch. */
export function BatchChoice({ batches, batch, onPick }) {
  if (!batches.length) return <p className="batch-card">The next batch dates are not announced yet.</p>;
  const shown = batch || batches[0];
  const byName = [...batches].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })); // R9 before R10
  return (
    <div className="batches">
      <label className="field"><span>Choose your batch</span>
        <select value={shown.id} onChange={(e) => onPick(Number(e.target.value))}>
          {byName.map((b) => (
            <option key={b.id} value={b.id} disabled={b.seats_left === 0}>
              {batchLabel(b)}{b.seats_left === 0 ? ' (Full)' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="batch-card" aria-live="polite">
        <span><b>{batchLabel(shown)}</b><small>First class: {plainDay(shown.starts_on)}</small></span>
        {shown.seats_left !== null && <em>{seats(shown.seats_left)}</em>}
      </div>
    </div>
  );
}
