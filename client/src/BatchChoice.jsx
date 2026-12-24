import { plainDay } from './api.js';

const seats = (left) => (left === 0 ? 'Full' : `${left} ${left === 1 ? 'seat' : 'seats'} left`);

/** A drop-down of the batches, with the first class and the seats of the chosen one under it.
 *  With one batch there is nothing to choose, so only its details are shown. */
export function BatchChoice({ batches, batch, onPick, one = 'Next batch' }) {
  const shown = batch || batches[0];
  return (
    <div className="batches">
      {batches.length > 1 ? (
        <label className="field"><span>Choose your batch</span>
          <select value={shown.id} onChange={(e) => onPick(Number(e.target.value))}>
            {batches.map((b) => (
              <option key={b.id} value={b.id} disabled={b.seats_left === 0}>
                {b.name}: {b.schedule || plainDay(b.starts_on)}{b.seats_left === 0 ? ' (Full)' : ''}
              </option>
            ))}
          </select>
        </label>
      ) : <p className="batches-title">{one}</p>}
      <div className="batch-card" aria-live="polite">
        <span><b>First class: {plainDay(shown.starts_on)}</b>{shown.schedule && <small>{shown.schedule}</small>}</span>
        {shown.seats_left !== null && <em>{seats(shown.seats_left)}</em>}
      </div>
    </div>
  );
}
