import { Fragment, useState } from 'react';
import { BedDouble, ChevronDown, ChevronRight, DoorOpen, RefreshCw, UserCheck, Users, X } from 'lucide-react';
import { useApi, useScrollLock } from '@/lib/ui';
import '@/styles/occupancy-card.css';

/**
 * Occupied and vacated card (RPT-08): one card for leaders, Chief Managers and Floor Managers. Each sees the residencies
 * of their login (GET /reports/occupancy-card). Per residency: beds, occupied, free, students who vacated this year and in
 * the last 30 days; the floors open under each residency (a Floor Manager's own floors are marked); a vacated number opens
 * the list of those students. The foot says when the rooms were last matched with the ERP room list.
 */
type Floor = { zone_id: string; floor_name: string; floor_no: number; beds: number; occupied: number; held: number; free: number; blocked: number; vacated_year: number; vacated_30d: number; mine: boolean };
type Hall = { facility_id: string; hostel_code: string; hostel_name: string; hostel_gender: string; beds: number; occupied: number; held: number; free: number; blocked: number;
  vacated_year: number; vacated_30d: number; vacated_7d: number; floors: Floor[] };
type Card = { academic_year: string | null; residencies: Hall[];
  erp_sync: { run_at: string; file_name: string; erp_occupied: number; erp_vacated: number; matched: number; moved: number; placed: number; vacated: number; not_done: number } | null };
type Vac = { student_id: string; full_name: string; programme: string | null; room_code: string; bed_code: string; floor_name: string; allocation_date: string | null; vacate_date: string | null; remarks: string | null };

const n = (v: number) => v.toLocaleString('en-IN');
// 99.7 stays 99.7 (not 100) so a nearly full residency is not shown as full
const pct = (a: number, b: number) => { if (!b) return 0; const p = (a / b) * 100; return p >= 99 && p < 100 ? Math.floor(p * 10) / 10 : Math.round(p); };
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const proper = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function OccupancyCard({ facilityId, title = 'Occupied and vacated' }: { facilityId?: string; title?: string }) {
  const q = useApi<Card>(`/reports/occupancy-card${facilityId ? `?facility_id=${encodeURIComponent(facilityId)}` : ''}`);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [list, setList] = useState<{ hall: Hall; floor?: Floor; days?: number } | null>(null);
  const hs = q.data?.residencies ?? [];
  const one = hs.length === 1;
  const t = hs.reduce((a, h) => ({ beds: a.beds + h.beds, occ: a.occ + h.occupied, free: a.free + h.free, held: a.held + h.held, vy: a.vy + h.vacated_year, v30: a.v30 + h.vacated_30d }),
    { beds: 0, occ: 0, free: 0, held: 0, vy: 0, v30: 0 });
  const s = q.data?.erp_sync;

  if (q.error) return <section className="oc"><header className="oc-head"><h2>{title}</h2></header><p className="oc-muted">Could not load the room figures. Pull to refresh or try again later.</p></section>;
  return (
    <section className="oc" aria-label={title}>
      <header className="oc-head">
        <div><h2>{title}</h2><small>{q.data ? `${one ? hs[0].hostel_name : `${hs.length} residenc${hs.length === 1 ? 'y' : 'ies'}`}${q.data.academic_year ? ` · academic year ${q.data.academic_year}` : ''}` : 'Loading…'}</small></div>
        <button type="button" className="oc-icon" onClick={() => q.mutate()} aria-label="Refresh"><RefreshCw size={16} /></button>
      </header>

      <div className="oc-tiles">
        <div className="oc-tile"><span className="oc-ti oc-t-ink"><BedDouble size={17} /></span><span><small>Beds</small><b>{n(t.beds)}</b><em>{t.held ? `${n(t.held)} on hold for a student` : 'in rooms that can be given'}</em></span></div>
        <div className="oc-tile"><span className="oc-ti oc-t-brand"><UserCheck size={17} /></span><span><small>Occupied</small><b>{n(t.occ)}</b><em>{pct(t.occ, t.beds)}% of beds</em></span></div>
        <div className="oc-tile"><span className="oc-ti oc-t-blue"><Users size={17} /></span><span><small>Free beds</small><b>{n(t.free)}</b><em>ready to give</em></span></div>
        <div className="oc-tile"><span className="oc-ti oc-t-amber"><DoorOpen size={17} /></span><span><small>Vacated this year</small><b>{n(t.vy)}</b><em>{n(t.v30)} in the last 30 days</em></span></div>
      </div>

      <div className="oc-scroll">
        <table className="oc-table">
          <thead><tr><th className="oc-l">{one ? 'Floor' : 'Residency'}</th><th>Beds</th><th>Occupied</th><th className="oc-bar-h">Occupancy</th><th>Free</th><th>Vacated this year</th><th>Last 30 days</th></tr></thead>
          <tbody>
            {hs.map((h) => {
              const isOpen = one || open[h.facility_id];
              const rows = (
                <tr key={h.facility_id} className="oc-hall">
                  <th className="oc-l">{one ? <span className="oc-name"><b>{h.hostel_name}</b><small>{h.hostel_code} · all floors</small></span> : (
                    <button type="button" className="oc-name oc-toggle" onClick={() => setOpen({ ...open, [h.facility_id]: !open[h.facility_id] })} aria-expanded={!!isOpen}>
                      {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<span><b>{h.hostel_name}</b><small>{h.hostel_code} · {h.hostel_gender} · {h.floors.length} floors</small></span>
                    </button>)}</th>
                  <td>{n(h.beds)}</td><td><b>{n(h.occupied)}</b></td>
                  <td className="oc-bar-c"><Bar occ={h.occupied} beds={h.beds} /></td>
                  <td className={h.free ? 'oc-free' : 'oc-zero'}>{n(h.free)}</td>
                  <td><VacBtn v={h.vacated_year} onClick={() => setList({ hall: h })} /></td>
                  <td><VacBtn v={h.vacated_30d} onClick={() => setList({ hall: h, days: 30 })} /></td>
                </tr>);
              return (
                <Fragment key={h.facility_id}>
                  {rows}
                  {isOpen && h.floors.map((f) => (
                    <tr key={f.zone_id} className={`oc-floor${f.mine ? ' oc-mine' : ''}`}>
                      <th className="oc-l"><span className="oc-fname">{f.floor_name}{f.mine && <i>your floor</i>}</span></th>
                      <td>{n(f.beds)}</td><td>{n(f.occupied)}</td>
                      <td className="oc-bar-c"><Bar occ={f.occupied} beds={f.beds} /></td>
                      <td className={f.free ? 'oc-free' : 'oc-zero'}>{n(f.free)}</td>
                      <td><VacBtn v={f.vacated_year} onClick={() => setList({ hall: h, floor: f })} /></td>
                      <td><VacBtn v={f.vacated_30d} onClick={() => setList({ hall: h, floor: f, days: 30 })} /></td>
                    </tr>))}
                </Fragment>);
            })}
            {q.data && !hs.length && <tr><td colSpan={7} className="oc-muted">No residency in your charge yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <footer className="oc-foot">
        {s ? <>Rooms matched with the ERP room list on <b>{when(s.run_at)}</b>: {n(s.matched)} already right, {n(s.moved)} moved, {n(s.placed)} placed, {n(s.vacated)} vacated
          {s.not_done ? <>; <b className="oc-warn">{n(s.not_done)} for the office to check</b></> : null}.</>
          : <>Rooms have not been matched with the ERP room list yet.</>}
      </footer>
      {list && <VacatedList {...list} onClose={() => setList(null)} />}
    </section>
  );
}

function Bar({ occ, beds }: { occ: number; beds: number }) {
  const p = pct(occ, beds);
  return <span className="oc-bar" title={`${p}% occupied`}><span className="oc-track"><i style={{ width: `${Math.min(100, p)}%` }} className={p >= 98 ? 'oc-full' : ''} /></span><small>{p}%</small></span>;
}
function VacBtn({ v, onClick }: { v: number; onClick: () => void }) {
  return v ? <button type="button" className="oc-vac" onClick={onClick} aria-label={`${v} vacated: show the students`}>{n(v)}</button> : <span className="oc-zero">0</span>;
}

function VacatedList({ hall, floor, days, onClose }: { hall: Hall; floor?: Floor; days?: number; onClose: () => void }) {
  useScrollLock();
  const qs = new URLSearchParams({ facility_id: hall.facility_id, ...(floor ? { zone_id: floor.zone_id } : {}), ...(days ? { days: String(days) } : {}) });
  const q = useApi<Vac[]>(`/reports/vacated?${qs}`);
  const rows = q.data ?? [];
  return (
    <div className="oc-modal" role="dialog" aria-modal="true" aria-label="Vacated students" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="oc-sheet">
        <header>
          <div><h3>Vacated · {hall.hostel_name}{floor ? `, ${floor.floor_name}` : ''}</h3><small>{days ? `Last ${days} days` : 'This academic year'} · {q.data ? `${n(rows.length)} student${rows.length === 1 ? '' : 's'}` : 'Loading…'}</small></div>
          <button type="button" className="oc-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="oc-list">
          {rows.map((r) => (
            <div key={`${r.student_id}-${r.vacate_date}`} className="oc-row">
              <span className="oc-av">{r.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('')}</span>
              <span className="oc-who"><b>{proper(r.full_name)}</b><small>{r.student_id}{r.programme ? ` · ${r.programme}` : ''}</small><small>Room {r.room_code} · {r.floor_name}{r.remarks ? ` · ${r.remarks}` : ''}</small></span>
              <span className="oc-date"><small>Vacated</small><b>{day(r.vacate_date)}</b></span>
            </div>))}
          {q.data && !rows.length && <p className="oc-muted">No student vacated in this period.</p>}
        </div>
      </div>
    </div>
  );
}
