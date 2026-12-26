-- TOKENQ demo schema for Neon/Postgres. Safe to run more than once.
CREATE TABLE IF NOT EXISTS queue_days (
  clinic_id text NOT NULL,
  queue_date date NOT NULL,
  current_token integer NOT NULL DEFAULT 0 CHECK (current_token >= 0),
  next_token integer NOT NULL DEFAULT 1 CHECK (next_token > 0),
  queue_status text NOT NULL DEFAULT 'OPEN' CHECK (queue_status IN ('OPEN','PAUSED','CLOSED')),
  average_minutes integer NOT NULL DEFAULT 5 CHECK (average_minutes BETWEEN 1 AND 60),
  completed_before integer NOT NULL DEFAULT 0 CHECK (completed_before >= 0),
  PRIMARY KEY (clinic_id, queue_date)
);

CREATE TABLE IF NOT EXISTS queue_patients (
  clinic_id text NOT NULL,
  queue_date date NOT NULL,
  token integer NOT NULL CHECK (token > 0),
  patient_name text NOT NULL CHECK (length(patient_name) BETWEEN 1 AND 60),
  phone text NOT NULL CHECK (length(phone) BETWEEN 1 AND 18),
  reason_for_visit text CHECK (reason_for_visit IS NULL OR length(reason_for_visit) <= 90),
  booked_time text NOT NULL,
  patient_type text NOT NULL CHECK (patient_type IN ('Online','Walk-in')),
  status text NOT NULL CHECK (status IN ('Waiting','Called','Serving','Completed','Skipped','Cancelled')),
  patient_key_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, queue_date, token),
  FOREIGN KEY (clinic_id, queue_date) REFERENCES queue_days (clinic_id, queue_date) ON DELETE CASCADE
);

ALTER TABLE queue_patients ADD COLUMN IF NOT EXISTS reason_for_visit text;

CREATE INDEX IF NOT EXISTS queue_patients_active_order_idx
  ON queue_patients (clinic_id, queue_date, status, token);
CREATE INDEX IF NOT EXISTS queue_patients_patient_key_idx
  ON queue_patients (clinic_id, queue_date, patient_key_hash)
  WHERE patient_key_hash IS NOT NULL;

-- Row lock makes NEXT PATIENT atomic when two staff screens click at once.
CREATE OR REPLACE FUNCTION tokenq_advance(p_clinic text, p_day date)
RETURNS TABLE (current_token integer, current_name text, waiting_count integer)
LANGUAGE plpgsql AS $$
DECLARE
  v_token integer;
  v_name text;
BEGIN
  PERFORM 1 FROM queue_days WHERE clinic_id = p_clinic AND queue_date = p_day FOR UPDATE;
  UPDATE queue_patients SET status = 'Completed'
    WHERE clinic_id = p_clinic AND queue_date = p_day AND status = 'Serving';
  SELECT p.token, p.patient_name INTO v_token, v_name
    FROM queue_patients p
    WHERE p.clinic_id = p_clinic AND p.queue_date = p_day AND p.status IN ('Waiting','Called')
    ORDER BY p.token LIMIT 1;
  IF v_token IS NULL THEN
    UPDATE queue_days SET current_token = 0 WHERE clinic_id = p_clinic AND queue_date = p_day;
    RETURN QUERY SELECT 0, 'No patient waiting'::text,
      (SELECT count(*)::integer FROM queue_patients WHERE clinic_id=p_clinic AND queue_date=p_day AND status IN ('Waiting','Called'));
    RETURN;
  END IF;
  UPDATE queue_patients SET status = 'Serving'
    WHERE clinic_id = p_clinic AND queue_date = p_day AND token = v_token;
  UPDATE queue_days SET current_token = v_token WHERE clinic_id = p_clinic AND queue_date = p_day;
  RETURN QUERY SELECT v_token, v_name,
    (SELECT count(*)::integer FROM queue_patients WHERE clinic_id=p_clinic AND queue_date=p_day AND status IN ('Waiting','Called'));
END;
$$;

-- Seed and reset run under the same row lock used by token allocation. The
-- first daily request can't race a patient booking and then erase that token.
CREATE OR REPLACE FUNCTION tokenq_reset_demo(p_clinic text, p_day date, p_demo_hash text, p_force boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM queue_days WHERE clinic_id = p_clinic AND queue_date = p_day FOR UPDATE;
  IF NOT p_force AND EXISTS (
    SELECT 1 FROM queue_patients WHERE clinic_id = p_clinic AND queue_date = p_day
  ) THEN
    RETURN;
  END IF;
  DELETE FROM queue_patients WHERE clinic_id = p_clinic AND queue_date = p_day;
  UPDATE queue_days SET current_token = 18, next_token = 24, queue_status = 'OPEN', average_minutes = 5, completed_before = 18
    WHERE clinic_id = p_clinic AND queue_date = p_day;
  INSERT INTO queue_patients (clinic_id, queue_date, token, patient_name, phone, reason_for_visit, booked_time, patient_type, status, patient_key_hash)
    VALUES
    (p_clinic, p_day, 18, 'Ravi Kumar', '98xxxxxx', NULL, '09:58', 'Online', 'Serving', NULL),
    (p_clinic, p_day, 19, 'Priya', '97xxxxxx', NULL, '10:05', 'Online', 'Waiting', NULL),
    (p_clinic, p_day, 20, 'Mohammed', '96xxxxxx', NULL, '10:08', 'Walk-in', 'Waiting', NULL),
    (p_clinic, p_day, 21, 'Lakshmi', '95xxxxxx', NULL, '10:12', 'Online', 'Waiting', NULL),
    (p_clinic, p_day, 22, 'Arun', '94xxxxxx', NULL, '10:16', 'Online', 'Waiting', NULL),
    (p_clinic, p_day, 23, 'Demo Patient', '—', NULL, '10:20', 'Online', 'Waiting', p_demo_hash);
END;
$$;
