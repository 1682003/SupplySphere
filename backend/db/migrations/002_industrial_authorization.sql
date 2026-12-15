CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_slug VARCHAR(80) NOT NULL UNIQUE,
    name VARCHAR(180) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    email VARCHAR(254) NOT NULL,
    password_hash TEXT NOT NULL,
    full_name VARCHAR(180) NOT NULL,
    role VARCHAR(40) NOT NULL CHECK (
        role IN (
            'procurement_officer',
            'supplier',
            'warehouse_operator',
            'production_planner',
            'quality_inspector',
            'finance_officer',
            'tenant_admin'
        )
    ),
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','disabled','locked')),
    failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
    locked_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id,email)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    refresh_token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    replaced_by UUID REFERENCES auth_sessions(id),
    user_agent TEXT,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_tenant_email
    ON users(tenant_id,email);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user
    ON auth_sessions(user_id,created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry
    ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS authorization_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES tenants(id),
    user_id UUID REFERENCES users(id),
    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(100),
    resource_id VARCHAR(120),
    outcome VARCHAR(20) NOT NULL CHECK (outcome IN ('success','denied','failure')),
    request_id VARCHAR(120),
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_audit_tenant_time
    ON authorization_audit(tenant_id,created_at DESC);

CREATE OR REPLACE FUNCTION prevent_auth_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'authorization_audit is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS authorization_audit_no_mutation ON authorization_audit;

CREATE TRIGGER authorization_audit_no_mutation
BEFORE UPDATE OR DELETE ON authorization_audit
FOR EACH ROW EXECUTE FUNCTION prevent_auth_audit_mutation();

CREATE OR REPLACE FUNCTION prevent_auth_session_hash_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.refresh_token_hash <> NEW.refresh_token_hash
       OR OLD.user_id <> NEW.user_id
       OR OLD.tenant_id <> NEW.tenant_id THEN
        RAISE EXCEPTION 'immutable session identity fields';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS auth_session_identity_immutable ON auth_sessions;

CREATE TRIGGER auth_session_identity_immutable
BEFORE UPDATE ON auth_sessions
FOR EACH ROW EXECUTE FUNCTION prevent_auth_session_hash_mutation();

