-- Store stable kebele IDs and active possible-outbreak episodes.
ALTER TABLE outbreak_alerts
    ADD COLUMN IF NOT EXISTS kebele_id VARCHAR(32),
    ADD COLUMN IF NOT EXISTS episode_active BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_outbreak_alerts_kebele_id'
          AND conrelid = 'outbreak_alerts'::regclass
    ) THEN
        ALTER TABLE outbreak_alerts
            ADD CONSTRAINT fk_outbreak_alerts_kebele_id
            FOREIGN KEY (kebele_id)
            REFERENCES geography_kebeles(id)
            ON DELETE RESTRICT;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_outbreak_alerts_kebele_id
    ON outbreak_alerts(kebele_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_outbreak_alert_active_kebele_episode
    ON outbreak_alerts(disease_class, kebele_id)
    WHERE trigger_type = 'kebele_possible'
      AND episode_active IS TRUE
      AND kebele_id IS NOT NULL;
