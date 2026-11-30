-- 137: rooms matched with the university ERP (20 Nov 2026).
-- The ERP "hostel student mapping list" export (one row per student: building, floor, room, Occupied / Vacated) is the
-- record of who lives where. ~/erp-room-sync.sh compares it with the app and, when run with "apply", moves, places and
-- vacates students so both say the same. Each run is kept here; the Occupied and vacated card shows the latest one.
create table if not exists hostel.erp_room_sync (
  sync_id        bigint generated always as identity primary key,
  run_at         timestamptz not null default now(),
  file_name      varchar(200) not null,
  erp_occupied   integer not null,          -- students the ERP shows as Occupied
  erp_vacated    integer not null,          -- students the ERP shows as Vacated
  matched        integer not null,          -- already in the ERP's room in the app
  moved          integer not null default 0,
  placed         integer not null default 0,
  vacated        integer not null default 0,
  not_done       jsonb not null default '[]'::jsonb,   -- [{student_id, reason}] left for the office to look at
  run_by         varchar(40)
);
comment on table hostel.erp_room_sync is 'Each run of the ERP room match (erp-room-sync.sh apply): counts, and students it could not settle.';

-- quick look-ups for the card: vacated stays of the year, by hostel
create index if not exists hostel_allocation_vacated on hostel.hostel_allocation (academic_year, vacate_date) where status = 'Vacated';
