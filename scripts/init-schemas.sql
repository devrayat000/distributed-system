-- =============================================================================
--  B2B Lead-to-Cash ERP & CRM  --  PostgreSQL bootstrap
-- =============================================================================
--  Runs once, on first boot of an empty postgres data volume, via
--  /docker-entrypoint-initdb.d.  Implements PROJECT_SPEC.md section 4:
--
--    4.1  Single instance, one isolated schema per service domain.
--    4.2  Schema-level role isolation -- each service logs in as its own role
--         and is granted nothing on any other service's schema, so a
--         cross-schema join is not merely discouraged, it is impossible.
--    4.3  Tenant row-level isolation is enforced in each service's DDL:
--         every business table carries organization_id VARCHAR(255) NOT NULL
--         plus an index on it.
--
--  Passwords here are local-development only.  See .env.example.
-- =============================================================================

\set ON_ERROR_STOP on

-- -----------------------------------------------------------------------------
-- Extensions
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- fuzzy search on names/codes
CREATE EXTENSION IF NOT EXISTS btree_gin;    -- composite (org_id, text) indexes

-- -----------------------------------------------------------------------------
-- Domain schemas
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS auth_domain;
CREATE SCHEMA IF NOT EXISTS crm_domain;
CREATE SCHEMA IF NOT EXISTS inventory_domain;
CREATE SCHEMA IF NOT EXISTS finance_domain;
CREATE SCHEMA IF NOT EXISTS document_domain;
CREATE SCHEMA IF NOT EXISTS jobs_domain;

-- -----------------------------------------------------------------------------
-- Service roles
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    svc  TEXT;
    pw   TEXT;
    svcs TEXT[] := ARRAY[
        'auth', 'crm', 'inventory', 'finance', 'document', 'jobs'
    ];
BEGIN
    FOREACH svc IN ARRAY svcs LOOP
        pw := svc || '_dev_password';

        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = svc || '_service') THEN
            EXECUTE format(
                'CREATE ROLE %I LOGIN PASSWORD %L',
                svc || '_service', pw
            );
        END IF;

        -- Own the schema outright: the service may create/alter its own tables
        -- (drizzle-kit push, GORM AutoMigrate, SQLModel create_all).
        EXECUTE format(
            'ALTER SCHEMA %I OWNER TO %I',
            svc || '_domain', svc || '_service'
        );
        EXECUTE format(
            'GRANT USAGE, CREATE ON SCHEMA %I TO %I',
            svc || '_domain', svc || '_service'
        );

        -- Pin the search_path so a service physically cannot see a sibling
        -- schema by an unqualified name.
        EXECUTE format(
            'ALTER ROLE %I SET search_path = %I, public',
            svc || '_service', svc || '_domain'
        );

        -- Anything the service creates later stays usable by the service.
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I
               GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I',
            svc || '_service', svc || '_domain', svc || '_service'
        );
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I
               GRANT USAGE, SELECT ON SEQUENCES TO %I',
            svc || '_service', svc || '_domain', svc || '_service'
        );
    END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- Deny-by-default: no service role gets any grant on another domain schema.
-- PUBLIC keeps no rights on the domain schemas either.
-- -----------------------------------------------------------------------------
REVOKE ALL ON SCHEMA auth_domain,
                     crm_domain,
                     inventory_domain,
                     finance_domain,
                     document_domain,
                     jobs_domain
    FROM PUBLIC;

-- Shared scratch space (unused by services, kept for psql ergonomics).
GRANT USAGE ON SCHEMA public TO PUBLIC;

-- -----------------------------------------------------------------------------
-- Sanity check -- fails the container start if a schema is missing.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    missing TEXT;
BEGIN
    SELECT string_agg(s, ', ')
      INTO missing
      FROM unnest(ARRAY[
          'auth_domain', 'crm_domain', 'inventory_domain',
          'finance_domain', 'document_domain', 'jobs_domain'
      ]) AS s
     WHERE s NOT IN (SELECT nspname FROM pg_namespace);

    IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'init-schemas.sql failed, missing schemas: %', missing;
    END IF;

    RAISE NOTICE 'init-schemas.sql: 6 domain schemas and 6 service roles ready.';
END
$$;
