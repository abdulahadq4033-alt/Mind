"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { ProviderMark } from "@/components/provider-mark";
import { cx } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { formatRelative } from "@/lib/format";
import {
  INTEGRATION_PROVIDERS,
  activeFields,
  integrationService,
  providerById,
  type EffectiveIntegration,
  type IntegrationProvider,
  type IntegrationProviderId,
  type IntegrationScope,
  type IntegrationState,
  type IntegrationTestResult,
  type IntegrationView,
} from "@/lib/integrations";

type EffectiveMap = Record<IntegrationProviderId, EffectiveIntegration>;

function statusText(state: IntegrationState): string {
  switch (state) {
    case "connected":
      return "Connected";
    case "needs_key":
      return "Needs key";
    default:
      return "Not connected";
  }
}

function defaultsFor(provider: IntegrationProvider): Record<string, string> {
  const values: Record<string, string> = {};
  provider.fields.forEach((field) => {
    if (field.secret) return;
    values[field.key] =
      field.type === "select" && field.defaultValue ? field.defaultValue : "";
  });
  return values;
}

export function IntegrationsPanel({
  scopeKind,
  projectId,
  projectName,
  variant = "page",
}: {
  scopeKind: "account" | "project";
  projectId?: string;
  projectName?: string;
  variant?: "page" | "dialog";
}) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const scope: IntegrationScope = useMemo(
    () =>
      scopeKind === "account"
        ? { kind: "account" }
        : { kind: "project", projectId: projectId ?? "" },
    [scopeKind, projectId],
  );

  const [effective, setEffective] = useState<EffectiveMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] =
    useState<IntegrationProviderId>("supabase");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>({});
  const [banner, setBanner] = useState<{
    tone: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [localTest, setLocalTest] = useState<IntegrationTestResult | null>(null);
  const [busy, setBusy] = useState<
    "saving" | "testing" | "disconnecting" | "removing" | null
  >(null);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const load = useCallback(async (): Promise<EffectiveMap | null> => {
    if (!userId) return null;
    setLoadError("");
    try {
      if (scope.kind === "account") {
        const account = await integrationService.list(userId, scope);
        const next = {} as EffectiveMap;
        INTEGRATION_PROVIDERS.forEach((provider) => {
          const view = account[provider.id];
          next[provider.id] = {
            mode: view.hasMetadata ? "account" : "none",
            view,
          };
        });
        setEffective(next);
        return next;
      }
      const next = await integrationService.resolveForProject(
        userId,
        scope.projectId,
      );
      setEffective(next);
      return next;
    } catch (cause) {
      setLoadError(
        cause instanceof Error
          ? cause.message
          : "Could not load integrations from this browser.",
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, [scope, userId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const provider = providerById(selectedId) ?? INTEGRATION_PROVIDERS[0];
  const entry = effective?.[provider.id] ?? null;
  const view = entry?.view ?? null;

  const initDraft = useCallback((nextProvider: IntegrationProvider, nextView: IntegrationView | null) => {
    const base = defaultsFor(nextProvider);
    if (nextView) {
      Object.keys(base).forEach((key) => {
        if (typeof nextView.publicValues[key] === "string") {
          base[key] = nextView.publicValues[key];
        }
      });
    }
    // Secret fields always start empty. A saved secret is never shown again.
    nextProvider.fields.forEach((field) => {
      if (field.secret) base[field.key] = "";
    });
    setDraft(base);
    setVisibleSecrets({});
  }, []);

  // Initialize the form once data arrives.
  useEffect(() => {
    if (loading || !effective) return;
    const current = providerById(selectedRef.current) ?? INTEGRATION_PROVIDERS[0];
    initDraft(current, effective[current.id]?.view ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return INTEGRATION_PROVIDERS;
    return INTEGRATION_PROVIDERS.filter((item) =>
      `${item.name} ${item.category} ${item.description}`
        .toLowerCase()
        .includes(query),
    );
  }, [search]);

  const selectProvider = (id: IntegrationProviderId) => {
    setSelectedId(id);
    setBanner(null);
    setLocalTest(null);
    const next = providerById(id);
    if (next && effective) initDraft(next, effective[id]?.view ?? null);
  };

  if (!user) return null;

  const merged = view
    ? { ...defaultsFor(provider), ...view.publicValues, ...draft }
    : { ...defaultsFor(provider), ...draft };
  const visibleFields = activeFields(provider, merged);
  const canManageOwn =
    scope.kind === "account" || entry?.mode === "project";
  const inherited = scope.kind === "project" && entry?.mode === "account";
  const isOverride = scope.kind === "project" && entry?.mode === "project";
  const state: IntegrationState = view?.state ?? "not_connected";
  const lastTest = localTest ?? view?.lastTest ?? null;
  const lastVerifiedAt = view?.lastVerifiedAt ?? null;

  const updateDraft = (key: string, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setBanner(null);
    setLocalTest(null);
  };

  const handleSave = async () => {
    if (busy) return;
    setBusy("saving");
    setBanner(null);
    try {
      const saved = await integrationService.saveConfiguration(
        userId,
        scope,
        provider.id,
        draft,
      );
      const data = await load();
      initDraft(provider, data?.[provider.id]?.view ?? saved);
      setLocalTest(null);
      setBanner({
        tone: "success",
        text:
          scope.kind === "project"
            ? `${provider.name} saved as a project override for ${projectName ?? "this project"}.`
            : `${provider.name} configuration saved. No full secret is shown again.`,
      });
    } catch (cause) {
      setBanner({
        tone: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Could not save the configuration.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    if (busy) return;
    setBusy("testing");
    setBanner(null);
    setLocalTest(null);
    try {
      const noSecretDraft = !visibleFields.some(
        (field) => field.secret && (draft[field.key] ?? "").trim().length > 0,
      );
      const publicMatches =
        view !== null &&
        visibleFields
          .filter((field) => !field.secret)
          .every(
            (field) =>
              (draft[field.key] ?? "").trim() ===
              (view.publicValues[field.key] ?? "").trim(),
          );
      const testScope: IntegrationScope =
        inherited && noSecretDraft && publicMatches
          ? { kind: "account" }
          : scope;
      const result = await integrationService.testConnection(
        userId,
        testScope,
        provider.id,
        testScope === scope ? draft : undefined,
      );
      setLocalTest(result);
      if (testScope === scope) await load();
      else {
        const data = await load();
        if (data) {
          // Keep the inherited form as it was; refresh only the status.
        }
      }
      setBanner({
        tone: result.ok ? "success" : "error",
        text: result.message,
      });
    } catch (cause) {
      setBanner({
        tone: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Could not test the connection.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    if (busy) return;
    setBusy("disconnecting");
    setBanner(null);
    try {
      await integrationService.disconnect(userId, scope, provider.id);
      const data = await load();
      initDraft(provider, data?.[provider.id]?.view ?? null);
      setLocalTest(null);
      setBanner({
        tone: "success",
        text: isOverride
          ? `${provider.name} project override removed.`
          : `${provider.name} disconnected and its saved credentials removed.`,
      });
    } catch (cause) {
      setBanner({
        tone: "error",
        text:
          cause instanceof Error ? cause.message : "Could not disconnect.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRemoveSecret = async (fieldKey: string, label: string) => {
    if (busy) return;
    setBusy("removing");
    setBanner(null);
    try {
      await integrationService.removeSecret(userId, scope, provider.id, fieldKey);
      const data = await load();
      initDraft(provider, data?.[provider.id]?.view ?? null);
      setLocalTest(null);
      setBanner({
        tone: "success",
        text: `${label} removed from the preview vault.`,
      });
    } catch (cause) {
      setBanner({
        tone: "error",
        text:
          cause instanceof Error ? cause.message : "Could not remove the key.",
      });
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="int-loading" role="status" aria-label="Loading integrations">
        <span className="cc-skel int-skel" />
        <span className="cc-skel int-skel" />
        <span className="cc-skel int-skel" />
      </div>
    );
  }

  if (loadError || !effective) {
    return (
      <div className="int-error" role="alert">
        <Icon name="alert" size={18} />
        <div>
          <strong>Could not load integrations.</strong>
          <p>{loadError || "Try again in a moment."}</p>
        </div>
        <button
          type="button"
          className="button button-ghost btn-sm"
          onClick={() => void load()}
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className={cx("int-panel", variant === "dialog" && "is-dialog")}>
      <div className="int-list">
        <div className="int-search">
          <Icon name="search" size={15} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search integrations"
            aria-label="Search integrations"
          />
          {search && (
            <button
              type="button"
              className="int-search-clear"
              onClick={() => setSearch("")}
              aria-label="Clear integration search"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>

        <div className="int-scope-banner">
          <Icon name={scope.kind === "account" ? "layers" : "folder"} size={14} />
          <p>
            {scope.kind === "account"
              ? "Account scope. Available to every project unless a project overrides it."
              : `Project scope. Changes apply only to ${projectName ?? "this project"}.`}
          </p>
        </div>

        {filtered.length === 0 ? (
          <p className="int-no-results">No integrations match “{search.trim()}”.</p>
        ) : (
          <ul className="int-cards">
            {filtered.map((item) => {
              const itemEntry = effective[item.id];
              const itemView = itemEntry.view;
              const active = selectedId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={cx(
                      "int-card",
                      active && "is-active",
                      itemView.state === "connected" && "is-connected",
                    )}
                    onClick={() => selectProvider(item.id)}
                    aria-pressed={active}
                  >
                    <span className="int-logo" aria-hidden="true">
                      <ProviderMark providerId={item.id} size={20} />
                    </span>
                    <span className="int-card-body">
                      <span className="int-card-top">
                        <strong>{item.name}</strong>
                        <span
                          className="int-state"
                          data-state={itemView.state}
                        >
                          <span aria-hidden="true" />
                          {statusText(itemView.state)}
                        </span>
                      </span>
                      <span className="int-card-meta">
                        {item.category}
                        {scope.kind === "project" && itemEntry.mode === "account"
                          ? " · Account"
                          : scope.kind === "project" &&
                              itemEntry.mode === "project"
                            ? " · Project override"
                            : ""}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="int-vault-note">
          <Icon name="lock" size={13} />
          <p>
            <strong>Preview vault.</strong> Secrets stay in memory for this tab
            only. They are never written to localStorage or sessionStorage and
            clear on reload. A server-side vault is required before keys persist.
          </p>
        </div>
      </div>

      <section
        className="int-config"
        aria-label={`${provider.name} configuration`}
      >
        <header className="int-config-head">
          <span className="int-logo is-lg" aria-hidden="true">
            <ProviderMark providerId={provider.id} size={24} />
          </span>
          <div className="int-config-title">
            <div className="int-config-name-row">
              <h2>{provider.name}</h2>
              <span className="int-state" data-state={state}>
                <span aria-hidden="true" />
                {statusText(state)}
              </span>
              {inherited && (
                <span className="int-mode-tag">
                  <Icon name="layers" size={11} />
                  From account
                </span>
              )}
              {isOverride && (
                <span className="int-mode-tag is-override">
                  <Icon name="folder" size={11} />
                  Project override
                </span>
              )}
            </div>
            <p className="int-config-desc">{provider.description}</p>
          </div>
        </header>

        <div className="int-config-meta">
          <span>
            <Icon name="clock" size={13} />
            {lastVerifiedAt
              ? `Last verified ${formatRelative(lastVerifiedAt)}`
              : "Not verified yet"}
          </span>
          {view?.updatedAt && (
            <span>
              <Icon name="pencil" size={12} />
              Saved {formatRelative(view.updatedAt)}
            </span>
          )}
        </div>

        {inherited && (
          <div className="int-inherit">
            <Icon name="layers" size={15} />
            <p>
              This project inherits the account connection. Save a configuration
              here to create a project-only override. The account connection stays
              unchanged.
            </p>
          </div>
        )}
        {isOverride && (
          <div className="int-inherit is-override">
            <Icon name="folder" size={15} />
            <p>
              Project override. Only {projectName ?? "this project"} uses these
              credentials. Remove the override to inherit the account connection
              again.
            </p>
          </div>
        )}

        <form
          className="int-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
          noValidate
        >
          {provider.note && <p className="int-provider-note">{provider.note}</p>}

          {visibleFields.map((field) => {
            const fieldId = `int-${provider.id}-${field.key}`;
            const savedMask = view?.maskedSecrets[field.key];
            const value = draft[field.key] ?? "";
            const isSecret = field.secret;
            const showSaved = Boolean(savedMask);
            const stale = state === "needs_key";
            return (
              <div className="form-field int-field" key={field.key}>
                <div className="int-field-head">
                  <label className="form-label" htmlFor={fieldId}>
                    {field.label}
                    {field.required && (
                      <span className="int-req" aria-hidden="true">
                        {" "}
                        *
                      </span>
                    )}
                  </label>
                  <span
                    className={cx(
                      "int-badge",
                      isSecret && "is-secret",
                    )}
                  >
                    <Icon name={isSecret ? "lock" : "globe"} size={10} />
                    {isSecret ? "Secret" : "Public"}
                  </span>
                </div>

                {field.type === "select" ? (
                  <div className="mws-select">
                    <select
                      id={fieldId}
                      value={value || field.defaultValue || ""}
                      onChange={(event) =>
                        updateDraft(field.key, event.target.value)
                      }
                      disabled={busy !== null}
                    >
                      {field.options?.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <Icon name="chevron-down" size={14} />
                  </div>
                ) : (
                  <div
                    className={cx(
                      "form-input-wrap",
                      isSecret && "int-secret-wrap",
                    )}
                  >
                    <input
                      id={fieldId}
                      className={cx(
                        "form-input",
                        isSecret && "has-action is-mono",
                      )}
                      type={
                        isSecret
                          ? visibleSecrets[field.key]
                            ? "text"
                            : "password"
                          : field.type === "url"
                            ? "url"
                            : "text"
                      }
                      inputMode={field.type === "url" ? "url" : undefined}
                      value={value}
                      placeholder={
                        isSecret && showSaved
                          ? stale
                            ? "Re-enter to restore the connection"
                            : "Saved — enter a new value to replace"
                          : field.placeholder
                      }
                      autoComplete={isSecret ? "new-password" : "off"}
                      spellCheck={false}
                      disabled={busy !== null}
                      onChange={(event) =>
                        updateDraft(field.key, event.target.value)
                      }
                      aria-describedby={
                        field.helper ? `${fieldId}-helper` : undefined
                      }
                    />
                    {isSecret && (
                      <button
                        type="button"
                        className="form-reveal"
                        onClick={() =>
                          setVisibleSecrets((current) => ({
                            ...current,
                            [field.key]: !current[field.key],
                          }))
                        }
                        aria-label={
                          visibleSecrets[field.key]
                            ? `Hide ${field.label}`
                            : `Show ${field.label}`
                        }
                        aria-pressed={Boolean(visibleSecrets[field.key])}
                        disabled={busy !== null}
                        tabIndex={-1}
                      >
                        <Icon
                          name={visibleSecrets[field.key] ? "eye-off" : "eye"}
                          size={16}
                        />
                      </button>
                    )}
                  </div>
                )}

                {showSaved && (
                  <div className={cx("int-saved", stale && "is-stale")}>
                    <Icon name="shield" size={12} />
                    <span>
                      {stale ? "Saved earlier" : "Saved"}:{" "}
                      <code>{savedMask}</code>
                    </span>
                    {canManageOwn ? (
                      <button
                        type="button"
                        className="int-saved-remove"
                        onClick={() =>
                          void handleRemoveSecret(field.key, field.label)
                        }
                        disabled={busy !== null}
                      >
                        Remove key
                      </button>
                    ) : (
                      <span className="int-saved-owner">Set on account</span>
                    )}
                  </div>
                )}

                {field.helper && (
                  <p id={`${fieldId}-helper`} className="field-helper">
                    {field.helper}
                  </p>
                )}
              </div>
            );
          })}

          {banner && (
            <div
              className={cx(
                "int-banner",
                banner.tone === "error" && "is-error",
                banner.tone === "success" && "is-success",
              )}
              role={banner.tone === "error" ? "alert" : "status"}
            >
              <Icon
                name={
                  banner.tone === "error"
                    ? "alert"
                    : banner.tone === "success"
                      ? "check"
                      : "lock"
                }
                size={14}
              />
              <span>{banner.text}</span>
            </div>
          )}

          {lastTest && (
            <div
              className={cx(
                "int-last-test",
                lastTest.ok ? "is-ok" : "is-fail",
              )}
              role="status"
            >
              <span className="mono-label">LAST TEST</span>
              <p>{lastTest.message}</p>
              <time dateTime={lastTest.at}>{formatRelative(lastTest.at)}</time>
            </div>
          )}

          <div className="int-actions">
            <button
              type="submit"
              className="button button-light btn-sm"
              disabled={busy !== null}
            >
              {busy === "saving" ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                "Save configuration"
              )}
            </button>
            <button
              type="button"
              className="button button-ghost btn-sm"
              onClick={() => void handleTest()}
              disabled={busy !== null}
            >
              {busy === "testing" ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Testing…
                </>
              ) : (
                <>
                  <Icon name="plug" size={14} />
                  Test connection
                </>
              )}
            </button>
            {(canManageOwn && view?.hasMetadata) && (
              <button
                type="button"
                className="mws-danger-link int-disconnect"
                onClick={() => void handleDisconnect()}
                disabled={busy !== null}
              >
                <Icon name="trash" size={14} />
                {busy === "disconnecting"
                  ? "Disconnecting…"
                  : isOverride
                    ? "Remove override"
                    : "Disconnect"}
              </button>
            )}
          </div>

          <p className="int-form-note">
            Testing uses the server endpoint <code>/api/integrations/test</code>{" "}
            to send one request to the provider. Credentials are not logged.
          </p>
        </form>
      </section>
    </div>
  );
}
