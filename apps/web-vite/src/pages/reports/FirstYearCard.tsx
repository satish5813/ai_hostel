import { Fragment, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, GraduationCap, RefreshCw, TrendingDown, Users, X } from 'lucide-react';
import { useApi, useScrollLock } from '@/lib/ui';
import '@/styles/occupancy-card.css';

/**
 * First-year results card (RPT-09): the I-year result of first-year residents (GET /reports/first-year), for leaders,
 * Chief Managers and Floor Managers, each in the residencies of their login. Per residency and floor: first-years,
 * students with backlogs and why (Detain = attendance shortage, Fail, GP/MP = grade or mark pending), students with no
 * backlog but CGPA under 7, and the average CGPA. Every number opens the list of those students.
 */
type Part = { students: number; with_backlogs: number; backlogs: number; detained: number; failed: number; gp_mp: number; low_cgpa: number; no_cgpa: number; cgpa_sum: number; cgpa_n: number };
type Floor = Part & { zone_id: string; floor_name: string; floor_no: number; mine: boolean };
type Hall = Part & { facility_id: string; hostel_code: string; hostel_name: string; hostel_gender: string; floors: Floor[] };
type Card = { term_label: string | null; residencies: Hall[] };
type Stu = { student_id: string; full_name: string; programme: string | null; floor_name: string; room_code: string; cgpa: number | null; backlogs: number; detained: number | null; failed: number | null; gp_mp: number | null };
type Only = 'backlogs' | 'detained' | 'failed' | 'gp_mp' | 'low_cgpa' | 'all';

const n = (v: number) => v.toLocaleString('en-IN');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const avg = (p: Part) => (p.cgpa_n ? (p.cgpa_sum / p.cgpa_n).toFixed(2) : '—');
const proper = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const sum = (hs: Part[]) => hs.reduce((a, h) => { for (const k of Object.keys(a) as (keyof Part)[]) a[k] += h[k]; return a; },
  { students: 0, with_backlogs: 0, backlogs: 0, detained: 0, failed: 0, gp_mp: 0, low_cgpa: 0, no_cgpa: 0, cgpa_sum: 0, cgpa_n: 0 } as Part);
const ONLY_TITLE: Record<Only, string> = { backlogs: 'With backlogs', detained: 'Detained (attendance shortage)', failed: 'Failed a course', gp_mp: 'GP/MP (grade or mark pending)', low_cgpa: 'No backlog, CGPA under 7', all: 'All first-years' };

export default function FirstYearCard({ facilityId, title = 'First-year results' }: { facilityId?: string; title?: string }) {
  const q = useApi<Card>(`/reports/first-year${facilityId ? `?facility_id=${encodeURIComponent(facilityId)}` : ''}`);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [list, setList] = useState<{ hall: Hall; floor?: Floor; only: Only } | null>(null);
  const hs = q.data?.residencies ?? [];
  const one = hs.length === 1;
  const t = sum(hs);
  const boys = sum(hs.filter((h) => h.hostel_gender === 'Boys')), girls = sum(hs.filter((h) => h.hostel_gender === 'Girls'));

  if (q.error) return <section className="oc"><header className="oc-head"><h2>{title}</h2></header><p className="oc-muted">Could not load the first-year results. Try again later.</p></section>;
  if (q.data && !hs.length) return null;   // no first-year results loaded for this login's residencies
  const cell = (h: Hall, f: Floor | undefined, v: number, only: Only, warn = true) =>
    v ? <button type="button" className={warn ? 'oc-vac' : 'oc-link'} onClick={() => setList({ hall: h, floor: f, only })} aria-label={`${v}: show the students`}>{n(v)}</button> : <span className="oc-zero">0</span>;

  return (
    <section className="oc" aria-label={title}>
      <header className="oc-head">
        <div><h2>{title}</h2><small>{q.data ? `${q.data.term_label ?? 'I year'} · ${one ? hs[0].hostel_name : `${hs.length} residencies`} · first-year residents` : 'Loading…'}</small></div>
        <button type="button" className="oc-icon" onClick={() => q.mutate()} aria-label="Refresh"><RefreshCw size={16} /></button>
      </header>

      <div className="oc-tiles">
        <div className="oc-tile"><span className="oc-ti oc-t-ink"><Users size={17} /></span><span><small>First-years with a result</small><b>{n(t.students)}</b><em>{boys.students && girls.students ? `Boys ${n(boys.students)} · Girls ${n(girls.students)}` : `average CGPA ${avg(t)}`}</em></span></div>
        <div className="oc-tile"><span className="oc-ti oc-t-amber"><AlertTriangle size={17} /></span><span><small>With backlogs</small><b>{n(t.with_backlogs)}</b><em>{pct(t.with_backlogs, t.students)}% · {n(t.backlogs)} backlogs in all</em></span></div>
        <div className="oc-tile oc-tile-why"><span className="oc-ti oc-t-red"><GraduationCap size={17} /></span><span className="oc-why-box"><small>Why they have backlogs (students)</small>
          <span className="oc-why-row" title="Not allowed to write the exam because class attendance was short"><b>{n(t.detained)}</b><em>Detained: attendance short</em></span>
          <span className="oc-why-row" title="Wrote the exam and did not pass"><b>{n(t.failed)}</b><em>Failed a course</em></span>
          <span className="oc-why-row" title="Grade or mark still pending"><b>{n(t.gp_mp)}</b><em>GP/MP: grade or mark pending</em></span></span></div>
        <div className="oc-tile"><span className="oc-ti oc-t-blue"><TrendingDown size={17} /></span><span><small>No backlog, CGPA under 7</small><b>{n(t.low_cgpa)}</b><em>{t.no_cgpa ? `${n(t.no_cgpa)} with no CGPA yet` : 'to watch'}</em></span></div>
      </div>
      {boys.students > 0 && girls.students > 0 && (
        <p className="oc-split">Boys: {n(boys.with_backlogs)} of {n(boys.students)} with backlogs ({pct(boys.with_backlogs, boys.students)}%) · Girls: {n(girls.with_backlogs)} of {n(girls.students)} ({pct(girls.with_backlogs, girls.students)}%)</p>)}

      <div className="oc-scroll">
        <table className="oc-table">
          <thead><tr><th className="oc-l">{one ? 'Floor' : 'Residency'}</th><th>First-years</th><th>With backlogs</th><th>%</th><th>Detained</th><th>Failed</th><th>GP/MP</th><th>No backlog, CGPA &lt; 7</th><th>Avg CGPA</th></tr></thead>
          <tbody>
            {hs.map((h) => {
              const isOpen = one || open[h.facility_id];
              return (
                <Fragment key={h.facility_id}>
                  <tr className="oc-hall">
                    <th className="oc-l">{one ? <span className="oc-name"><b>{h.hostel_name}</b><small>{h.hostel_code} · all floors</small></span> : (
                      <button type="button" className="oc-name oc-toggle" onClick={() => setOpen({ ...open, [h.facility_id]: !open[h.facility_id] })} aria-expanded={!!isOpen}>
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<span><b>{h.hostel_name}</b><small>{h.hostel_code} · {h.hostel_gender}</small></span>
                      </button>)}</th>
                    <td>{cell(h, undefined, h.students, 'all', false)}</td>
                    <td>{cell(h, undefined, h.with_backlogs, 'backlogs')}</td>
                    <td className={pct(h.with_backlogs, h.students) >= 15 ? 'oc-hot' : ''}>{pct(h.with_backlogs, h.students)}%</td>
                    <td>{cell(h, undefined, h.detained, 'detained')}</td><td>{cell(h, undefined, h.failed, 'failed')}</td><td>{cell(h, undefined, h.gp_mp, 'gp_mp')}</td>
                    <td>{cell(h, undefined, h.low_cgpa, 'low_cgpa')}</td><td>{avg(h)}</td>
                  </tr>
                  {isOpen && h.floors.map((f) => (
                    <tr key={f.zone_id} className={`oc-floor${f.mine ? ' oc-mine' : ''}`}>
                      <th className="oc-l"><span className="oc-fname">{f.floor_name}{f.mine && <i>your floor</i>}</span></th>
                      <td>{cell(h, f, f.students, 'all', false)}</td><td>{cell(h, f, f.with_backlogs, 'backlogs')}</td><td>{pct(f.with_backlogs, f.students)}%</td>
                      <td>{cell(h, f, f.detained, 'detained')}</td><td>{cell(h, f, f.failed, 'failed')}</td><td>{cell(h, f, f.gp_mp, 'gp_mp')}</td>
                      <td>{cell(h, f, f.low_cgpa, 'low_cgpa')}</td><td>{avg(f)}</td>
                    </tr>))}
                </Fragment>);
            })}
          </tbody>
        </table>
      </div>
      <footer className="oc-foot">Backlogs = Detained (attendance shortage) + Failed + GP/MP (grade or mark pending), from the ERP first-year result sheet. A student counts once in each column.</footer>
      {list && <StudentList {...list} onClose={() => setList(null)} />}
    </section>
  );
}

function StudentList({ hall, floor, only, onClose }: { hall: Hall; floor?: Floor; only: Only; onClose: () => void }) {
  useScrollLock();
  const qs = new URLSearchParams({ facility_id: hall.facility_id, only, ...(floor ? { zone_id: floor.zone_id } : {}) });
  const q = useApi<Stu[]>(`/reports/first-year/students?${qs}`);
  const rows = q.data ?? [];
  const why = (r: Stu) => [r.detained ? `Detained ${r.detained}` : '', r.failed ? `Failed ${r.failed}` : '', r.gp_mp ? `GP/MP ${r.gp_mp}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="oc-modal" role="dialog" aria-modal="true" aria-label={ONLY_TITLE[only]} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="oc-sheet">
        <header>
          <div><h3>{ONLY_TITLE[only]} · {hall.hostel_name}{floor ? `, ${floor.floor_name}` : ''}</h3><small>First-year residents · {q.data ? `${n(rows.length)} student${rows.length === 1 ? '' : 's'}` : 'Loading…'}</small></div>
          <button type="button" className="oc-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="oc-list">
          {rows.map((r) => (
            <div key={r.student_id} className="oc-row">
              <span className={`oc-av${r.backlogs ? '' : ' oc-av-ok'}`}>{r.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('')}</span>
              <span className="oc-who"><b>{proper(r.full_name)}</b><small>{r.student_id}{r.programme ? ` · ${r.programme}` : ''}</small><small>Room {r.room_code} · {r.floor_name}{why(r) ? ` · ${why(r)}` : ''}</small></span>
              <span className="oc-date"><small>{r.backlogs ? `${r.backlogs} backlog${r.backlogs > 1 ? 's' : ''}` : 'No backlog'}</small><b>CGPA {r.cgpa ?? '—'}</b></span>
            </div>))}
          {q.data && !rows.length && <p className="oc-muted">No student in this list.</p>}
        </div>
      </div>
    </div>
  );
}
