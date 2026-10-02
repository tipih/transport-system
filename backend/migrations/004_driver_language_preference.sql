ALTER TABLE drivers
    ADD COLUMN IF NOT EXISTS language VARCHAR(5) NOT NULL DEFAULT 'da';

ALTER TABLE drivers
    DROP CONSTRAINT IF EXISTS drivers_language_check;

ALTER TABLE drivers
    ADD CONSTRAINT drivers_language_check
    CHECK (language IN ('da', 'sv', 'pl', 'ar'));
