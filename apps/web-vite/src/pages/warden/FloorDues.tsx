import { useMemo, useState } from 'react';
import { Button, Card, DataTable, Drawer, EmptyState, FilterChip, Notice, StatCard, StatusChip, formatDate, formatINR } from '@/lib/klh';
import { ScreenHeader, mobile, titleCase, useApi, words } from '@/lib/ui';
import { downloadCsv } from '@/lib/sheet';

type Floor = { zone_id: string; floor_name: string; floor_no: number; facility_id: string; hostel_name: string; hostel_code: string };
type Row = {
  zone_id: string; floor_name: string; hostel_code: string; room_code: string; bed_code: string; student_id: string; full_name: string; programme: string | null;
  mobile: string | null; parent_mobile: string | null; demanded: string; paid: string; balance: string; overdue: string;
  hostel_due: string; electricity_due: string; other_due: string; overdue_demands: number; oldest_overdue: string | null; next_due: string | null;
};
type Demand = { demand_id: number; fee_head: string; instalment_no: number; amount_due: string; amount_paid: string; due_date: string; status: string };
type Receipt = { receipt_id: number; receipt_no: string; fee_head: string; instalment_no: number; amount: string; paid_on: string; payment_mode: string };

const n = (v: string | number | null | undefined) => Number(v ?? 0);
const sum = (rows: Row[], k: keyof Row) => rows.reduce((a, r) => a + n(r[k] as string), 0);

/**
 * REG-15 Floor dues: every student on the floors in the login's charge with what is demanded, paid, still due and
 * overdue. Floor Manager: own floors. Warden / Chief Manager: the floors of their hostels. View only; Hostel Accounts collects.
 */
export default function FloorDues() {
  const q = useApi<{ floors: Floor[]; students: Row[] }>('/floor/dues');
  const [zone, setZone] = useState('all');
  const [show, setShow] = useState<'due' | 'overdue' | 'all'>('due');
  const [sel, setSel] = useState<Row | null>(null);
  const floors = q.data?.floors ?? [];
  const inZone = useMemo(() => (q.data?.students ?? []).filter((r) => zone === 'all' || r.zone_id === zone), [q.data, zone]);
  const rows = inZone.filter((r) => (show === 'all' ? true : show === 'overdue' ? n(r.overdue) > 0 : n(r.balance) > 0));
  const withDue = inZone.filter((r) => n(r.balance) > 0).length;
  const withOverdue = inZone.filter((r) => n(r.overdue) > 0).length;
  const where = floors.length ? `${floors[0].hostel_name}${floors.length === 1 ? ` · ${floors[0].floor_name}` : ` · ${floors.length} floors`}` : '';

  const download = () => downloadCsv(`floor-dues-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Hostel', 'Floor', 'Room', 'Bed', 'Student ID', 'Name', 'Programme', 'Mobile', 'Parent mobile', 'Demanded', 'Paid', 'Balance due', 'Overdue', 'Hostel fee due', 'Electricity due', 'Other due', 'Oldest overdue date', 'Next due date'],
    ...rows.map((r) => [r.hostel_code, r.floor_name, r.room_code, r.bed_code, r.student_id, titleCase(r.full_name), r.programme ?? '', r.mobile ?? '', r.parent_mobile ?? '',
      n(r.demanded), n(r.paid), n(r.balance), n(r.overdue), n(r.hostel_due), n(r.electricity_due), n(r.other_due), r.oldest_overdue ?? '', r.next_due ?? '']),
  ]);

  return (
    <div className="klh-stack" style={{ gap: 24 }}>
      <ScreenHeader code="REG-15" subtitle={where ? `${where}. View only: fees are paid online or at Hostel Accounts.` : 'Fee balance of the students on your floors.'}
        actions={rows.length ? <Button icon="download" onClick={download}>Download</Button> : undefined} />
      {q.data && !floors.length && <Notice tone="warning" title="No floor is assigned to you yet">The Chief Manager maps Floor Managers in the Mapping centre.</Notice>}
      {floors.length > 0 && (
        <>
          <div className="klh-grid-4">
            <StatCard color="indigo" icon="users" label="Students" value={String(inZone.length)} sub={`${withDue} with a balance`} />
            <StatCard color={withOverdue ? 'orange' : 'brand'} icon="alert" label="Overdue" value={formatINR(sum(inZone, 'overdue'))} tone={withOverdue ? 'critical' : 'success'} sub={`${withOverdue} students`} />
            <StatCard color="amber" icon="wallet" label="Balance due" value={formatINR(sum(inZone, 'balance'))} sub={`Hostel ${formatINR(sum(inZone, 'hostel_due'))} · Electricity ${formatINR(sum(inZone, 'electricity_due'))}`} />
            <StatCard color="brand" icon="receipt" label="Paid" value={formatINR(sum(inZone, 'paid'))} sub={`of ${formatINR(sum(inZone, 'demanded'))} demanded`} />
          </div>
          <div className="klh-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {floors.length > 1 && <FilterChip label="All floors" selected={zone === 'all'} onClick={() => setZone('all')} />}
            {floors.length > 1 && floors.map((f) => <FilterChip key={f.zone_id} label={`${f.hostel_code} ${f.floor_name}`} selected={zone === f.zone_id} onClick={() => setZone(f.zone_id)} />)}
            <FilterChip label="With a balance" count={withDue} selected={show === 'due'} onClick={() => setShow('due')} />
            <FilterChip label="Overdue" count={withOverdue} selected={show === 'overdue'} onClick={() => setShow('overdue')} />
            <FilterChip label="Everyone" count={inZone.length} selected={show === 'all'} onClick={() => setShow('all')} />
          </div>
        </>)}
      <Card padding={0}>
        <DataTable caption="Students and their dues" rowKey="student_id" rows={rows} loading={!q.data} searchable onRowClick={(r) => setSel(r as Row)} selectedKey={sel?.student_id}
          empty={<EmptyState icon="receipt" title={show === 'all' ? 'No students on your floors' : 'Nothing outstanding'} />}
          columns={[
            { key: 'room_code', label: 'Room', render: (v: string, r: Row) => <span className="klh-code">{v}-{r.bed_code}</span> },
            { key: 'full_name', label: 'Student', render: (v: string, r: Row) => <span><b>{titleCase(v)}</b><br /><span className="klh-muted">{r.student_id}{r.programme ? ` · ${r.programme}` : ''}</span></span> },
            { key: 'balance', label: 'Balance due', align: 'right', render: (v: string) => <b className="klh-num">{formatINR(v)}</b> },
            { key: 'overdue', label: 'Overdue', align: 'right', render: (v: string, r: Row) => (n(v) > 0 ? <span className="klh-num" style={{ color: 'var(--klh-critical, #C92A2A)' }}>{formatINR(v)}<br /><small className="klh-muted">since {formatDate(r.oldest_overdue!)}</small></span> : <span className="klh-muted">—</span>) },
            { key: 'hostel_due', label: 'Hostel fee', align: 'right', render: (v: string) => <span className="klh-num">{formatINR(v)}</span> },
            { key: 'electricity_due', label: 'Electricity', align: 'right', render: (v: string) => <span className="klh-num">{formatINR(v)}</span> },
            { key: 'paid', label: 'Paid', align: 'right', render: (v: string, r: Row) => <span className="klh-num klh-muted">{formatINR(v)} of {formatINR(r.demanded)}</span> },
          ]} />
      </Card>
      <Drawer open={!!sel} onClose={() => setSel(null)} title={sel ? titleCase(sel.full_name) : ''} subtitle={sel ? `${sel.student_id} · ${sel.hostel_code} ${sel.room_code}-${sel.bed_code}` : undefined}>
        {sel && <StudentDues row={sel} />}
      </Drawer>
    </div>
  );
}

function StudentDues({ row }: { row: Row }) {
  const d = useApi<{ demands: Demand[]; receipts: Receipt[] }>(`/students/${row.student_id}/demands`);
  return (
    <div className="klh-stack" style={{ gap: 20 }}>
      <dl className="klh-dl">
        <dt>Balance due</dt><dd className="klh-num"><b>{formatINR(row.balance)}</b></dd>
        <dt>Overdue</dt><dd className="klh-num">{formatINR(row.overdue)}{row.oldest_overdue ? ` (since ${formatDate(row.oldest_overdue)})` : ''}</dd>
        <dt>Paid</dt><dd className="klh-num">{formatINR(row.paid)} of {formatINR(row.demanded)}</dd>
        {row.mobile && <><dt>Mobile</dt><dd><a href={`tel:${row.mobile}`}>{mobile(row.mobile)}</a></dd></>}
        {row.parent_mobile && <><dt>Parent</dt><dd><a href={`tel:${row.parent_mobile}`}>{mobile(row.parent_mobile)}</a></dd></>}
      </dl>
      <DataTable caption="Fee demands" rowKey="demand_id" rows={d.data?.demands ?? []} loading={!d.data} empty={<EmptyState icon="receipt" title="No fees raised" />}
        columns={[
          { key: 'fee_head', label: 'Fee', render: (v: string, r: Demand) => `${words(v)}${v === 'Hostel' ? `, instalment ${r.instalment_no}` : ''}` },
          { key: 'amount_due', label: 'Due', align: 'right', render: (v: string, r: Demand) => <span className="klh-num">{formatINR(n(v) - n(r.amount_paid))}<br /><small className="klh-muted">of {formatINR(v)}</small></span> },
          { key: 'due_date', label: 'Due date', render: (v: string) => formatDate(v) },
          { key: 'status', label: 'Status', render: (v: string) => <StatusChip status={v} /> },
        ]} />
      <DataTable caption="Receipts" rowKey="receipt_id" rows={d.data?.receipts ?? []} loading={!d.data} empty={<EmptyState icon="receipt" title="No receipts" />}
        columns={[
          { key: 'receipt_no', label: 'Receipt', render: (v: string) => <span className="klh-code">{v}</span> },
          { key: 'amount', label: 'Amount', align: 'right', render: (v: string) => <span className="klh-num">{formatINR(v)}</span> },
          { key: 'paid_on', label: 'Paid on', render: (v: string) => formatDate(v) },
          { key: 'payment_mode', label: 'Mode' },
        ]} />
      <Notice tone="info" title="Collection is by Hostel Accounts">Floor Managers see dues; they cannot collect money or change a fee.</Notice>
    </div>
  );
}
