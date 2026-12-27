"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import { Icon, type IconName } from "@/components/icon";
import { IntegrationsPanel } from "@/components/integrations-panel";
import { MiniArchitecture } from "@/components/mini-architecture";
import { ProfileMenu } from "@/components/profile-menu";
import { CreateProjectExperience } from "@/components/create-project-experience";
import { WorkspaceWelcome } from "@/components/workspace-welcome";
import {
  DeleteProjectDialog,
  RenameProjectDialog,
} from "@/components/project-dialogs";
import { cx, EASE_OUT } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { firstName, formatRelative, greetingForHour } from "@/lib/format";
import {
  loadPreferences,
  savePreferences,
  type DefaultLayout,
  type DefaultSort,
  type Preferences,
} from "@/lib/preferences";
import { useProjectData } from "@/lib/use-project-data";
import { planningService, type PlanningStatus } from "@/lib/planning-service";
import type { PlanningProposal } from "@/lib/workspaces";
import {
  BLANK_TEMPLATE,
  TEMPLATES,
  getTemplate,
  getTemplatePreview,
} from "@/lib/seed";
import type {
  Activity,
  ActivityKind,
  Project,
  ProjectStatus,
  TemplateId,
} from "@/lib/types";

export type CommandView =
  | "home"
  | "projects"
  | "templates"
  | "explore"
  | "integrations"
  | "settings";

type FilterKey = "All" | ProjectStatus;
type SortKey = "modified" | "name" | "status";
type LayoutMode = "grid" | "list";

const STATUSES: ProjectStatus[] = ["Active", "Planning", "Review", "Archived"];
const FILTERS: FilterKey[] = ["All", ...STATUSES];
const ACTIVITY_ICONS: Record<ActivityKind, IconName> = {
  architecture: "layers",
  schema: "database",
  security: "shield",
  planning: "note",
};

const VIEW_COPY: Record<
  Exclude<CommandView, "home">,
  { title: string; lede: string }
> = {
  projects: {
    title: "Projects.",
    lede: "Every architecture you own, in one place.",
  },
  templates: {
    title: "Templates.",
    lede: "Start with a proven structure.",
  },
  explore: {
    title: "Explore.",
    lede: "Reference patterns you can make your own.",
  },
  integrations: {
    title: "Integrations.",
    lede: "Connect the services your projects depend on.",
  },
  settings: {
    title: "Settings.",
    lede: "Account and preview details.",
  },
};

const PATTERNS: Array<{
  templateId: TemplateId;
  title: string;
  note: string;
  tags: string[];
}> = [
  {
    templateId: "ecommerce",
    title: "Contract-first commerce",
    note: "Public API, domain core, and one payment adapter.",
    tags: ["API", "Core", "Queue"],
  },
  {
    templateId: "ai",
    title: "Retrieval with citations",
    note: "Orchestrate model calls. Scope retrieval to one workspace.",
    tags: ["AI / ML", "Vector data", "Usage"],
  },
  {
    templateId: "rest-api",
    title: "Keys, quotas, webhooks",
    note: "A small gateway, hashed keys, and signed event delivery.",
    tags: ["Gateway", "Auth", "Webhooks"],
  },
  {
    templateId: "saas",
    title: "Multi-tenant SaaS",
    note: "Organizations, roles, billing, and background work.",
    tags: ["Identity", "Billing", "Cache"],
  },
];

function StatusPill({ status }: { status: ProjectStatus }) {
  return (
    <span className="cc-status" data-status={status.toLowerCase()}>
      <span className="cc-status-dot" aria-hidden="true" />
      {status}
    </span>
  );
}

function nodeCount(project: Project): number {
  return project.items.filter((item) => item.kind === "node").length;
}

function ProjectCard({
  project,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onRename,
  onDelete,
}: {
  project: Project;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const href = `/app/project/${project.id}`;
  return (
    <article className="cc-card" data-menu-root={project.id}>
      <Link href={href} className="cc-card-link" aria-label={`Open ${project.name}`}>
        <span className="cc-card-preview">
          <MiniArchitecture items={project.items} edges={project.edges} />
        </span>
        <span className="cc-card-body">
          <span className="cc-card-title">{project.name}</span>
          <span className="cc-card-desc">{project.description}</span>
        </span>
        <span className="cc-card-foot">
          <StatusPill status={project.status} />
          <span className="cc-card-date">
            Last modified {formatRelative(project.updatedAt)}
          </span>
        </span>
      </Link>

      <button
        type="button"
        className={cx("icon-button cc-card-more", menuOpen && "is-open")}
        onClick={onToggleMenu}
        aria-label={`Actions for ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        <Icon name="more" size={17} />
      </button>

      <AnimatePresence>
        {menuOpen && (
          <motion.div
            className="cc-card-menu"
            role="menu"
            aria-label={`Actions for ${project.name}`}
            initial={{ opacity: 0, y: -5, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
          >
            <Link href={href} role="menuitem" className="cc-menu-item" onClick={onCloseMenu}>
              <Icon name="external" size={15} />
              Open workspace
            </Link>
            <button
              type="button"
              role="menuitem"
              className="cc-menu-item"
              onClick={onRename}
            >
              <Icon name="pencil" size={15} />
              Rename
            </button>
            <button
              type="button"
              role="menuitem"
              className="cc-menu-item is-danger"
              onClick={onDelete}
            >
              <Icon name="trash" size={15} />
              Delete
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

function ActivityRail({
  activity,
  loading,
}: {
  activity: Activity[];
  loading: boolean;
}) {
  return (
    <aside className="cc-rail" aria-label="Recent activity">
      <div className="cc-section-head">
        <h2>Recent activity</h2>
        <span className="cc-section-meta">LATEST</span>
      </div>
      {loading ? (
        <div className="cc-rail-skeleton" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, index) => (
            <span key={index} />
          ))}
        </div>
      ) : activity.length === 0 ? (
        <p className="cc-rail-empty">Activity from your projects will appear here.</p>
      ) : (
        <ul className="cc-activity-list">
          {activity.map((item) => (
            <li key={item.id}>
              <Link href={`/app/project/${item.projectId}`} className="cc-activity-item">
                <span className="cc-activity-ico" aria-hidden="true">
                  <Icon name={ACTIVITY_ICONS[item.kind]} size={15} />
                </span>
                <span className="cc-activity-copy">
                  <span className="cc-activity-msg">{item.message}</span>
                  <span className="cc-activity-meta">
                    {item.projectName} · {formatRelative(item.at)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function CommandSkeleton() {
  return (
    <div className="cc-layout" role="status" aria-label="Loading projects">
      <div className="cc-primary" aria-hidden="true">
        <div className="cc-skel cc-skel-featured" />
        <div>
          <div className="cc-skel cc-skel-line" />
          <div className="cc-skel-row">
            <div className="cc-skel cc-skel-card" />
            <div className="cc-skel cc-skel-card" />
            <div className="cc-skel cc-skel-card" />
          </div>
        </div>
      </div>
      <div className="cc-rail" aria-hidden="true">
        <div className="cc-skel cc-skel-rail" />
      </div>
    </div>
  );
}

function IntegrationsView() {
  return (
    <div className="int-view">
      <IntegrationsPanel scopeKind="account" />
    </div>
  );
}

function TemplatesView({
  onUse,
}: {
  onUse: (templateId: TemplateId) => void;
}) {
  const choices = [BLANK_TEMPLATE, ...TEMPLATES];
  return (
    <div className="cc-template-page">
      {choices.map((template) => {
        const preview = getTemplatePreview(template.id);
        const count = preview.items.filter((item) => item.kind === "node").length;
        return (
          <article key={template.id} className="cc-template-tile">
            <div className="cc-template-visual">
              <MiniArchitecture items={preview.items} edges={preview.edges} />
            </div>
            <div className="cc-template-body">
              <div>
                <h2>{template.name}</h2>
                <p>{template.description}</p>
              </div>
              <div className="cc-template-foot">
                <span className="cc-template-count">
                  {count === 0 ? "Empty sheet" : `${count} components`}
                </span>
                <button
                  type="button"
                  className="button button-ghost btn-sm"
                  onClick={() => onUse(template.id)}
                >
                  Use template
                  <Icon name="arrow-right" size={14} />
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function ExploreView({ onUse }: { onUse: (templateId: TemplateId) => void }) {
  return (
    <div className="cc-explore">
      <div className="cc-explore-lead">
        <p>Four reference patterns. Open one as a new project and shape it to fit.</p>
      </div>
      <div className="cc-explore-grid">
        {PATTERNS.map((pattern, index) => {
          const preview = getTemplatePreview(pattern.templateId);
          const template = getTemplate(pattern.templateId);
          return (
            <article key={pattern.templateId} className="cc-explore-tile">
              <div className="cc-explore-visual">
                <span className="cc-explore-index" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <MiniArchitecture items={preview.items} edges={preview.edges} />
              </div>
              <div className="cc-explore-body">
                <span className="mono-label">{template.name.toUpperCase()}</span>
                <h2>{pattern.title}</h2>
                <p>{pattern.note}</p>
                <div className="cc-explore-tags">
                  {pattern.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
                <button
                  type="button"
                  className="button button-ghost btn-sm cc-explore-use"
                  onClick={() => onUse(pattern.templateId)}
                >
                  Use blueprint
                  <Icon name="arrow-right" size={14} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function SettingsView() {
  const { user, updateProfile, signOut } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [prefs, setPrefs] = useState<Preferences>(() =>
    loadPreferences(user?.id ?? ""),
  );
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [planner, setPlanner] = useState<PlanningStatus | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void planningService.status().then((result) => {
      if (active) setPlanner(result);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setName(user?.name ?? "");
  }, [user?.name]);

  useEffect(() => {
    setPrefs(loadPreferences(user?.id ?? ""));
  }, [user?.id]);

  useEffect(() => {
    if (window.location.hash !== "#preferences") return;
    const timer = window.setTimeout(() => {
      document
        .getElementById("preferences")
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, []);

  const updatePrefs = (patch: Partial<Preferences>) => {
    if (!user) return;
    const next = savePreferences(user.id, patch);
    setPrefs(next);
    setPrefsSaved(true);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (name.trim().length < 2) {
      setMessage({ tone: "error", text: "Enter your name." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await updateProfile({ name });
      setMessage({ tone: "success", text: "Profile updated." });
    } catch (cause) {
      setMessage({
        tone: "error",
        text: cause instanceof Error ? cause.message : "Could not update the profile.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      await signOut();
      /* Full navigation removes cached client state so Back cannot reopen protected pages. */
      window.location.replace("/login");
    } catch (cause) {
      setSignOutError(
        cause instanceof Error && cause.message
          ? cause.message
          : "Mind could not sign you out. Try again.",
      );
      setSigningOut(false);
    }
  };

  return (
    <div className="cc-settings">
      <section className="cc-setting">
        <div className="cc-setting-head">
          <h2>Profile</h2>
          <p>The name shown across your workspace.</p>
        </div>
        <form className="cc-setting-form" onSubmit={save} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="settings-name">
              Name
            </label>
            <div className="form-input-wrap">
              <input
                id="settings-name"
                className="form-input"
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (message) setMessage(null);
                }}
                autoComplete="name"
                disabled={saving || signingOut}
              />
            </div>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="settings-email">
              Email
            </label>
            <div className="form-input-wrap is-disabled">
              <input
                id="settings-email"
                className="form-input"
                type="email"
                value={user?.email ?? ""}
                readOnly
                disabled
              />
            </div>
            <p className="field-helper">Email is fixed in this preview.</p>
          </div>
          <div className="cc-setting-actions">
            <button
              type="submit"
              className="button button-light btn-sm"
              disabled={saving || signingOut}
            >
              {saving ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                "Save changes"
              )}
            </button>
            {message && (
              <span
                className={cx(
                  "cc-setting-msg",
                  message.tone === "error" && "is-error",
                )}
                role={message.tone === "error" ? "alert" : "status"}
              >
                {message.tone === "success" && <Icon name="check" size={14} />}
                {message.text}
              </span>
            )}
          </div>
        </form>
      </section>

      <section className="cc-setting" id="preferences">
        <div className="cc-setting-head">
          <h2>Preferences</h2>
          <p>Defaults for the Command Center project list.</p>
        </div>
        <div className="cc-setting-form">
          <div className="cc-pref-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="pref-layout">
                Default project layout
              </label>
              <div className="mws-select">
                <select
                  id="pref-layout"
                  value={prefs.defaultLayout}
                  onChange={(event) =>
                    updatePrefs({
                      defaultLayout: event.target.value as DefaultLayout,
                    })
                  }
                >
                  <option value="grid">Grid</option>
                  <option value="list">List</option>
                </select>
                <Icon name="chevron-down" size={14} />
              </div>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="pref-sort">
                Default project sort
              </label>
              <div className="mws-select">
                <select
                  id="pref-sort"
                  value={prefs.defaultSort}
                  onChange={(event) =>
                    updatePrefs({
                      defaultSort: event.target.value as DefaultSort,
                    })
                  }
                >
                  <option value="modified">Last modified</option>
                  <option value="name">Name A–Z</option>
                  <option value="status">Status</option>
                </select>
                <Icon name="chevron-down" size={14} />
              </div>
            </div>
          </div>
          {prefsSaved && (
            <span className="cc-setting-msg" role="status">
              <Icon name="check" size={14} />
              Preferences saved.
            </span>
          )}
        </div>
      </section>

      <section className="cc-setting">
        <div className="cc-setting-head">
          <h2>Preview data</h2>
          <p>Nothing leaves this browser.</p>
        </div>
        <dl className="cc-setting-facts">
          <div>
            <dt>Storage</dt>
            <dd>This browser (localStorage)</dd>
          </div>
          <div>
            <dt>Authentication</dt>
            <dd>Local preview service</dd>
          </div>
          <div>
            <dt>Google sign-in</dt>
            <dd>Not configured</dd>
          </div>
          <div>
            <dt>Mind planning</dt>
            <dd>
              {planner ? planner.label : "Checking…"}
              {planner?.mode === "local" ? " · no AI model connected" : ""}
            </dd>
          </div>
          <div>
            <dt>Planning research</dt>
            <dd>{planner ? planner.research : "Checking…"}</dd>
          </div>
        </dl>
        {planner && <p className="cc-setting-note">{planner.note}</p>}
      </section>

      <section className="cc-setting cc-setting-session">
        <div className="cc-setting-head">
          <h2>Session</h2>
          <p>End this preview session on this device.</p>
        </div>
        <button
          type="button"
          className="button button-ghost btn-sm"
          onClick={handleSignOut}
          disabled={signingOut}
        >
          <Icon name="logout" size={15} />
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
        {signOutError && (
          <p className="cc-setting-msg is-error" role="alert">
            {signOutError}
          </p>
        )}
      </section>
    </div>
  );
}

export function CommandCenter({ view }: { view: CommandView }) {
  const { user } = useAuth();
  const router = useRouter();
  const reduce = useReducedMotion();
  const userId = user?.id ?? "";
  const { projects, activity, loading, error, reload } = useProjectData(userId, 8);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterKey>("All");
  const [sort, setSort] = useState<SortKey>(
    () => loadPreferences(userId).defaultSort,
  );
  const [layout, setLayout] = useState<LayoutMode>(
    () => loadPreferences(userId).defaultLayout,
  );
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [toast, setToast] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [createTemplate, setCreateTemplate] = useState<TemplateId>("blank");
  const [welcomeProposal, setWelcomeProposal] = useState<PlanningProposal | null>(null);
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest(`[data-menu-root="${openMenuId}"]`)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuId]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return projects
      .filter((project) => {
        if (statusFilter !== "All" && project.status !== statusFilter) return false;
        if (!query) return true;
        const haystack = `${project.name} ${project.description} ${getTemplate(
          project.templateId,
        ).name}`.toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => {
        if (sort === "name") return a.name.localeCompare(b.name);
        if (sort === "status") {
          return (
            a.status.localeCompare(b.status) || a.name.localeCompare(b.name)
          );
        }
        return (
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      });
  }, [projects, search, statusFilter, sort]);

  if (!user) return null;

  const openCreate = (templateId: TemplateId = "blank") => {
    setCreateTemplate(templateId);
    setCreateOpen(true);
  };

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("All");
  };

  const isLibrary = view === "home" || view === "projects";
  const lastTouched = (project: Project) =>
    new Date(project.lastAccessedAt ?? project.updatedAt).getTime();
  const featured =
    [...projects]
      .filter((project) => project.status !== "Archived")
      .sort((a, b) => lastTouched(b) - lastTouched(a))[0] ??
    projects[0] ??
    null;
  const shown = view === "home" ? filtered.slice(0, 6) : filtered;
  const hasFilters = search.trim().length > 0 || statusFilter !== "All";
  const activityPreview = activity.slice(0, 7);

  const title =
    view === "home"
      ? `${greetingForHour()}, ${firstName(user.name)}.`
      : VIEW_COPY[view].title;
  const lede =
    view === "home" ? "Pick up where you left off." : VIEW_COPY[view].lede;

  const handleCreated = (project: Project) => {
    setCreateOpen(false);
    router.push(`/app/project/${project.id}`);
  };

  const handleApprove = useCallback((proposal: PlanningProposal) => {
    setCreateOpen(false);
    setWelcomeProposal(proposal);
  }, []);

  const handleWelcomeReady = useCallback(
    (project: Project) => {
      router.push(`/app/project/${project.id}`);
    },
    [router],
  );

  const handleWelcomeExit = useCallback(() => {
    setWelcomeProposal(null);
    void reload();
  }, [reload]);

  const handleRenamed = (project: Project) => {
    setRenameTarget(null);
    setOpenMenuId(null);
    setToast("Project renamed.");
    void reload();
    if (project) setRenameTarget(null);
  };

  const handleDeleted = (project: Project) => {
    setDeleteTarget(null);
    setOpenMenuId(null);
    setToast(`${project.name} deleted.`);
    void reload();
  };

  return (
    <MotionConfig reducedMotion="user">
      <motion.main
        className="cc-content"
        id="main"
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
      >
        <header className="cc-header">
          <div>
            <h1 className="cc-greeting">{title}</h1>
            <p className="cc-sub">{lede}</p>
          </div>
          <div className="cc-header-actions">
            {view !== "settings" && view !== "integrations" && (
              <button
                type="button"
                className="button button-light cc-new"
                onClick={() => openCreate("blank")}
              >
                <Icon name="plus" size={16} />
                New project
              </button>
            )}
            <ProfileMenu />
          </div>
        </header>

        {view === "settings" ? (
          <SettingsView />
        ) : view === "integrations" ? (
          <IntegrationsView />
        ) : view === "templates" ? (
          <TemplatesView onUse={openCreate} />
        ) : view === "explore" ? (
          <ExploreView onUse={openCreate} />
        ) : loading ? (
          <CommandSkeleton />
        ) : error ? (
          <div className="cc-error" role="alert">
            <span className="cc-error-ico" aria-hidden="true">
              <Icon name="alert" size={20} />
            </span>
            <h2>Could not load your projects.</h2>
            <p>{error}</p>
            <button
              type="button"
              className="button button-ghost btn-sm"
              onClick={() => void reload()}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="cc-layout">
            <div className="cc-primary">
              {view === "home" && featured && (
                <section aria-labelledby="continue-heading">
                  <div className="cc-section-head">
                    <h2 id="continue-heading">Continue working</h2>
                    <span className="cc-section-meta">
                      LAST MODIFIED {formatRelative(featured.updatedAt).toUpperCase()}
                    </span>
                  </div>
                  <article className="cc-featured">
                    <div className="cc-featured-copy">
                      <StatusPill status={featured.status} />
                      <h3 className="cc-featured-title">
                        <Link href={`/app/project/${featured.id}`}>
                          {featured.name}
                        </Link>
                      </h3>
                      <p className="cc-featured-desc">{featured.description}</p>
                      <div className="cc-featured-meta">
                        <span>
                          <Icon name="clock" size={14} />
                          Last modified {formatRelative(featured.updatedAt)}
                        </span>
                        <span>
                          {nodeCount(featured)} components · {featured.edges.length}{" "}
                          links
                        </span>
                      </div>
                      <Link
                        href={`/app/project/${featured.id}`}
                        className="button button-light cc-featured-open"
                      >
                        Open workspace
                        <Icon name="arrow-right" size={16} />
                      </Link>
                    </div>
                    <div className="cc-featured-visual" aria-hidden="true">
                      <div className="cc-featured-bar">
                        <span>{getTemplate(featured.templateId).name.toUpperCase()}</span>
                        <span>ARCHITECTURE</span>
                      </div>
                      <MiniArchitecture
                        items={featured.items}
                        edges={featured.edges}
                      />
                    </div>
                  </article>
                </section>
              )}

              <section aria-labelledby="projects-heading">
                <div className="cc-section-head">
                  <h2 id="projects-heading">Your projects</h2>
                  <span className="cc-section-meta">
                    {hasFilters
                      ? `${filtered.length} OF ${projects.length}`
                      : `${projects.length} ${projects.length === 1 ? "PROJECT" : "PROJECTS"}`}
                  </span>
                </div>

                <div className="cc-tools">
                  <div className="cc-search">
                    <Icon name="search" size={15} />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search projects"
                      aria-label="Search projects"
                    />
                    {search && (
                      <button
                        type="button"
                        className="cc-search-clear"
                        onClick={() => setSearch("")}
                        aria-label="Clear search"
                      >
                        <Icon name="close" size={13} />
                      </button>
                    )}
                  </div>

                  <div className="cc-filters" role="group" aria-label="Filter by status">
                    {FILTERS.map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        className={cx(
                          "cc-chip",
                          statusFilter === filter && "is-active",
                        )}
                        aria-pressed={statusFilter === filter}
                        onClick={() => setStatusFilter(filter)}
                      >
                        {filter}
                      </button>
                    ))}
                  </div>

                  <div className="cc-tool-right">
                    <div className="cc-select">
                      <label className="sr-only" htmlFor="project-sort">
                        Sort projects
                      </label>
                      <select
                        id="project-sort"
                        value={sort}
                        onChange={(event) => setSort(event.target.value as SortKey)}
                      >
                        <option value="modified">Last modified</option>
                        <option value="name">Name A–Z</option>
                        <option value="status">Status</option>
                      </select>
                      <Icon name="chevron-down" size={14} />
                    </div>
                    <div className="cc-view-toggle" role="group" aria-label="Project layout">
                      <button
                        type="button"
                        className={cx(layout === "grid" && "is-active")}
                        onClick={() => setLayout("grid")}
                        aria-label="Grid view"
                        aria-pressed={layout === "grid"}
                        data-tip="Grid view"
                        data-tip-pos="bottom"
                      >
                        <Icon name="grid" size={15} />
                      </button>
                      <button
                        type="button"
                        className={cx(layout === "list" && "is-active")}
                        onClick={() => setLayout("list")}
                        aria-label="List view"
                        aria-pressed={layout === "list"}
                        data-tip="List view"
                        data-tip-pos="bottom"
                      >
                        <Icon name="list" size={15} />
                      </button>
                    </div>
                  </div>
                </div>

                {projects.length === 0 ? (
                  <div className="cc-empty">
                    <span className="cc-empty-mark" aria-hidden="true">
                      <Icon name="box" size={22} />
                    </span>
                    <h3>No projects yet.</h3>
                    <p>Create a project to start your first architecture.</p>
                    <button
                      type="button"
                      className="button button-light btn-sm"
                      onClick={() => openCreate("blank")}
                    >
                      <Icon name="plus" size={15} />
                      New project
                    </button>
                  </div>
                ) : shown.length === 0 ? (
                  <div className="cc-empty">
                    <span className="cc-empty-mark" aria-hidden="true">
                      <Icon name="search" size={22} />
                    </span>
                    <h3>No projects found.</h3>
                    <p>Try another search or clear the filters.</p>
                    <button
                      type="button"
                      className="button button-ghost btn-sm"
                      onClick={clearFilters}
                    >
                      Clear filters
                    </button>
                  </div>
                ) : (
                  <div className={cx("cc-projects", layout === "list" && "is-list")}>
                    {shown.map((project) => (
                      <ProjectCard
                        key={project.id}
                        project={project}
                        menuOpen={openMenuId === project.id}
                        onToggleMenu={() =>
                          setOpenMenuId((current) =>
                            current === project.id ? null : project.id,
                          )
                        }
                        onCloseMenu={() => setOpenMenuId(null)}
                        onRename={() => {
                          setOpenMenuId(null);
                          setRenameTarget(project);
                        }}
                        onDelete={() => {
                          setOpenMenuId(null);
                          setDeleteTarget(project);
                        }}
                      />
                    ))}
                  </div>
                )}

                {view === "home" && projects.length > 6 && (
                  <div className="cc-more-row">
                    <Link href="/app/projects" className="text-button">
                      View all projects
                      <Icon name="arrow-right" size={14} />
                    </Link>
                  </div>
                )}
              </section>

              {view === "home" && (
                <section aria-labelledby="templates-heading">
                  <div className="cc-section-head">
                    <h2 id="templates-heading">Templates</h2>
                    <Link href="/app/templates" className="cc-section-link">
                      Browse templates
                      <Icon name="arrow-right" size={13} />
                    </Link>
                  </div>
                  <div className="cc-template-strip">
                    {TEMPLATES.map((template) => {
                      const preview = getTemplatePreview(template.id);
                      return (
                        <button
                          key={template.id}
                          type="button"
                          className="cc-template-card"
                          onClick={() => openCreate(template.id)}
                          aria-label={`Use ${template.name} template`}
                        >
                          <span className="cc-template-card-visual">
                            <MiniArchitecture
                              items={preview.items}
                              edges={preview.edges}
                            />
                          </span>
                          <span className="cc-template-card-foot">
                            <span className="cc-template-name">{template.name}</span>
                            <span className="cc-template-plus" aria-hidden="true">
                              <Icon name="plus" size={13} />
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            <ActivityRail
              activity={view === "home" ? activityPreview : activity.slice(0, 8)}
              loading={loading}
            />
          </div>
        )}
      </motion.main>

      <CreateProjectExperience
        open={createOpen}
        initialTemplate={createTemplate}
        userId={user.id}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
        onApprove={handleApprove}
      />
      {welcomeProposal && (
        <WorkspaceWelcome
          proposal={welcomeProposal}
          userId={user.id}
          onReady={handleWelcomeReady}
          onExit={handleWelcomeExit}
        />
      )}
      <RenameProjectDialog
        project={renameTarget}
        userId={user.id}
        onClose={() => setRenameTarget(null)}
        onRenamed={handleRenamed}
      />
      <DeleteProjectDialog
        project={deleteTarget}
        userId={user.id}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleDeleted}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            className="app-toast"
            role="status"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: 8 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
          >
            <Icon name="check" size={14} />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
