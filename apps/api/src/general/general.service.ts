import { Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service.js';
import { assertScope, facWhere } from '../auth/scope.js';
import type { AuthUser } from '../auth/auth.types.js';

/**
 * Screens every signed-in person has (Roles, Screens and Access Rights, section 1):
 *   GEN-01 My profile and contacts, GEN-02 Notifications. GEN-03 My approvals lives in ApprovalsService.
 */
@Injectable()
export class GeneralService {
  constructor(private dbs: DbService) {}

  /** GEN-01 for staff and parents (students use /students/:id, which carries every ERP attribute). */
  async profile(user: AuthUser) {
    if (user.kind === 'student') return { kind: 'student', student_id: user.id };
    if (user.kind === 'parent') {
      const contactId = Number(user.id.replace('contact:', ''));
      const [c] = await this.dbs.rows(sql`
        select c.contact_id, c.relation, c.contact_name, c.mobile_no, c.is_verified, c.is_outpass_approver,
               sm.student_id, sm.full_name as student_name, sm.programme, st.facility_id, st.space_id, st.subspace_id, hp.hostel_code
        from hostel.student_contact c join ref.student_master sm on sm.student_id = c.student_id
        left join hostel.fn_student_stay(c.student_id) st on true left join hostel.hostel_profile hp on hp.facility_id = st.facility_id
        where c.contact_id = ${contactId}`);
      if (!c) throw new NotFoundException('Contact not found');
      return { kind: 'parent', ...c };
    }
    const [s] = await this.dbs.rows(sql`
      select sm.staff_id, sm.salutation, sm.full_name, sm.gender, sm.designation, sm.staff_type, sm.dept_code, d.dept_name, sm.campus_code,
             sm.official_email, sm.mobile_no, sm.joining_date, sm.status, sm.blood_group,
             (select jsonb_agg(jsonb_build_object('assignment_id', a.assignment_id, 'hostel_role', a.hostel_role, 'facility_id', a.facility_id, 'hostel_name', f.facility_name,
                      'zone_id', a.zone_id, 'floor_name', z.zone_name, 'space_id', a.space_id, 'shift', a.shift, 'from_date', a.from_date, 'show_on_qr', a.show_on_qr) order by a.from_date desc)
                from hostel.staff_space_assignment a left join infra.facility f on f.facility_id = a.facility_id left join infra.zone z on z.zone_id = a.zone_id
               where a.staff_id = sm.staff_id and a.status = 'Active') as assignments,
             (select jsonb_agg(jsonb_build_object('role_code', ur.role_code, 'name', r.name, 'scope_dept', ur.scope_dept, 'granted_on', ur.granted_on, 'approval_ref', ur.approval_ref))
                from portal.app_user u join portal.user_role ur on ur.user_id = u.user_id join portal.role r on r.role_code = ur.role_code where u.staff_id = sm.staff_id) as roles
      from ref.staff_master sm left join ref.department d on d.dept_code = sm.dept_code
      where sm.staff_id = ${user.id}`);
    if (!s) throw new NotFoundException('Staff record not found in the ERP');
    return { kind: 'staff', ...s, session_role: user.role };
  }

  /** GEN-02: messages addressed to the person (SMS/WhatsApp/e-mail/app, whatever the channel). */
  notifications(user: AuthUser) {
    const where = user.kind === 'student' ? sql`n.student_id = ${user.id}`
      : user.kind === 'parent' ? sql`n.contact_id = ${Number(user.id.replace('contact:', ''))}`
      : sql`n.staff_id = ${user.id}`;
    return this.dbs.rows(sql`
      select n.notification_id::int as notification_id, n.channel, n.template_code, n.subject, n.body, n.related_type, n.related_id,
             n.queued_at, n.sent_at, n.delivery_status
      from shared.notification n where ${where} order by n.queued_at desc limit 200`);
  }

  /** RPT-07 Occupancy, fees and dues. Each opening of a report is logged (rule: reports are read-only, openings logged). */
  async reportOccupancyFeesDues(user: AuthUser) {
    const rows = await this.dbs.rows(sql`select * from hostel.v_rpt_occupancy_fees_dues order by hostel_code`);
    const dues = await this.dbs.rows(sql`
      select d.student_id, sm.full_name, hp.hostel_code, d.fee_head, d.instalment_no, d.amount_due, d.amount_paid, d.due_date, d.status
      from hostel.fee_demand d join ref.student_master sm on sm.student_id = d.student_id
      left join hostel.hostel_registration r on r.student_id = d.student_id and r.status not in ('Cancelled','Vacated')
      left join hostel.hostel_profile hp on hp.facility_id = r.facility_id
      where d.status in ('Overdue','Pending','Part_Paid') order by d.due_date limit 500`);
    await this.dbs.run(user, (tx) => tx.execute(sql`insert into shared.audit_log (kind, outcome, actor, role_code, table_name, row_key, detail)
      values ('report opened', 'allowed', ${user.id}, ${user.role}, 'hostel.v_rpt_occupancy_fees_dues', 'RPT-07', '{}'::jsonb)`)).catch(() => undefined);
    return { hostels: rows, open_demands: dues };
  }

  /**
   * Occupied and vacated card (leaders, Chief Managers, Floor Managers): for each residency in the login's charge, beds,
   * occupied, free, and students who vacated this academic year / in the last 30 days, with the floors of each; and the
   * latest match with the ERP room list (hostel.erp_room_sync, migration 137). A Floor Manager's own floors are marked.
   */
  async occupancyCard(user: AuthUser, facilityId?: string) {
    if (facilityId) assertScope(user, facilityId);
    const where = facWhere('b.facility_id', facilityId ?? null, user);
    const [y] = await this.dbs.rows<{ academic_year: string }>(sql`select academic_year from hostel.academic_year where is_current`);
    const year = y?.academic_year ?? null;
    const floors = await this.dbs.rows<{ facility_id: string; hostel_code: string; hostel_name: string; hostel_gender: string; zone_id: string; floor_name: string; floor_no: number;
      beds: number; occupied: number; held: number; free: number; blocked: number }>(sql`
      select b.facility_id, b.hostel_code, b.hostel_name, b.hostel_gender::text as hostel_gender, b.zone_id, b.floor_name, b.floor_no,
        count(*)::int as beds,
        count(*) filter (where b.hostel_alloc_id is not null)::int as occupied,
        count(*) filter (where b.bed_status = 'Held' and b.hostel_alloc_id is null)::int as held,
        count(*) filter (where b.bed_status = 'Vacant' and b.hostel_alloc_id is null and not coalesce(b.is_blocked, false) and b.room_status::text <> 'Under_Maintenance')::int as free,
        count(*) filter (where b.hostel_alloc_id is null and (coalesce(b.is_blocked, false) or b.room_status::text = 'Under_Maintenance'))::int as blocked
      from hostel.v_bed b where ${where}
      group by 1, 2, 3, 4, 5, 6, 7 order by 2, 7`);
    const vac = await this.dbs.rows<{ zone_id: string; year_n: number; d30: number; d7: number }>(sql`
      select b.zone_id,
        count(*) filter (where a.academic_year = ${year})::int as year_n,
        count(*) filter (where a.vacate_date >= current_date - 30)::int as d30,
        count(*) filter (where a.vacate_date >= current_date - 7)::int as d7
      from hostel.hostel_allocation a join hostel.v_bed b on b.subspace_id = a.subspace_id
      where a.status = 'Vacated' and a.occupant_type = 'Student' and (a.academic_year = ${year} or a.vacate_date >= current_date - 30) and ${where}
      group by 1`);
    const mine = new Set(user.roles.includes('Floor_Warden') ? (await this.dbs.rows<{ zone_id: string }>(sql`
      select zone_id from hostel.staff_space_assignment where staff_id = ${user.id} and status = 'Active' and hostel_role = 'Floor_Warden' and zone_id is not null`)).map((r) => r.zone_id) : []);
    const v = new Map(vac.map((r) => [r.zone_id, r]));
    type Floor = { zone_id: string; floor_name: string; floor_no: number; beds: number; occupied: number; held: number; free: number; blocked: number; vacated_year: number; vacated_30d: number; mine: boolean };
    const halls = new Map<string, { facility_id: string; hostel_code: string; hostel_name: string; hostel_gender: string; beds: number; occupied: number; held: number; free: number; blocked: number;
      vacated_year: number; vacated_30d: number; vacated_7d: number; floors: Floor[] }>();
    for (const f of floors) {
      const h = halls.get(f.facility_id) ?? { facility_id: f.facility_id, hostel_code: f.hostel_code, hostel_name: f.hostel_name, hostel_gender: f.hostel_gender, beds: 0, occupied: 0, held: 0, free: 0, blocked: 0, vacated_year: 0, vacated_30d: 0, vacated_7d: 0, floors: [] };
      const fv = v.get(f.zone_id);
      for (const k of ['beds', 'occupied', 'held', 'free', 'blocked'] as const) h[k] += f[k];
      h.vacated_year += fv?.year_n ?? 0; h.vacated_30d += fv?.d30 ?? 0; h.vacated_7d += fv?.d7 ?? 0;
      h.floors.push({ zone_id: f.zone_id, floor_name: f.floor_name, floor_no: f.floor_no, beds: f.beds, occupied: f.occupied, held: f.held, free: f.free, blocked: f.blocked,
        vacated_year: fv?.year_n ?? 0, vacated_30d: fv?.d30 ?? 0, mine: mine.has(f.zone_id) });
      halls.set(f.facility_id, h);
    }
    const sync = await this.dbs.rows<{ run_at: string; file_name: string; erp_occupied: number; erp_vacated: number; matched: number; moved: number; placed: number; vacated: number; not_done: number }>(sql`
      select run_at, file_name, erp_occupied, erp_vacated, matched, moved, placed, vacated, jsonb_array_length(not_done)::int as not_done
      from hostel.erp_room_sync order by run_at desc limit 1`).catch(() => []);
    return { academic_year: year, residencies: [...halls.values()], erp_sync: sync[0] ?? null };
  }

  /** Students who vacated (newest first), for the card's drill-down: one residency, optionally one floor or the last N days. */
  async vacatedStudents(user: AuthUser, facilityId: string, zoneId?: string, days?: number) {
    assertScope(user, facilityId);
    const [y] = await this.dbs.rows<{ academic_year: string }>(sql`select academic_year from hostel.academic_year where is_current`);
    return this.dbs.rows(sql`
      select a.student_id, sm.full_name, sm.programme, b.room_code, b.bed_code, b.floor_name, a.allocation_date, a.vacate_date, a.remarks
      from hostel.hostel_allocation a join hostel.v_bed b on b.subspace_id = a.subspace_id join ref.student_master sm on sm.student_id = a.student_id
      where a.status = 'Vacated' and a.occupant_type = 'Student' and b.facility_id = ${facilityId}
        ${zoneId ? sql`and b.zone_id = ${zoneId}` : sql``}
        and ${days ? sql`a.vacate_date >= current_date - ${days}::int` : sql`a.academic_year = ${y?.academic_year ?? null}`}
      order by a.vacate_date desc nulls last, a.student_id limit 1000`);
  }

  /**
   * First-year results card (leaders, Chief Managers, Floor Managers): the I-year result of first-year residents
   * (acad.term_result semester 1 labelled "I year …", migration 138), per residency and floor, in the login's charge:
   * students, with backlogs, and the kind of backlog (Detain, Fail, GP/MP), no backlog but CGPA under 7, average CGPA.
   */
  async firstYearCard(user: AuthUser, facilityId?: string) {
    if (facilityId) assertScope(user, facilityId);
    const where = facWhere('b.facility_id', facilityId ?? null, user);
    const rows = await this.dbs.rows<{ facility_id: string; hostel_code: string; hostel_name: string; hostel_gender: string; zone_id: string; floor_name: string; floor_no: number;
      students: number; with_backlogs: number; backlogs: number; detained: number; failed: number; gp_mp: number; low_cgpa: number; no_cgpa: number; cgpa_sum: number; cgpa_n: number; term_label: string | null }>(sql`
      select b.facility_id, b.hostel_code, b.hostel_name, b.hostel_gender::text as hostel_gender, b.zone_id, b.floor_name, b.floor_no,
        count(*)::int as students,
        count(*) filter (where t.backlogs > 0)::int as with_backlogs, coalesce(sum(t.backlogs), 0)::int as backlogs,
        count(*) filter (where t.detained > 0)::int as detained, count(*) filter (where t.failed > 0)::int as failed, count(*) filter (where t.gp_mp > 0)::int as gp_mp,
        count(*) filter (where t.backlogs = 0 and t.cgpa < 7)::int as low_cgpa, count(*) filter (where t.cgpa is null)::int as no_cgpa,
        coalesce(sum(t.cgpa), 0)::float as cgpa_sum, count(t.cgpa)::int as cgpa_n, max(t.term_label) as term_label
      from hostel.v_bed b join acad.term_result t on t.student_id = b.student_id and t.semester_no = 1 and t.term_label like 'I year%'
      where b.occupant_type = 'Student' and ${where}
      group by 1, 2, 3, 4, 5, 6, 7 order by 2, 7`);
    const mine = new Set(user.roles.includes('Floor_Warden') ? (await this.dbs.rows<{ zone_id: string }>(sql`
      select zone_id from hostel.staff_space_assignment where staff_id = ${user.id} and status = 'Active' and hostel_role = 'Floor_Warden' and zone_id is not null`)).map((r) => r.zone_id) : []);
    const keys = ['students', 'with_backlogs', 'backlogs', 'detained', 'failed', 'gp_mp', 'low_cgpa', 'no_cgpa', 'cgpa_sum', 'cgpa_n'] as const;
    type Part = Record<(typeof keys)[number], number>;
    const halls = new Map<string, Part & { facility_id: string; hostel_code: string; hostel_name: string; hostel_gender: string; floors: (Part & { zone_id: string; floor_name: string; floor_no: number; mine: boolean })[] }>();
    for (const r of rows) {
      const h = halls.get(r.facility_id) ?? { facility_id: r.facility_id, hostel_code: r.hostel_code, hostel_name: r.hostel_name, hostel_gender: r.hostel_gender, floors: [],
        ...(Object.fromEntries(keys.map((k) => [k, 0])) as Part) };
      for (const k of keys) h[k] += r[k];
      h.floors.push({ zone_id: r.zone_id, floor_name: r.floor_name, floor_no: r.floor_no, mine: mine.has(r.zone_id), ...(Object.fromEntries(keys.map((k) => [k, r[k]])) as Part) });
      halls.set(r.facility_id, h);
    }
    return { term_label: rows.find((r) => r.term_label)?.term_label ?? null, residencies: [...halls.values()] };
  }

  /** First-year students of one residency (optionally one floor), with backlogs first; `only` narrows to a kind. */
  async firstYearStudents(user: AuthUser, facilityId: string, zoneId?: string, only?: string) {
    assertScope(user, facilityId);
    const f = { backlogs: sql`t.backlogs > 0`, detained: sql`t.detained > 0`, failed: sql`t.failed > 0`, gp_mp: sql`t.gp_mp > 0`, low_cgpa: sql`t.backlogs = 0 and t.cgpa < 7`, all: sql`true` }[only ?? 'backlogs'] ?? sql`t.backlogs > 0`;
    return this.dbs.rows(sql`
      select b.student_id, sm.full_name, sm.programme, b.floor_name, b.room_code, b.bed_code, t.cgpa::float as cgpa, t.backlogs, t.detained, t.failed, t.gp_mp
      from hostel.v_bed b join ref.student_master sm on sm.student_id = b.student_id
      join acad.term_result t on t.student_id = b.student_id and t.semester_no = 1 and t.term_label like 'I year%'
      where b.occupant_type = 'Student' and b.facility_id = ${facilityId} ${zoneId ? sql`and b.zone_id = ${zoneId}` : sql``} and ${f}
      order by t.backlogs desc, t.cgpa nulls first, b.floor_no, b.room_code limit 2000`);
  }
}
