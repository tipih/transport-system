-- Extends drivers with personal profile fields and a hashed credential,
-- replacing the plaintext pin column and env-based driver accounts.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE drivers
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS address VARCHAR(255),
    ADD COLUMN IF NOT EXISTS postal_code VARCHAR(10),
    ADD COLUMN IF NOT EXISTS city VARCHAR(100),
    ADD COLUMN IF NOT EXISTS phone VARCHAR(30),
    ADD COLUMN IF NOT EXISTS email VARCHAR(150),
    ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255),
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Backfill first/last name from the old single "name" column when present.
UPDATE drivers
SET first_name = COALESCE(first_name, split_part(name, ' ', 1)),
    last_name = COALESCE(last_name, NULLIF(substring(name FROM position(' ' IN name) + 1), ''))
WHERE name IS NOT NULL AND (first_name IS NULL OR last_name IS NULL);

-- Backfill password_hash from the old plaintext pin column when present.
UPDATE drivers
SET password_hash = crypt(pin, gen_salt('bf'))
WHERE pin IS NOT NULL AND password_hash IS NULL;

ALTER TABLE drivers
    ALTER COLUMN first_name SET NOT NULL,
    ALTER COLUMN last_name SET NOT NULL,
    ALTER COLUMN password_hash SET NOT NULL;

ALTER TABLE drivers
    DROP COLUMN IF EXISTS name,
    DROP COLUMN IF EXISTS pin;

CREATE UNIQUE INDEX IF NOT EXISTS drivers_email_idx
    ON drivers (email)
    WHERE email IS NOT NULL;
