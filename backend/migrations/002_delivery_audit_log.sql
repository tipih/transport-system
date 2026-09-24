-- Adds an internal audit trail for delivery and media actions.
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