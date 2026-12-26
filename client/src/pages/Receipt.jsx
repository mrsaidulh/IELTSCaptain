// The receipt of one approved payment. The browser prints it or saves it as a PDF.
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { money, plainDay, useApi } from '../api.js';
import { site } from '../site.js';
import { Loading, Problem } from '../ui.jsx';

export default function Receipt() {
  const { id } = useParams();
  const { data: r, error } = useApi(`/my/receipts/${id}`);
  // The PDF gets its file name from the title
  useEffect(() => { if (r) document.title = `Receipt ${r.number} | ${site.name}`; }, [r]);
  if (error) return <Problem error={error} />;
  if (!r) return <Loading />;
  const rows = [['Student', r.name], ['Mobile number', r.phone], ['Email', r.email], ['Course', r.course], r.batch && ['Batch', `${r.batch}${r.schedule && ` (${r.schedule})`}`],
    ['Paid by', r.method], r.trx && ['Transaction ID', r.trx], ['Payment sent', plainDay(r.sent)], ['Payment approved', plainDay(r.approved)]].filter(Boolean);
  return (
    <div className="wrap receipt-page">
      <div className="actions no-print">
        <button type="button" className="btn red" onClick={() => window.print()}>Print or save as PDF</button>
        <Link to="/dashboard" className="btn line">Back to My Dashboard</Link>
      </div>
      <p className="no-print small-note">To keep it as a file, press the button and choose "Save as PDF" as the printer.</p>
      <article className="receipt">
        <header>
          <img src={site.logo} alt={site.name} width="184" height="62" />
          <div><h1>Payment receipt</h1><p>{r.number}</p></div>
        </header>
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p className="receipt-total"><span>Amount paid</span><b>{money(r.amount)}</b></p>
        {r.refunded > 0 && (
          <>
            <p className="receipt-total"><span>Refunded on {plainDay(r.refundedOn)}</span><b>- {money(r.refunded)}</b></p>
            <p className="receipt-total"><span>Paid after the refund</span><b>{money(r.amount - r.refunded)}</b></p>
          </>
        )}
        <footer>{site.name}, {site.address.join(' ')}<br />{site.phone}, {site.email}<br />This receipt was made by computer and needs no signature.</footer>
      </article>
    </div>
  );
}
