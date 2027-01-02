"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { IntegrationsPanel } from "@/components/integrations-panel";
import { Modal } from "@/components/modal";
import { cx } from "@/components/ui";
import type { Project, ProjectStatus } from "@/lib/types";

export function ShareDialog({
  open,
  projectName,
  onClose,
}: {
  open: boolean;
  projectName: string;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(window.location.href);
    setCopyState("idle");
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share project"
      description={projectName}
      size="sm"
      initialFocusRef={linkRef}
      footer={
        <button type="button" className="button button-ghost btn-sm" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="mws-share">
        <label className="form-label" htmlFor="mws-share-link">
          Workspace link
        </label>
        <div className="mws-share-row">
          <input
            ref={linkRef}
            id="mws-share-link"
            className="form-input"
            type="text"
            readOnly
            value={url}
            onFocus={(event) => event.target.select()}
          />
          <button
            type="button"
            className="button button-light btn-sm mws-share-copy"
            onClick={copy}
          >
            <Icon name={copyState === "copied" ? "check" : "copy"} size={14} />
            {copyState === "copied" ? "Copied" : "Copy link"}
          </button>
        </div>
        {copyState === "error" && (
          <p className="field-error" role="alert">
            Clipboard is blocked. Select the link and copy it.
          </p>
        )}
        <div className="mws-share-note">
          <Icon name="lock" size={14} />
          <p>
            Team access is not configured in this preview. This link opens the
            project only on this device.
          </p>
        </div>
      </div>
    </Modal>
  );
}

export function WorkspaceSettingsDialog({
  open,
  project,
  onClose,
  onSave,
  onRequestDelete,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onSave: (patch: {
    name: string;
    description: string;
    status: ProjectStatus;
  }) => void;
  onRequestDelete: () => void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"general" | "integrations">("general");
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setDescription(project.description);
    setStatus(project.status);
    setError("");
    setTab("general");
  }, [open, project]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setError("Use at least 2 characters.");
      nameRef.current?.focus();
      return;
    }
    onSave({
      name: name.trim(),
      description: description.trim(),
      status,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Project settings"
      description={
        tab === "integrations"
          ? "Service connections for this project."
          : "Name, description, and status."
      }
      size={tab === "integrations" ? "lg" : "md"}
      initialFocusRef={tab === "general" ? nameRef : undefined}
      footer={
        tab === "integrations" ? (
          <div className="mws-settings-foot">
            <button
              type="button"
              className="button button-ghost btn-sm"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        ) : (
          <div className="mws-settings-foot">
            <button
              type="button"
              className="mws-danger-link"
              onClick={onRequestDelete}
            >
              <Icon name="trash" size={14} />
              Delete project
            </button>
            <div className="mws-settings-foot-actions">
              <button
                type="button"
                className="button button-ghost btn-sm"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="mws-settings-form"
                className="button button-light btn-sm"
              >
                Save changes
              </button>
            </div>
          </div>
        )
      }
    >
      <div
        className="mws-settings-tabs"
        role="tablist"
        aria-label="Project settings sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "general"}
          className={cx("mws-settings-tab", tab === "general" && "is-active")}
          onClick={() => setTab("general")}
        >
          General
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "integrations"}
          className={cx(
            "mws-settings-tab",
            tab === "integrations" && "is-active",
          )}
          onClick={() => setTab("integrations")}
        >
          Integrations
        </button>
      </div>
      {tab === "integrations" ? (
        <div className="mws-settings-int">
          <IntegrationsPanel
            scopeKind="project"
            projectId={project.id}
            projectName={project.name}
            variant="dialog"
          />
        </div>
      ) : (
      <form id="mws-settings-form" className="mws-settings-form" onSubmit={submit} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor="mws-settings-name">
            Project name
          </label>
          <div className={cx("form-input-wrap", error && "has-error")}>
            <input
              ref={nameRef}
              id="mws-settings-name"
              className="form-input"
              type="text"
              value={name}
              maxLength={48}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError("");
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "mws-settings-error" : undefined}
            />
          </div>
          {error && (
            <p id="mws-settings-error" className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="mws-settings-description">
            Short description
          </label>
          <div className="form-input-wrap">
            <input
              id="mws-settings-description"
              className="form-input"
              type="text"
              value={description}
              maxLength={140}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="mws-settings-status">
            Status
          </label>
          <div className="mws-select">
            <select
              id="mws-settings-status"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as ProjectStatus)
              }
            >
              {(["Active", "Planning", "Review", "Archived"] as ProjectStatus[]).map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </select>
            <Icon name="chevron-down" size={14} />
          </div>
        </div>
      </form>
      )}
    </Modal>
  );
}

