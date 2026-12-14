export const statusLabel = s => String(s || 'draft').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());

const FLOW = ['Application', 'FI', 'TVR', 'DO', 'Approved', 'Create Loan', 'EMI Active'];

function flowState(app) {
  const status = String(app.application_status || '').toLowerCase();
  const tvr = String(app.tvr_status || 'pending').toLowerCase();
  const lifecycle = String(app.lifecycle_status || '').toLowerCase();
  if (status === 'rejected') return { current: 'Application', next: 'Rejected', rejected: true };
  if (['draft','submitted','fi_pending'].includes(status)) return { current: 'FI', next: 'FI / Assignment' };
  if (status === 'fi_done' && tvr !== 'verified') return { current: 'TVR', next: 'TVR Verification' };
  if (status === 'fi_done') return { current: 'DO', next: 'DO / Approval' };
  if (['approved','sanctioned'].includes(status) && tvr !== 'verified') return { current: 'TVR', next: 'TVR Verification' };
  if (['approved','sanctioned'].includes(status) && tvr === 'verified' && lifecycle !== 'active') return { current: 'Create Loan', next: 'Create Loan & Start EMI' };
  if (status === 'disbursed' || lifecycle === 'active') return { current: 'EMI Active', next: 'Collection / EMI' };
  return { current: statusLabel(status), next: 'Next step' };
}

export default function Workflow({ app }) {
  const state = flowState(app);
  const currentIndex = state.rejected ? 0 : Math.max(0, FLOW.indexOf(state.current));
  return (
    <div className="wf-stepper">
      <div className="wf-track">
        {FLOW.map((step,i) => {
          const done = !state.rejected && i < currentIndex;
          const current = !state.rejected && step === state.current;
          return <div className="wf-step" key={step}>
            <div title={current ? 'Current step' : done ? 'Completed' : 'Next step'}
              className={'wf-pill' + (state.rejected ? ' rejected' : done ? ' done' : current ? ' current' : '')}>
              {done ? '✓ ' : current ? '● ' : ''}{state.rejected && i===0 ? 'Rejected' : step}
            </div>
            {i < FLOW.length-1 && <div className={'wf-line' + (done ? ' done' : '')} />}
          </div>;
        })}
      </div>
      <div className="wf-meta">
        <strong className={state.rejected ? 'rejected' : ''}>{state.rejected ? 'Rejected' : 'Current: ' + state.current}</strong>
        {!state.rejected && <> · Next: {state.next}</>}
        {app.tvr_status && <> · TVR: <strong>{statusLabel(app.tvr_status)}</strong></>}
      </div>
    </div>
  );
}
