-- Mind Authoritative Schema Migration for Supabase PostgreSQL
-- Covers all domain tables, Supabase Auth profile synchronization, and Row Level Security (RLS).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Users & Profiles (synchronized with auth.users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(320) NOT NULL UNIQUE,
    name VARCHAR(200) NOT NULL,
    password_hash VARCHAR(255) NOT NULL DEFAULT '',
    avatar_url TEXT NULL,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_users_email ON public.users (email);

CREATE TABLE IF NOT EXISTS public.user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_user_sessions_user_id ON public.user_sessions (user_id);

-- Automatically sync Supabase Auth users (including Google OAuth) into public.users
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    resolved_name TEXT;
    resolved_avatar TEXT;
BEGIN
    resolved_name := COALESCE(
        NEW.raw_user_meta_data ->> 'full_name',
        NEW.raw_user_meta_data ->> 'name',
        split_part(COALESCE(NEW.email, 'user@mind.local'), '@', 1)
    );
    resolved_avatar := COALESCE(
        NEW.raw_user_meta_data ->> 'avatar_url',
        NEW.raw_user_meta_data ->> 'picture'
    );

    INSERT INTO public.users (id, email, name, password_hash, avatar_url, is_active, last_login_at)
    VALUES (
        NEW.id,
        LOWER(COALESCE(NEW.email, '')),
        LEFT(resolved_name, 200),
        '',
        resolved_avatar,
        TRUE,
        now()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        name = COALESCE(NULLIF(EXCLUDED.name, ''), public.users.name),
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
        last_login_at = now();

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT OR UPDATE ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 2. Workspaces, Projects & Memberships
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    owner_id UUID NULL REFERENCES public.users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_workspaces_owner_id ON public.workspaces (owner_id);

CREATE TABLE IF NOT EXISTS public.projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    template_id VARCHAR(64) NOT NULL DEFAULT 'blank',
    status VARCHAR(32) NOT NULL DEFAULT 'Active',
    category VARCHAR(120) NULL,
    workspace_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    current_revision INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_accessed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS ix_projects_workspace_id ON public.projects (workspace_id);

CREATE TABLE IF NOT EXISTS public.project_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    role VARCHAR(32) NOT NULL DEFAULT 'owner',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_project_memberships_project_user UNIQUE (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.activity_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    project_name VARCHAR(200) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_activity_events_workspace_id ON public.activity_events (workspace_id);

-- ---------------------------------------------------------------------------
-- 3. Project Context Graph, Proposals, Revisions & Reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    key VARCHAR(120) NOT NULL,
    type VARCHAR(64) NOT NULL,
    title VARCHAR(300) NOT NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(64) NOT NULL DEFAULT 'active',
    provenance VARCHAR(32) NOT NULL DEFAULT 'human',
    CONSTRAINT uq_nodes_project_key UNIQUE (project_id, key),
    CONSTRAINT uq_nodes_project_id UNIQUE (project_id, id),
    CONSTRAINT ck_nodes_provenance CHECK (provenance IN ('human', 'model', 'imported'))
);

CREATE TABLE IF NOT EXISTS public.edges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    source_id UUID NOT NULL,
    target_id UUID NOT NULL,
    type VARCHAR(64) NOT NULL,
    provenance VARCHAR(32) NOT NULL DEFAULT 'human',
    CONSTRAINT fk_edges_source_in_project FOREIGN KEY (project_id, source_id)
        REFERENCES public.nodes (project_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_edges_target_in_project FOREIGN KEY (project_id, target_id)
        REFERENCES public.nodes (project_id, id) ON DELETE CASCADE,
    CONSTRAINT ck_edges_no_self_edge CHECK (source_id <> target_id),
    CONSTRAINT uq_edges_unique_link UNIQUE (project_id, source_id, target_id, type),
    CONSTRAINT ck_edges_provenance CHECK (provenance IN ('human', 'model', 'imported'))
);

CREATE TABLE IF NOT EXISTS public.change_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    base_revision INTEGER NOT NULL,
    operations JSONB NOT NULL DEFAULT '[]'::jsonb,
    rationale TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    actor VARCHAR(32) NOT NULL DEFAULT 'human',
    idempotency_key VARCHAR(200) NOT NULL,
    CONSTRAINT uq_change_proposals_project_idempotency UNIQUE (project_id, idempotency_key),
    CONSTRAINT ck_change_proposals_status CHECK (status IN ('pending', 'approved', 'rejected', 'stale')),
    CONSTRAINT ck_change_proposals_actor CHECK (actor IN ('human', 'agent', 'model'))
);

CREATE TABLE IF NOT EXISTS public.revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    proposal_id UUID NULL REFERENCES public.change_proposals (id) ON DELETE RESTRICT,
    snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_revisions_project_number UNIQUE (project_id, number)
);

CREATE TABLE IF NOT EXISTS public.approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    proposal_id UUID NOT NULL UNIQUE REFERENCES public.change_proposals (id) ON DELETE CASCADE,
    decision VARCHAR(32) NOT NULL,
    decided_by VARCHAR(120) NOT NULL,
    comment TEXT NULL,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_approvals_decision CHECK (decision IN ('approved', 'rejected'))
);

CREATE TABLE IF NOT EXISTS public.implementation_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_node_id UUID NOT NULL REFERENCES public.nodes (id) ON DELETE CASCADE,
    commit_sha VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    tests JSONB NOT NULL DEFAULT '{}'::jsonb,
    files JSONB NOT NULL DEFAULT '{}'::jsonb,
    deviations TEXT NULL,
    idempotency_key VARCHAR(200) NOT NULL,
    CONSTRAINT uq_impl_reports_task_idempotency UNIQUE (task_node_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.planning_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    objective TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    base_revision INTEGER NOT NULL DEFAULT 0,
    selected_capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
    completed_capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
    draft_operations JSONB NOT NULL DEFAULT '[]'::jsonb,
    execution_log JSONB NOT NULL DEFAULT '[]'::jsonb,
    proposal_id UUID NULL REFERENCES public.change_proposals (id) ON DELETE SET NULL,
    error_message TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_planning_sessions_status CHECK (status IN ('pending', 'running', 'completed', 'failed'))
);

-- ---------------------------------------------------------------------------
-- 4. Open Source Explorer, Design Importer, UI/UX Flow Graphs & Audit
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.repository_imports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    owner VARCHAR(120) NOT NULL,
    repo VARCHAR(200) NOT NULL,
    commit_sha VARCHAR(64) NOT NULL,
    license_spdx VARCHAR(120) NULL,
    analysis_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_repository_imports_project_id ON public.repository_imports (project_id);

CREATE TABLE IF NOT EXISTS public.integration_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    kind VARCHAR(32) NOT NULL,
    source_ref VARCHAR(200) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    proposal_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ NULL,
    CONSTRAINT ck_integration_proposals_kind CHECK (kind IN ('opensource', 'design')),
    CONSTRAINT ck_integration_proposals_status CHECK (status IN ('pending', 'approved', 'rejected', 'rolled_back'))
);

CREATE INDEX IF NOT EXISTS ix_integration_proposals_project_id ON public.integration_proposals (project_id);

CREATE TABLE IF NOT EXISTS public.design_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    spec_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_design_records_project_id ON public.design_records (project_id);

CREATE TABLE IF NOT EXISTS public.design_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_id UUID NOT NULL REFERENCES public.design_records (id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    storage_path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ui_flow_graphs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    graph_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_ui_flow_graphs_project_id ON public.ui_flow_graphs (project_id);

CREATE TABLE IF NOT EXISTS public.agent_integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    provider VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'configured',
    config_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NULL REFERENCES public.projects (id) ON DELETE CASCADE,
    actor_id UUID NULL REFERENCES public.users (id) ON DELETE SET NULL,
    action VARCHAR(120) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 5. Row Level Security (RLS) Helpers & Policies
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.user_owns_project(target_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.projects p
        JOIN public.workspaces w ON w.id = p.workspace_id
        WHERE p.id = target_project_id
          AND (
              w.owner_id = auth.uid()
              OR EXISTS (
                  SELECT 1 FROM public.project_memberships pm
                  WHERE pm.project_id = p.id AND pm.user_id = auth.uid()
              )
          )
    );
$$;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.edges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.implementation_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planning_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repository_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.design_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.design_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ui_flow_graphs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

-- Users can read/update only their own profile
CREATE POLICY users_select_own ON public.users
    FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY users_update_own ON public.users
    FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Workspaces: owner-only CRUD
CREATE POLICY workspaces_owner_all ON public.workspaces
    FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

-- Projects: workspace owner or member
CREATE POLICY projects_member_all ON public.projects
    FOR ALL TO authenticated
    USING (public.user_owns_project(id))
    WITH CHECK (
        EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid())
    );

-- Project memberships
CREATE POLICY project_memberships_select ON public.project_memberships
    FOR SELECT TO authenticated USING (public.user_owns_project(project_id));

-- Project-scoped tables
CREATE POLICY nodes_project_all ON public.nodes
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY edges_project_all ON public.edges
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY change_proposals_project_all ON public.change_proposals
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY revisions_project_all ON public.revisions
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY planning_sessions_project_all ON public.planning_sessions
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY repository_imports_project_all ON public.repository_imports
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY integration_proposals_project_all ON public.integration_proposals
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY design_records_owner_all ON public.design_records
    FOR ALL TO authenticated USING (owner_id = auth.uid() AND public.user_owns_project(project_id)) WITH CHECK (owner_id = auth.uid() AND public.user_owns_project(project_id));
CREATE POLICY design_assets_project_all ON public.design_assets
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY ui_flow_graphs_project_all ON public.ui_flow_graphs
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY agent_integrations_project_all ON public.agent_integrations
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY activity_events_project_all ON public.activity_events
    FOR ALL TO authenticated USING (public.user_owns_project(project_id)) WITH CHECK (public.user_owns_project(project_id));
CREATE POLICY audit_events_actor_select ON public.audit_events
    FOR SELECT TO authenticated USING (actor_id = auth.uid() OR (project_id IS NOT NULL AND public.user_owns_project(project_id)));
CREATE POLICY approvals_project_select ON public.approvals
    FOR SELECT TO authenticated USING (
        EXISTS (SELECT 1 FROM public.change_proposals cp WHERE cp.id = proposal_id AND public.user_owns_project(cp.project_id))
    );
CREATE POLICY impl_reports_project_select ON public.implementation_reports
    FOR SELECT TO authenticated USING (
        EXISTS (SELECT 1 FROM public.nodes n WHERE n.id = task_node_id AND public.user_owns_project(n.project_id))
    );
