CREATE TABLE IF NOT EXISTS drivers (
    driver_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    pin VARCHAR(10) NOT NULL
);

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
    address VARCHAR(255) NOT NULL,
    packages_count INT DEFAULT 1,
    volume_m3 NUMERIC(5,2) DEFAULT 0.5,
    estimated_arrival VARCHAR(10),
    status VARCHAR(50) DEFAULT 'PLANLAGT',
    photo_url TEXT
);

INSERT INTO drivers (driver_id, name, pin) VALUES 
(1, 'Lars Jensen', '1234'),
(2, 'Mette Hansen', '1234'),
(3, 'Anders Nielsen', '1234')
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
                INSERT INTO deliveries (route_id, stop_order, customer_name, address, packages_count, volume_m3, estimated_arrival, status)
                VALUES (
                    r_id, 
                    s, 
                    'Kunde ' || s || ' (Tur ' || r_id || ')', 
                    'Industrivej ' || s || ', Roskilde', 
                    (s % 5) + 1, 
                    0.5 + (s % 3), 
                    lpad((8 + (s / 4))::text, 2, '0') || ':' || lpad(((s % 4) * 15)::text, 2, '0'),
                    'PLANLAGT'
                );
            END LOOP;
        END LOOP;
    END LOOP;
END $$;
