CREATE TABLE IF NOT EXISTS delivery_idempotency_keys (
    driver_id INT NOT NULL REFERENCES drivers(driver_id) ON DELETE CASCADE,
    idempotency_key UUID NOT NULL,
    delivery_id INT NOT NULL REFERENCES deliveries(delivery_id) ON DELETE CASCADE,
    action_type VARCHAR(50) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    response_status SMALLINT,
    response_body JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (driver_id, idempotency_key),
    CONSTRAINT delivery_idempotency_response_pair CHECK (
        (response_status IS NULL) = (response_body IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS delivery_idempotency_created_at_idx
    ON delivery_idempotency_keys (created_at);
