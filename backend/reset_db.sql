-- 1. Nulstil eksisterende tabeller
DROP TABLE IF EXISTS deliveries CASCADE;
DROP TABLE IF EXISTS routes CASCADE;
DROP TABLE IF EXISTS drivers CASCADE;

-- 2. Opret Chauffør-tabel
CREATE TABLE drivers (
    driver_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    username VARCHAR(50) UNIQUE NOT NULL,
    pin_code VARCHAR(10) NOT NULL
);

-- 3. Opret Rute-tabel
CREATE TABLE routes (
    route_id SERIAL PRIMARY KEY,
    driver_id INT REFERENCES drivers(driver_id) ON DELETE CASCADE,
    route_date DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'PLANLAGT'
);

-- 4. Opret Leverings-tabel
CREATE TABLE deliveries (
    delivery_id SERIAL PRIMARY KEY,
    route_id INT REFERENCES routes(route_id) ON DELETE CASCADE,
    customer_name VARCHAR(100) NOT NULL,
    address VARCHAR(200) NOT NULL,
    packages_count INT NOT NULL,
    volume_m3 NUMERIC(4,2) NOT NULL,
    stop_order INT NOT NULL,
    estimated_arrival VARCHAR(10) NOT NULL,
    status VARCHAR(20) DEFAULT 'AFVENTER'
);

-- 5. Indsæt testchauffører
INSERT INTO drivers (name, username, pin_code) VALUES
('Lars Jensen', 'lars', '1111'),
('Mette Hansen', 'mette', '2222'),
('Thomas Borg', 'thomas', '3333');

-- 6. Generer 10 ruter pr. chauffør og 30 stop pr. rute
DO $$
DECLARE
    d_id INT;
    day_offset INT;
    curr_route_id INT;
    i INT;
    
    cust_names TEXT[] := ARRAY[
        'Bygma Roskilde', 'Stark Holbæk', 'XL-Byg Kolding', 'Jensens Bageri', 
        'Dansk Supermarked', 'Coop Lager', 'NemLig Depôt', 'Carlsen VVS', 
        'Larsen & Sønner', 'Elektro Service', 'Danish Crown', 'Arla Distribution',
        'AutoPartner', 'Mekaniker Hansen', 'Café Centralen'
    ];
    streets TEXT[] := ARRAY[
        'Industrivej', 'Hovedgaden', 'Møllevej', 'Søndergade', 'Nørregade', 
        'Erhvervsparken', 'Lagervej', 'Havnevej', 'Vestergade', 'Østergade'
    ];
    cities TEXT[] := ARRAY['Roskilde', 'Taastrup', 'Køge', 'Holbæk', 'Ringsted'];
    
    c_name TEXT;
    addr TEXT;
    pkgs INT;
    vol NUMERIC(4,2);
    eta TEXT;
    hour INT;
    minute INT;
    r_stat VARCHAR(20);
    d_stat VARCHAR(20);
BEGIN
    -- Løkke igennem alle 3 chauffører (driver_id 1, 2, 3)
    FOR d_id IN 1..3 LOOP
        -- Opret 10 ruter pr. chauffør (fra i dag og 9 dage frem)
        FOR day_offset IN 0..9 LOOP
            
            -- Dagens rute sættes som 'I GANG', fremtidige ruter som 'PLANLAGT'
            IF day_offset = 0 THEN
                r_stat := 'I GANG';
            ELSE
                r_stat := 'PLANLAGT';
            END IF;

            INSERT INTO routes (driver_id, route_date, status)
            VALUES (d_id, CURRENT_DATE + day_offset, r_stat)
            RETURNING route_id INTO curr_route_id;

            -- Generer 30 stop for denne specifikke rute
            FOR i IN 1..30 LOOP
                c_name := cust_names[1 + floor(random() * array_length(cust_names, 1))::int] || ' #' || i;
                addr := streets[1 + floor(random() * array_length(streets, 1))::int] || ' ' || (floor(random() * 80) + 1)::text || ', ' || cities[1 + floor(random() * array_length(cities, 1))::int];
                
                pkgs := floor(random() * 8) + 1;
                vol := round((pkgs * (0.2 + random() * 0.4))::numeric, 2);
                
                hour := 7 + floor((i * 15) / 60);
                minute := (i * 15) % 60;
                eta := to_char(hour, 'FM00') || ':' || to_char(minute, 'FM00');
                
                IF day_offset = 0 AND i <= 2 THEN
                    d_stat := 'LEVERET';
                ELSE
                    d_stat := 'AFVENTER';
                END IF;

                INSERT INTO deliveries (route_id, customer_name, address, packages_count, volume_m3, stop_order, estimated_arrival, status)
                VALUES (curr_route_id, c_name, addr, pkgs, vol, i, eta, d_stat);
            END LOOP; -- Korrekt afslutning her
            
        END LOOP; -- Korrekt afslutning her
    END LOOP; -- Korrekt afslutning her
END $$;
