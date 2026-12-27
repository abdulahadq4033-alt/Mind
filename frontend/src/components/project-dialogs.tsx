"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { MiniArchitecture } from "@/components/mini-architecture";
import { Modal } from "@/components/modal";
import { cx } from "@/components/ui";
import { projectService } from "@/lib/project-service";
import {
  BLANK_TEMPLATE,
  TEMPLATES,
  buildTemplate,
  getTemplate,
  getTemplatePreview,
} from "@/lib/seed";
import type { Project, TemplateId } from "@/lib/types";

const TEMPLATE_CHOICES = [BLANK_TEMPLATE, ...TEMPLATES];

export function CreateProjectDialog({
  open,
  initialTemplate,
  userId,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialTemplate: TemplateId;
  userId: string;
  onClose: () => void;
  onCreated: (project: Project) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [templateId, setTemplateId] = useState<TemplateId>(initialTemplate);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setTemplateId(initialTemplate);
    setError("");
    setSaving(false);
  }, [open, initialTemplate]);

  const selected = getTemplate(templateId);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (name.trim().length < 2) {
      setError("Give the project a name of at least 2 characters.");
      nameRef.current?.focus();
      return;
    }
    setError("");
    setSaving(true);
    try {
      const project = await projectService.createProject(userId, {
        name,
        description,
        templateId,
      });
      onCreated(project);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not create the project. Try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="New project"
      description="Start from a blank sheet or a proven structure."
      size="lg"
      initialFocusRef={nameRef}
      footer={
        <>
          <button
            type="button"
            className="button button-ghost btn-sm"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-project-form"
            className="button button-light btn-sm"
            disabled={saving}
          >
            {saving ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Creating…
              </>
            ) : (
              <>
                Create project
                <Icon name="arrow-right" size={15} />
              </>
            )}
          </button>
        </>
      }
    >
      <form id="create-project-form" className="create-form" onSubmit={submit} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor="create-project-name">
            Project name
          </label>
          <div className={cx("form-input-wrap", error && "has-error")}>
            <input
              ref={nameRef}
              id="create-project-name"
              className="form-input"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError("");
              }}
              placeholder="e.g. Atlas"
              maxLength={48}
              disabled={saving}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "create-project-error" : undefined}
            />
          </div>
          {error && (
            <p id="create-project-error" className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="create-project-description">
            Short description <span className="form-optional">Optional</span>
          </label>
          <div className="form-input-wrap">
            <input
              id="create-project-description"
              className="form-input"
              type="text"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={selected.description}
              maxLength={140}
              disabled={saving}
            />
          </div>
        </div>

        <fieldset className="create-template-set" disabled={saving}>
          <legend className="form-label">Starting point</legend>
          <div className="create-template-grid">
            {TEMPLATE_CHOICES.map((template) => {
              const preview = getTemplatePreview(template.id);
              const active = template.id === templateId;
              return (
                <button
                  key={template.id}
                  type="button"
                  className={cx("create-template", active && "is-selected")}
                  onClick={() => setTemplateId(template.id)}
                  aria-pressed={active}
                >
                  <span className="create-template-thumb">
                    <MiniArchitecture items={preview.items} edges={preview.edges} />
                  </span>
                  <span className="create-template-copy">
                    <strong>{template.name}</strong>
                    <small>{template.blurb}</small>
                  </span>
                  <span className="create-template-check" aria-hidden="true">
                    {active && <Icon name="check" size={12} />}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <p className="create-note">
          <Icon name="lock" size={13} />
          Saved in this browser. No account data leaves this device.
        </p>
      </form>
    </Modal>
  );
}

export function RenameProjectDialog({
  project,
  userId,
  onClose,
  onRenamed,
}: {
  project: Project | null;
  userId: string;
  onClose: () => void;
  onRenamed: (project: Project) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!project) return;
    setName(project.name);
    setError("");
    setSaving(false);
  }, [project]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!project || saving) return;
    if (name.trim().length < 2) {
      setError("Use at least 2 characters.");
      return;
    }
    setSaving(true);
    try {
      const next = await projectService.saveProject(
        userId,
        { ...project, name: name.trim() },
        { activityKind: "planning" },
      );
      onRenamed(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename the project.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(project)}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Rename project"
      size="sm"
      initialFocusRef={inputRef}
      footer={
        <>
          <button
            type="button"
            className="button button-ghost btn-sm"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="rename-project-form"
            className="button button-light btn-sm"
            disabled={saving}
          >
            {saving ? "Saving…" : "Save name"}
          </button>
        </>
      }
    >
      <form id="rename-project-form" onSubmit={submit} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor="rename-project-input">
            Project name
          </label>
          <div className={cx("form-input-wrap", error && "has-error")}>
            <input
              ref={inputRef}
              id="rename-project-input"
              className="form-input"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError("");
              }}
              maxLength={48}
              disabled={saving}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "rename-project-error" : undefined}
            />
          </div>
          {error && (
            <p id="rename-project-error" className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function DeleteProjectDialog({
  project,
  userId,
  onClose,
  onDeleted,
}: {
  project: Project | null;
  userId: string;
  onClose: () => void;
  onDeleted: (project: Project) => void;
}) {
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!project) return;
    setError("");
    setDeleting(false);
  }, [project]);

  const confirm = async () => {
    if (!project || deleting) return;
    setDeleting(true);
    try {
      await projectService.deleteProject(userId, project.id);
      onDeleted(project);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not delete the project.",
      );
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={Boolean(project)}
      onClose={() => {
        if (!deleting) onClose();
      }}
      title={project ? `Delete ${project.name}?` : "Delete project?"}
      description="This removes the project, its canvas, and its activity from this browser. This cannot be undone."
      size="sm"
      initialFocusRef={cancelRef}
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            className="button button-ghost btn-sm"
            onClick={onClose}
            disabled={deleting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button-danger btn-sm"
            onClick={confirm}
            disabled={deleting}
          >
            {deleting ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Deleting…
              </>
            ) : (
              "Delete project"
            )}
          </button>
        </>
      }
    >
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}

export function templateNodeCount(templateId: TemplateId): number {
  return buildTemplate(templateId).items.length;
}
