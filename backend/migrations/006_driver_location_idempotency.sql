CREATE TABLE IF NOT EXISTS driver_locations (
    location_id BIGSERIAL PRIMARY KEY,
    driver_id INT NOT NULL REFERENCES drivers(driver_id) ON DELETE CASCADE,
    route_id INT REFERENCES routes(route_id) ON DELETE SET NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    accuracy_m DOUBLE PRECISION,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    idempotency_key UUID,
    request_hash CHAR(64),
    CONSTRAINT driver_locations_latitude_range CHECK (latitude BETWEEN -90 AND 90),
    CONSTRAINT driver_locations_longitude_range CHECK (longitude BETWEEN -180 AND 180),
    CONSTRAINT driver_locations_accuracy_nonnegative CHECK (accuracy_m IS NULL OR accuracy_m >= 0)
);

ALTER TABLE driver_locations
    ADD COLUMN IF NOT EXISTS idempotency_key UUID,
    ADD COLUMN IF NOT EXISTS request_hash CHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS driver_locations_driver_idempotency_key_idx
    ON driver_locations (driver_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_driver_locations_driver_time
    ON driver_locations (driver_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_driver_locations_route_time
    ON driver_locations (route_id, recorded_at DESC);
