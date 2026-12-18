-- 139: room changes by the Chief Warden only; a weekly repair day per hostel (18 Dec 2026).
-- Room shifting is hidden from Wardens and Floor Wardens: the Floor Warden approval step is switched off, so a request
-- waits for the Chief Warden alone (the step comes back if the rule is set Active again). No room change was ever
-- raised before this, so no open request changes hands.
UPDATE shared.approval_rule SET status = 'Inactive' WHERE request_type = 'Room_Change' AND approver_role = 'Floor_Warden';

CREATE OR REPLACE FUNCTION hostel.fn_room_change_before() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st record; v_type smallint; v_year varchar;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO st FROM hostel.fn_student_stay(NEW.student_id);
    IF st.hostel_alloc_id IS NULL THEN RAISE EXCEPTION 'Student % does not live in a hostel room', NEW.student_id USING ERRCODE = 'check_violation'; END IF;
    SELECT room_type_id INTO v_type FROM hostel.v_bed WHERE subspace_id = st.subspace_id;
    NEW.facility_id := st.facility_id; NEW.from_alloc_id := st.hostel_alloc_id; NEW.from_subspace_id := st.subspace_id; NEW.from_room_type_id := v_type;
    IF NEW.kind = 'Same_Type' THEN NEW.to_room_type_id := coalesce(NEW.to_room_type_id, v_type); END IF;
    -- 139: the Floor Warden step is taken only while its approval rule is active; else the Chief Warden decides alone
    NEW.status := CASE WHEN EXISTS (SELECT 1 FROM shared.approval_rule WHERE request_type = 'Room_Change' AND approver_role = 'Floor_Warden' AND status = 'Active')
                       THEN 'Pending_FW' ELSE 'Pending_CW' END;
    SELECT academic_year INTO v_year FROM hostel.academic_year WHERE is_current;
    IF NOT EXISTS (SELECT 1 FROM hostel.room_type_fee WHERE facility_id = NEW.facility_id AND room_type_id = NEW.to_room_type_id AND academic_year = v_year) THEN
      RAISE EXCEPTION 'This hostel has no fee set for that room type in %', v_year USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM hostel.vacate_request v WHERE v.student_id = NEW.student_id AND v.status::text NOT IN ('Rejected', 'Cancelled', 'Checked_Out')) THEN
      RAISE EXCEPTION 'The student has asked to vacate the hostel: cancel that first' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.to_subspace_id IS NOT NULL THEN PERFORM hostel.fn_room_change_check_bed(NEW); END IF;
    RETURN NEW;
  END IF;
  -- another bed (and with it, perhaps another room type) while the request is open
  IF NEW.to_subspace_id IS DISTINCT FROM OLD.to_subspace_id OR NEW.to_room_type_id IS DISTINCT FROM OLD.to_room_type_id THEN
    IF OLD.status NOT IN ('Pending_FW', 'Pending_CW', 'Approved') THEN RAISE EXCEPTION 'The bed can be changed only before the move' USING ERRCODE = 'check_violation'; END IF;
    NEW.kind := CASE WHEN NEW.to_room_type_id = OLD.from_room_type_id THEN 'Same_Type' ELSE 'Room_Type' END;
    IF OLD.status = 'Approved' THEN
      IF NEW.to_subspace_id IS NULL THEN RAISE EXCEPTION 'An approved request keeps a bed' USING ERRCODE = 'check_violation'; END IF;
      UPDATE infra.subspace SET status = 'Vacant' WHERE subspace_id = OLD.to_subspace_id AND status = 'Held';
    END IF;
    IF NEW.to_subspace_id IS NOT NULL THEN PERFORM hostel.fn_room_change_check_bed(NEW); END IF;
    IF OLD.status = 'Approved' THEN UPDATE infra.subspace SET status = 'Held' WHERE subspace_id = NEW.to_subspace_id AND status = 'Vacant'; END IF;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('Moved', 'Rejected', 'Cancelled') THEN RAISE EXCEPTION 'This request is already %', lower(OLD.status) USING ERRCODE = 'check_violation'; END IF;
    IF NEW.status = 'Cancelled' THEN NEW.cancelled_at := now(); END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION hostel.fn_room_change_step_after() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rc hostel.room_change%ROWTYPE; v_left integer; v_bed text;
BEGIN
  IF NEW.decision NOT IN ('Approved', 'Rejected') THEN RETURN NULL; END IF;
  SELECT * INTO rc FROM hostel.room_change WHERE change_id = NEW.request_id;
  IF NEW.decision = 'Rejected' THEN
    UPDATE hostel.room_change SET status = 'Rejected', updated_by = NEW.acted_by WHERE change_id = rc.change_id;
    INSERT INTO shared.notification (recipient_type, student_id, channel, template_code, subject, body, related_type, related_id)
    VALUES ('Student', rc.student_id, 'In_App', 'ROOM_CHANGE', 'Room change not approved',
            format('Your room change %s was not approved: %s', rc.change_no, NEW.remarks), 'room_change', rc.change_id::text);
    RETURN NULL;
  END IF;
  SELECT count(*) INTO v_left FROM shared.approval_step WHERE request_type = 'Room_Change' AND request_id = rc.change_id AND decision = 'Pending';
  IF v_left > 0 THEN
    UPDATE hostel.room_change SET status = 'Pending_CW', updated_by = NEW.acted_by WHERE change_id = rc.change_id;
  ELSE
    UPDATE hostel.room_change SET status = 'Approved', approved_by = NEW.acted_by, updated_by = NEW.acted_by WHERE change_id = rc.change_id;
    UPDATE infra.subspace SET status = 'Held' WHERE subspace_id = rc.to_subspace_id AND status = 'Vacant';
    SELECT bed_label INTO v_bed FROM hostel.v_bed WHERE subspace_id = rc.to_subspace_id;
    INSERT INTO shared.notification (recipient_type, student_id, channel, template_code, subject, body, related_type, related_id)
    VALUES ('Student', rc.student_id, 'In_App', 'ROOM_CHANGE', 'Room change approved',
            format('Your room change %s is approved: bed %s. The hostel office will move you and settle the fee and electricity on the day.', rc.change_no, v_bed),
            'room_change', rc.change_id::text);
  END IF;
  RETURN NULL;
END $$;

-- Weekly repairs: each hostel has one repair day (1 Monday .. 7 Sunday, Saturday unless the Chief Warden sets another).
-- A Low or Medium ticket is booked for the next repair day; High and Critical are repaired the day they are raised.
ALTER TABLE hostel.hostel_profile ADD COLUMN IF NOT EXISTS repair_day smallint NOT NULL DEFAULT 6 CHECK (repair_day BETWEEN 1 AND 7);
COMMENT ON COLUMN hostel.hostel_profile.repair_day IS 'Weekly repair day, ISO day of week (1 Monday .. 7 Sunday)';
ALTER TABLE infra.maintenance_ticket ADD COLUMN IF NOT EXISTS repair_on date;
COMMENT ON COLUMN infra.maintenance_ticket.repair_on IS 'Day the repair is booked for: the hostel''s next repair day, or the day raised when urgent';

CREATE OR REPLACE FUNCTION infra.fn_next_repair_day(p_facility varchar, p_from timestamptz) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT x.d + ((coalesce((SELECT hp.repair_day FROM hostel.hostel_profile hp WHERE hp.facility_id = p_facility), 6) - extract(isodow FROM x.d)::int + 7) % 7)
    FROM (SELECT (coalesce(p_from, now()) AT TIME ZONE 'Asia/Kolkata')::date AS d) x
$$;

CREATE OR REPLACE FUNCTION infra.fn_ticket_repair_on() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.repair_on IS NULL OR (TG_OP = 'UPDATE' AND NEW.priority IS DISTINCT FROM OLD.priority) THEN
    NEW.repair_on := CASE WHEN NEW.priority::text IN ('High', 'Critical')
                          THEN (coalesce(NEW.raised_date, now()) AT TIME ZONE 'Asia/Kolkata')::date
                          ELSE infra.fn_next_repair_day(NEW.facility_id, greatest(coalesce(NEW.raised_date, now()), now())) END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_ticket_repair_on ON infra.maintenance_ticket;
CREATE TRIGGER trg_ticket_repair_on BEFORE INSERT OR UPDATE OF priority ON infra.maintenance_ticket FOR EACH ROW EXECUTE FUNCTION infra.fn_ticket_repair_on();

-- tickets still open are booked now: urgent ones keep the day they were raised, the rest go to the next repair day
UPDATE infra.maintenance_ticket SET repair_on = CASE WHEN priority::text IN ('High', 'Critical') THEN (raised_date AT TIME ZONE 'Asia/Kolkata')::date
                                                     ELSE infra.fn_next_repair_day(facility_id, now()) END
 WHERE repair_on IS NULL AND status::text NOT IN ('Resolved', 'Closed');
