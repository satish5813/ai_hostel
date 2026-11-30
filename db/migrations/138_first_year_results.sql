-- 138: first-year results with the kind of each backlog (30 Nov 2026).
-- The ERP "I Year Hostel students B.Tech" sheet gives, per first-year resident, CGPA and Backlogs, and splits the
-- backlogs into Detain (attendance shortage), Fail and GP/MP; Backlogs = Detain + Fail + GP/MP. The split is kept on
-- the term row so leaders, Chief and Floor Managers and the student see why a backlog is there. The columns are empty
-- for terms loaded without the split.
alter table acad.term_result add column if not exists detained smallint check (detained >= 0);
alter table acad.term_result add column if not exists failed   smallint check (failed >= 0);
alter table acad.term_result add column if not exists gp_mp    smallint check (gp_mp >= 0);
comment on column acad.term_result.detained is 'Courses detained (attendance shortage) in the term, when the ERP sheet gives it';
comment on column acad.term_result.failed   is 'Courses failed in the term, when the ERP sheet gives it';
comment on column acad.term_result.gp_mp    is 'Courses with a GP/MP (grade or mark pending) in the term, when the ERP sheet gives it';
