-- 1. Slet eksisterende data i den rigtige rækkefølge (for at respektere foreign keys)
TRUNCATE TABLE deliveries, routes, drivers RESTART IDENTITY CASCADE;

-- 2. Indsæt 3 chauffører med login og PIN-kode
INSERT INTO drivers (name, username, pin_code) VALUES
('Lars Jensen', 'lars', '1111'),
('Mette Frederiksen', 'mette', '2222'),
('Thomas Poulsen', 'thomas', '3333');

-- 3. Opret 30 ture (10 til hver chauffør fordelt over de næste 10 dage)
DO $$
DECLARE
    d_id INT;
    r_id INT;
    day_offset INT;
BEGIN
    -- Loop over alle 3 chauffører
    FOR d_id IN SELECT driver_id FROM drivers LOOP
        -- Opret 10 ture pr. chauffør
        FOR day_offset IN 0..9 LOOP
            INSERT INTO routes (driver_id, route_date, status)
            VALUES (
                d_id, 
                CURRENT_DATE + (day_offset || ' days')::INTERVAL, 
                CASE WHEN day_offset = 0 THEN 'I GANG' ELSE 'PLANLAGT' END
            )
            RETURNING route_id INTO r_id;

            -- Opret 2 leveringsstop pr. tur
            INSERT INTO deliveries (route_id, customer_name, address, packages_count, volume_m3, stop_order, status, estimated_arrival)
            VALUES 
            (
                r_id,
                'Kunde A - ' || r_id,
                'Industrivej ' || (r_id * 3) || ', 4000 Roskilde',
                3,
                0.75,
                1,
                'VENTER',
                (CURRENT_DATE + (day_offset || ' days')::INTERVAL) + TIME '09:00:00'
            ),
            (
                r_id,
                'Kunde B - ' || r_id,
                'Algade ' || (r_id * 2) || ', 4000 Roskilde',
                1,
                0.20,
                2,
                'VENTER',
                (CURRENT_DATE + (day_offset || ' days')::INTERVAL) + TIME '11:30:00'
            );
        END LOOP;
    END LOOP;
END $$;
