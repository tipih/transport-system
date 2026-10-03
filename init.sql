CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS drivers (
    driver_id SERIAL PRIMARY KEY,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    address VARCHAR(255),
    postal_code VARCHAR(10),
    city VARCHAR(100),
    phone VARCHAR(30),
    email VARCHAR(150),
    password_hash VARCHAR(255) NOT NULL,
    language VARCHAR(5) NOT NULL DEFAULT 'da'
        CHECK (language IN ('da', 'sv', 'pl', 'ar')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS drivers_email_idx
    ON drivers (email)
    WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS routes (
    route_id SERIAL PRIMARY KEY,
    driver_id INT REFERENCES drivers(driver_id),
    route_date DATE NOT NULL,
    status VARCHAR(50) DEFAULT 'PLANLAGT'
);

CREATE TABLE IF NOT EXISTS deliveries (
    delivery_id SERIAL PRIMARY KEY,
    route_id INT REFERENCES routes(route_id),
    stop_order INT NOT NULL,
    customer_name VARCHAR(150) NOT NULL,
    customer_phone VARCHAR(30),
    address VARCHAR(255) NOT NULL,
    postal_code VARCHAR(10),
    city VARCHAR(100),
    packages_count INT DEFAULT 1,
    weight_kg NUMERIC(7,2),
    volume_m3 NUMERIC(5,2) DEFAULT 0.5,
    contents TEXT,
    estimated_arrival VARCHAR(10),
    status VARCHAR(50) DEFAULT 'PLANLAGT',
    photo_url TEXT,
    signature_url TEXT
);

CREATE TABLE IF NOT EXISTS driver_locations (
    location_id BIGSERIAL PRIMARY KEY,
    driver_id INT NOT NULL REFERENCES drivers(driver_id) ON DELETE CASCADE,
    route_id INT REFERENCES routes(route_id) ON DELETE SET NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    accuracy_m DOUBLE PRECISION CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    idempotency_key UUID,
    request_hash CHAR(64)
);

CREATE UNIQUE INDEX IF NOT EXISTS driver_locations_driver_idempotency_key_idx
    ON driver_locations (driver_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_driver_locations_driver_time
    ON driver_locations (driver_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_driver_locations_route_time
    ON driver_locations (route_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS driver_locations (
    location_id BIGSERIAL PRIMARY KEY,
    driver_id INT NOT NULL REFERENCES drivers(driver_id) ON DELETE CASCADE,
    route_id INT REFERENCES routes(route_id) ON DELETE SET NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    accuracy_m DOUBLE PRECISION CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    idempotency_key UUID,
    request_hash CHAR(64)
);

CREATE UNIQUE INDEX IF NOT EXISTS driver_locations_driver_idempotency_key_idx
    ON driver_locations (driver_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_driver_locations_driver_time
    ON driver_locations (driver_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_driver_locations_route_time
    ON driver_locations (route_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS delivery_events (
    event_id SERIAL PRIMARY KEY,
    delivery_id INT REFERENCES deliveries(delivery_id) ON DELETE CASCADE,
    event_text TEXT NOT NULL,
    created_by_driver_id INT REFERENCES drivers(driver_id),
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_comments (
    comment_id SERIAL PRIMARY KEY,
    delivery_id INT REFERENCES deliveries(delivery_id) ON DELETE CASCADE,
    comment_text TEXT NOT NULL,
    created_by_driver_id INT REFERENCES drivers(driver_id),
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_packages (
    package_id SERIAL PRIMARY KEY,
    delivery_id INT REFERENCES deliveries(delivery_id) ON DELETE CASCADE,
    package_no INT NOT NULL,
    barcode VARCHAR(100) UNIQUE NOT NULL,
    status VARCHAR(50) DEFAULT 'VENTER',
    scanned_at TIMESTAMP,
    manually_checked_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW(),
    UNIQUE (delivery_id, package_no)
);

CREATE TABLE IF NOT EXISTS delivery_tracking_tokens (
    tracking_id SERIAL PRIMARY KEY,
    delivery_id INT UNIQUE NOT NULL REFERENCES deliveries(delivery_id) ON DELETE CASCADE,
    token_hash CHAR(64) UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS delivery_tracking_tokens_hash_idx
    ON delivery_tracking_tokens (token_hash);

CREATE TABLE IF NOT EXISTS delivery_audit_log (
    audit_id BIGSERIAL PRIMARY KEY,
    delivery_id INT REFERENCES deliveries(delivery_id) ON DELETE SET NULL,
    driver_id INT REFERENCES drivers(driver_id) ON DELETE SET NULL,
    action VARCHAR(80) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS delivery_audit_log_delivery_idx
    ON delivery_audit_log (delivery_id, created_at DESC);

INSERT INTO drivers (driver_id, first_name, last_name, address, postal_code, city, phone, email, password_hash) VALUES
(1, 'Lars', 'Jensen', 'Industrivej 1', '4000', 'Roskilde', '+45 20 11 22 01', 'lars.jensen@example.com', crypt('1234', gen_salt('bf'))),
(2, 'Mette', 'Hansen', 'Industrivej 2', '4000', 'Roskilde', '+45 20 11 22 02', 'mette.hansen@example.com', crypt('2345', gen_salt('bf'))),
(3, 'Anders', 'Nielsen', 'Industrivej 3', '4000', 'Roskilde', '+45 20 11 22 03', 'anders.nielsen@example.com', crypt('3456', gen_salt('bf')))
ON CONFLICT (driver_id) DO NOTHING;

-- Opret 10 ture pr. chauffør, alle sat til CURRENT_DATE med 30 stop hver
DO $$
DECLARE
    d_id INT;
    t INT;
    r_id INT;
    s INT;
    stat TEXT;
BEGIN
    FOR d_id IN 1..3 LOOP
        FOR t IN 1..10 LOOP
            -- Beregn et unikt route_id (1-10 for Lars, 11-20 for Mette, 21-30 for Anders)
            r_id := ((d_id - 1) * 10) + t;
            
            IF t = 1 THEN
                stat := 'I GANG';
            ELSE
                stat := 'PLANLAGT';
            END IF;

            INSERT INTO routes (route_id, driver_id, route_date, status) 
            VALUES (r_id, d_id, CURRENT_DATE, stat)
            ON CONFLICT (route_id) DO NOTHING;

            -- Opret 30 stop pr. tur
            FOR s IN 1..30 LOOP
                INSERT INTO deliveries (route_id, stop_order, customer_name, customer_phone, address, postal_code, city, packages_count, weight_kg, volume_m3, contents, estimated_arrival, status)
                VALUES (
                    r_id, 
                    s, 
                    (ARRAY[
                        'Maja Nielsen',
                        'Jonas Kristensen',
                        'Sofie Larsen',
                        'Emil Rasmussen',
                        'Clara Madsen',
                        'Oliver Pedersen',
                        'Alma Sørensen',
                        'William Thomsen',
                        'Freja Andersen',
                        'Noah Poulsen'
                    ])[((s - 1) % 10) + 1] || ' (Tur ' || r_id || ')',
                    (ARRAY[
                        '+45 20 12 34 01',
                        '+45 20 12 34 02',
                        '+45 20 12 34 03',
                        '+45 20 12 34 04',
                        '+45 20 12 34 05',
                        '+45 20 12 34 06',
                        '+45 20 12 34 07',
                        '+45 20 12 34 08',
                        '+45 20 12 34 09',
                        '+45 20 12 34 10'
                    ])[((s - 1) % 10) + 1],
                    'Industrivej ' || s || ', Roskilde', 
                    '4000',
                    'Roskilde',
                    (s % 5) + 1, 
                    ((s % 5) + 1) * 8.39,
                    0.5 + (s % 3), 
                    'Blandet gods',
                    lpad((8 + (s / 4))::text, 2, '0') || ':' || lpad(((s % 4) * 15)::text, 2, '0'),
                    'PLANLAGT'
                );
            END LOOP;
        END LOOP;
    END LOOP;
END $$;

INSERT INTO delivery_packages (
    delivery_id,
    package_no,
    barcode
)
SELECT
    d.delivery_id,
    package_no,
    'PKG-' || d.delivery_id || '-' || lpad(package_no::text, 2, '0')
FROM deliveries d
CROSS JOIN LATERAL generate_series(1, d.packages_count) AS package_no
ON CONFLICT (barcode) DO NOTHING;
