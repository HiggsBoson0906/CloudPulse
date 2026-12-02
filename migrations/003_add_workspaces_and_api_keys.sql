-- Migration 003: Multi-tenant Workspaces & User-Created Workspace API Keys
-- Enables isolated per-user workspaces (backed by Neon Auth) and custom shareable workspace keys.

CREATE TABLE IF NOT EXISTS workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    owner_user_id VARCHAR(255) UNIQUE,
    is_public_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed the default Public Demo / Legacy Workspace so existing services & global keys remain intact
INSERT INTO workspaces (id, name, slug, owner_user_id, is_public_demo)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'Public Demo Workspace',
    'public-demo',
    NULL,
    true
)
ON CONFLICT (id) DO NOTHING;

-- User-defined API keys / passphrases scoped to a specific workspace
CREATE TABLE IF NOT EXISTS workspace_api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('viewer', 'operator', 'admin')),
    key_hash VARCHAR(255) NOT NULL,
    lookup_digest VARCHAR(64) NOT NULL UNIQUE,
    key_hint VARCHAR(32) NOT NULL,
    created_by_user_id VARCHAR(255),
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_api_keys_workspace
    ON workspace_api_keys(workspace_id, created_at DESC);

-- Scope services to workspaces
ALTER TABLE services
    ADD COLUMN IF NOT EXISTS workspace_id UUID NOT NULL
    DEFAULT '00000000-0000-0000-0000-000000000001'
    REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE services DROP CONSTRAINT IF EXISTS uq_services_name_environment;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_services_workspace_name_environment'
    ) THEN
        ALTER TABLE services
            ADD CONSTRAINT uq_services_workspace_name_environment
            UNIQUE (workspace_id, name, environment);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_services_workspace ON services(workspace_id, created_at DESC);

-- Scope alert rules, alerts, and incidents to workspaces
ALTER TABLE alert_rules
    ADD COLUMN IF NOT EXISTS workspace_id UUID NOT NULL
    DEFAULT '00000000-0000-0000-0000-000000000001'
    REFERENCES workspaces(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_alert_rules_workspace ON alert_rules(workspace_id, is_enabled);

ALTER TABLE alerts
    ADD COLUMN IF NOT EXISTS workspace_id UUID NOT NULL
    DEFAULT '00000000-0000-0000-0000-000000000001'
    REFERENCES workspaces(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_alerts_workspace ON alerts(workspace_id, status, triggered_at DESC);

ALTER TABLE incidents
    ADD COLUMN IF NOT EXISTS workspace_id UUID NOT NULL
    DEFAULT '00000000-0000-0000-0000-000000000001'
    REFERENCES workspaces(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_incidents_workspace ON incidents(workspace_id, status, opened_at DESC);
