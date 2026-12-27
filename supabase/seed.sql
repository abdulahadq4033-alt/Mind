-- Development Seed Data for Mind (idempotent)
-- Creates a sample workspace and starter project for local verification.

INSERT INTO public.users (id, email, name, password_hash, is_active)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'demo@mind.local',
    'Mind Demo Architect',
    '',
    TRUE
)
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.workspaces (id, name, owner_id)
VALUES (
    '00000000-0000-0000-0000-000000000010',
    'Mind Sample Workspace',
    '00000000-0000-0000-0000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.projects (id, workspace_id, name, description, template_id, status)
VALUES (
    '00000000-0000-0000-0000-000000000100',
    '00000000-0000-0000-0000-000000000010',
    'Mind Architecture Reference',
    'Seeded reference project for local Supabase verification.',
    'saas',
    'Active'
)
ON CONFLICT (id) DO NOTHING;
