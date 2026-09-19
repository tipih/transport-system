-- 0. Nulstil eksisterende tabeller
DROP TABLE IF EXISTS deliveries CASCADE;
DROP TABLE IF EXISTS routes CASCADE;
DROP TABLE IF EXISTS drivers CASCADE;

-- 1. Opret tabeller
CREATE TABLE drivers (
    driver_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    pin_code VARCHAR(10) NOT NULL
);

CREATE TABLE routes (
    route_id SERIAL PRIMARY KEY,
    driver_id INT REFERENCES drivers(driver_id),
    route_date DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'PLANLAGT'
);

CREATE TABLE deliveries (
    delivery_id SERIAL PRIMARY KEY,
    route_id INT REFERENCES routes(route_id),
    stop_order INT NOT NULL,
    customer_name VARCHAR(100) NOT NULL,
    address VARCHAR(200) NOT NULL,
    packages_count INT NOT NULL,
    volume_m3 NUMERIC(4,2) NOT NULL,
    estimated_arrival TIME NOT NULL,
    status VARCHAR(20) DEFAULT 'VENTER',
    photo_url VARCHAR(255),
    delivered_at TIMESTAMP
);

-- 2. Indsæt 3 Chauffører
INSERT INTO drivers (name, pin_code) VALUES 
('Chauffør 1 - Lars', '1111'),
('Chauffør 2 - Mette', '2222'),
('Chauffør 3 - Thomas', '3333');

-- 3. Generer 30 Ture (10 til hver chauffør)
DO $$
DECLARE
    d_id INT;
    r_idx INT;
    new_route_id INT;
    stop_idx INT;
    pkg_cnt INT;
    vol NUMERIC(4,2);
BEGIN
    FOR d_id IN 1..3 LOOP
        FOR r_idx IN 1..10 LOOP
            INSERT INTO routes (driver_id, route_date, status)
            VALUES (d_id, CURRENT_DATE + (r_idx || ' days')::INTERVAL, 'PLANLAGT')
            RETURNING route_id INTO new_route_id;

            FOR stop_idx IN 1..(3 + (r_idx % 4)) LOOP
                pkg_cnt := (stop_idx * 2) + (r_idx % 3);
                vol := (pkg_cnt * 0.25)::NUMERIC(4,2);

                INSERT INTO deliveries (
                    route_id, 
                    stop_order, 
                    customer_name, 
                    address, 
                    packages_count, 
                    volume_m3, 
                    estimated_arrival
                ) VALUES (
                    new_route_id,
                    stop_idx,
                    'Kunde ' || ((r_idx * 10) + stop_idx),
                    'Industrivej ' || ((r_idx * 5) + stop_idx) || ', 4000 Roskilde',
                    pkg_cnt,
                    vol,
                    (TIME '08:00:00' + (stop_idx || ' hours')::INTERVAL)
                );
            END LOOP;
        END LOOP;
    END LOOP;
END $$;
