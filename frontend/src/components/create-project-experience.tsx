"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { LocalCodeImport, RepositoryImport } from "@/components/codebase-import";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { PlanProposalView } from "@/components/plan-proposal-view";
import { PlanningStages } from "@/components/planning-stages";
import { cx } from "@/components/ui";
import {
  PLAN_STAGES,
  PlanningServiceError,
  planningService,
  type PlanStage,
  type PlanStageUpdate,
  type PlanningStatus,
} from "@/lib/planning-service";
import { projectService } from "@/lib/project-service";
import { BLANK_TEMPLATE, TEMPLATES } from "@/lib/seed";
import {
  validateProposal,
  type PlanningProposal,
} from "@/lib/workspaces";
import type { Project, TemplateId } from "@/lib/types";

type Step =
  | "choose"
  | "import-code"
  | "import-repo"
  | "scratch"
  | "ai"
  | "planning"
  | "proposal";

const CATEGORIES = [
  "Portfolio",
  "E-commerce",
  "SaaS",
  "AI / ML",
  "Internal tool",
  "Mobile app",
  "Other",
];

const EXAMPLES: Array<{ label: string; text: string }> = [
  {
    label: "Portfolio",
    text: "A portfolio website for my photography studio that shows selected work in a clean grid and lets clients send an enquiry.",
  },
  {
    label: "Healthcare RAG",
    text: "A healthcare RAG assistant for clinicians that answers questions from approved clinical guidelines and cites every source. We need audit logs and role-based access.",
  },
  {
    label: "Realtime whiteboard",
    text: "A realtime collaborative whiteboard where a remote team can draw shapes, add sticky notes, and see live cursors on shared boards.",
  },
];

const TEMPLATE_CHOICES = [BLANK_TEMPLATE, ...TEMPLATES];

function initialStages(): PlanStage[] {
  return PLAN_STAGES.map((stage) => ({
    id: stage.id,
    label: stage.label,
    detail: "",
    status: "pending",
  }));
}

function stageCopy(step: Step): { title: string; description: string } {
  switch (step) {
    case "choose":
      return {
        title: "Bring your codebase",
        description: "Import a project, understand its architecture, and let Mind help you design what comes next.",
      };
    case "import-code":
      return {
        title: "Import my code",
        description: "Start from an existing codebase on this computer.",
      };
    case "import-repo":
      return {
        title: "Import an open-source repository",
        description: "Analyze a public GitHub repository and choose what to import.",
      };
    case "scratch":
      return {
        title: "Start from scratch",
        description: "Name the project and open a workspace. Nothing here is required except the name.",
      };
    case "ai":
      return {
        title: "Create a new project",
        description: "Describe the system in your own words. Mind proposes workspaces and an architecture you can edit.",
      };
    case "planning":
      return {
        title: "Planning your architecture",
        description: "Mind is reading your idea, checking real sources, and building a proposal. No files are created yet.",
      };
    case "proposal":
      return {
        title: "Review your workspace plan",
        description: "Edit anything, refine it in your own words, then create the workspace.",
      };
  }
}

export function CreateProjectExperience({
  open,
  initialTemplate,
  userId,
  onClose,
  onCreated,
  onApprove,
}: {
  open: boolean;
  initialTemplate: TemplateId;
  userId: string;
  onClose: () => void;
  onCreated: (project: Project) => void;
  onApprove: (proposal: PlanningProposal) => void;
}) {
  const [step, setStep] = useState<Step>("choose");
  const [status, setStatus] = useState<PlanningStatus | null>(null);

  const [scratchName, setScratchName] = useState("");
  const [scratchDescription, setScratchDescription] = useState("");
  const [scratchCategory, setScratchCategory] = useState("");
  const [scratchTemplate, setScratchTemplate] = useState<TemplateId>("blank");
  const [scratchError, setScratchError] = useState("");
  const [scratchSaving, setScratchSaving] = useState(false);
  const scratchNameRef = useRef<HTMLInputElement>(null);

  const [aiName, setAiName] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const aiPromptRef = useRef<HTMLTextAreaElement>(null);
  const [aiError, setAiError] = useState("");
  const [stages, setStages] = useState<PlanStage[]>(initialStages);
  const [planError, setPlanError] = useState("");
  const [proposal, setProposal] = useState<PlanningProposal | null>(null);
  const [approveError, setApproveError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setStep(initialTemplate === "blank" ? "choose" : "scratch");
    setScratchName("");
    setScratchDescription("");
    setScratchCategory("");
    setScratchTemplate(initialTemplate);
    setScratchError("");
    setScratchSaving(false);
    setAiName("");
    setAiPrompt("");
    setAiError("");
    setStages(initialStages());
    setPlanError("");
    setProposal(null);
    setApproveError("");
    let active = true;
    void planningService.status().then((result) => {
      if (active) setStatus(result);
    });
    return () => {
      active = false;
    };
  }, [open, initialTemplate]);

  useEffect(() => {
    if (!open) return;
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [open]);

  const applyStage = (update: PlanStageUpdate) => {
    setStages((previous) =>
      previous.map((stage) => {
        if (stage.id !== update.stage) return stage;
        return {
          ...stage,
          label: update.label ?? stage.label,
          status: update.status === "start" ? "active" : "done",
          detail: update.status === "done" ? update.detail ?? "" : "",
        };
      }),
    );
  };

  const runPlanning = async (prompt: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStep("planning");
    setStages(initialStages());
    setPlanError("");
    setProposal(null);
    setApproveError("");
    try {
      const result = await planningService.createPlan(
        { prompt, name: aiName.trim() || undefined },
        applyStage,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setProposal(result);
      setStep("proposal");
    } catch (cause) {
      if (controller.signal.aborted) return;
      setPlanError(
        cause instanceof Error
          ? cause.message
          : "Planning failed. Check the connection and try again.",
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancelPlanning = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStep("ai");
  };

  const handleClose = () => {
    if (step === "planning") {
      cancelPlanning();
      return;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    onClose();
  };

  const submitScratch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (scratchSaving) return;
    if (scratchName.trim().length < 2) {
      setScratchError("Give the project a name of at least 2 characters.");
      scratchNameRef.current?.focus();
      return;
    }
    setScratchError("");
    setScratchSaving(true);
    try {
      const project = await projectService.createProject(userId, {
        name: scratchName,
        description: scratchDescription,
        templateId: scratchTemplate,
        ...(scratchCategory ? { category: scratchCategory } : {}),
      });
      onCreated(project);
    } catch (cause) {
      setScratchError(
        cause instanceof Error
          ? cause.message
          : "Could not create the project. Try again.",
      );
    } finally {
      setScratchSaving(false);
    }
  };

  const submitAi = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = aiPrompt.trim();
    if (prompt.length < 8) {
      setAiError("Describe your idea in at least 8 characters.");
      return;
    }
    setAiError("");
    void runPlanning(prompt);
  };

  const refineProposal = async (prompt: string) => {
    if (!proposal) {
      throw new PlanningServiceError("There is no proposal to refine.");
    }
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      return await planningService.refinePlan(proposal, prompt, undefined, controller.signal);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const replanWithAnswers = (answers: string) => {
    const base = aiPrompt.trim() || proposal?.understanding.summary || "";
    void runPlanning(`${base}\n\nAdditional details: ${answers}`);
  };

  const approveProposal = () => {
    if (!proposal) return;
    const checked = validateProposal(proposal);
    if (!checked.ok) {
      setApproveError(checked.errors[0] ?? "The plan is not valid. Check the highlighted fields.");
      return;
    }
    if (checked.value.name.trim().length < 2) {
      setApproveError("Give the project a name of at least 2 characters.");
      return;
    }
    setApproveError("");
    onApprove({ ...checked.value, name: checked.value.name.trim() });
  };

  const copy = stageCopy(step);

  const footer =
    step === "choose" ? (
      <button type="button" className="button button-ghost btn-sm" onClick={handleClose}>
        Cancel
      </button>
    ) : step === "import-code" || step === "import-repo" ? (
      <button type="button" className="button button-ghost btn-sm" onClick={() => setStep("choose")}>
        Back to options
      </button>
    ) : step === "scratch" ? (
      <>
        <button
          type="button"
          className="button button-ghost btn-sm"
          onClick={() => setStep("choose")}
          disabled={scratchSaving}
        >
          Back
        </button>
        <button
          type="submit"
          form="scratch-project-form"
          className="button button-light btn-sm"
          disabled={scratchSaving}
        >
          {scratchSaving ? (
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
    ) : step === "ai" ? (
      <>
        <button
          type="button"
          className="button button-ghost btn-sm"
          onClick={() => setStep("choose")}
        >
          Back
        </button>
        <button
          type="submit"
          form="ai-plan-form"
          className="button button-light btn-sm"
          disabled={aiPrompt.trim().length < 8}
        >
          Plan my architecture →
        </button>
      </>
    ) : step === "planning" ? (
      <button type="button" className="button button-ghost btn-sm" onClick={cancelPlanning}>
        Cancel
      </button>
    ) : (
      <>
        <button
          type="button"
          className="button button-ghost btn-sm"
          onClick={() => setStep("ai")}
        >
          Back
        </button>
        <button type="button" className="button button-light btn-sm" onClick={approveProposal}>
          Create My Workspace →
        </button>
      </>
    );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={copy.title}
      description={copy.description}
      size={step === "proposal" ? "xl" : step === "import-code" || step === "import-repo" ? "lg" : "lg"}
      initialFocusRef={step === "scratch" ? scratchNameRef : step === "ai" ? aiPromptRef : undefined}
      footer={footer}
    >
      {step === "choose" && (
        <div className="create-choice">
          <button type="button" className="create-option is-import" onClick={() => setStep("import-code")}>
            <span className="create-option-ico" aria-hidden="true">
              <Icon name="folder" size={20} />
            </span>
            <span className="create-option-copy">
              <span className="mono-label">OPTION A · IMPORT</span>
              <strong>Import my code</strong>
              <span>Upload a ZIP archive or select a local project folder. Mind detects the languages, frameworks, structure, and components before you approve the graph.</span>
            </span>
            <Icon name="arrow-right" size={16} className="create-option-arrow" />
          </button>
          <button type="button" className="create-option is-import" onClick={() => setStep("import-repo")}>
            <span className="create-option-ico" aria-hidden="true">
              <Icon name="source" size={20} />
            </span>
            <span className="create-option-copy">
              <span className="mono-label">OPTION B · OPEN SOURCE</span>
              <strong>Import an open-source repository</strong>
              <span>Enter a GitHub repository URL. Mind identifies the repository, checks its license, and lets you select the parts to import.</span>
            </span>
            <Icon name="arrow-right" size={16} className="create-option-arrow" />
          </button>
          <button type="button" className="create-option is-ai" onClick={() => setStep("ai")}>
            <span className="create-option-ico" aria-hidden="true">
              <Icon name="spark" size={20} />
            </span>
            <span className="create-option-copy">
              <span className="mono-label">OPTION C · NEW PROJECT</span>
              <strong>Create a new project</strong>
              <span>Describe the system you want. Mind proposes an architecture, technology stack, components, and initial tasks that you review before creation.</span>
            </span>
            <Icon name="arrow-right" size={16} className="create-option-arrow" />
          </button>
          {initialTemplate !== "blank" && (
            <button type="button" className="create-option" onClick={() => setStep("scratch")}>
              <span className="create-option-ico" aria-hidden="true">
                <Icon name="layers" size={20} />
              </span>
              <span className="create-option-copy">
                <strong>Use the selected template</strong>
                <span>Start from a template workspace instead of importing code or planning with Mind.</span>
              </span>
              <Icon name="arrow-right" size={16} className="create-option-arrow" />
            </button>
          )}
          <p className="create-engine-line">
            <span className="status-square" aria-hidden="true" />
            {status ? `Planner: ${status.label}.` : "Reading planner status…"}{" "}
            {status?.mode === "local"
              ? "No language model is connected, so Mind uses its local rule-based planner and says so clearly."
              : status?.note}
          </p>
        </div>
      )}

      {step === "import-code" && (
        <LocalCodeImport userId={userId} onCreated={onCreated} />
      )}

      {step === "import-repo" && (
        <RepositoryImport userId={userId} onCreated={onCreated} />
      )}

      {step === "scratch" && (
        <form id="scratch-project-form" className="create-form" onSubmit={submitScratch} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="create-project-name">
              Project name
            </label>
            <div className={cx("form-input-wrap", scratchError && "has-error")}>
              <input
                ref={scratchNameRef}
                id="create-project-name"
                className="form-input"
                type="text"
                value={scratchName}
                onChange={(event) => {
                  setScratchName(event.target.value);
                  if (scratchError) setScratchError("");
                }}
                placeholder="e.g. Atlas"
                maxLength={48}
                disabled={scratchSaving}
                aria-invalid={scratchError ? true : undefined}
                aria-describedby={scratchError ? "create-project-error" : undefined}
              />
            </div>
            {scratchError && (
              <p id="create-project-error" className="field-error" role="alert">
                {scratchError}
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
                value={scratchDescription}
                onChange={(event) => setScratchDescription(event.target.value)}
                placeholder="What is this project about?"
                maxLength={140}
                disabled={scratchSaving}
              />
            </div>
          </div>

          <div className="create-row">
            <div className="form-field">
              <label className="form-label" htmlFor="create-project-category">
                Category <span className="form-optional">Optional</span>
              </label>
              <div className="mws-select">
                <select
                  id="create-project-category"
                  value={scratchCategory}
                  disabled={scratchSaving}
                  onChange={(event) => setScratchCategory(event.target.value)}
                >
                  <option value="">No category</option>
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" size={14} />
              </div>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="create-project-start">
                Starting point <span className="form-optional">Optional</span>
              </label>
              <div className="mws-select">
                <select
                  id="create-project-start"
                  value={scratchTemplate}
                  disabled={scratchSaving}
                  onChange={(event) => setScratchTemplate(event.target.value as TemplateId)}
                >
                  {TEMPLATE_CHOICES.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.id === "blank" ? "Blank workspace" : template.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" size={14} />
              </div>
            </div>
          </div>
          <p className="create-note">
            <Icon name="lock" size={13} />
            {scratchTemplate === "blank"
              ? "Blank workspace: no components, tables, or endpoints are added for you. Saved in this browser."
              : "The template adds starting components you can edit or remove. Saved in this browser."}
          </p>
        </form>
      )}

      {step === "ai" && (
        <form id="ai-plan-form" className="create-form create-ai" onSubmit={submitAi} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="ai-project-name">
              Project name <span className="form-optional">Optional</span>
            </label>
            <div className="form-input-wrap">
              <input
                id="ai-project-name"
                className="form-input"
                type="text"
                value={aiName}
                onChange={(event) => setAiName(event.target.value)}
                placeholder="Mind suggests one from your description"
                maxLength={48}
              />
            </div>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="ai-project-prompt">
              Describe what you want to build
            </label>
            <textarea
              ref={aiPromptRef}
              id="ai-project-prompt"
              className={cx("form-textarea create-ai-input", aiError && "has-error")}
              rows={8}
              value={aiPrompt}
              maxLength={4000}
              placeholder="Describe the people who will use it, what it must do, what data it keeps, and any tools you already use. For example: “A healthcare RAG assistant for clinicians that answers questions from approved clinical guidelines and cites every source…”"
              onChange={(event) => {
                setAiPrompt(event.target.value);
                if (aiError) setAiError("");
              }}
              disabled={false}
              aria-invalid={aiError ? true : undefined}
            />
            <div className="create-ai-meta">
              {aiError ? (
                <span className="field-error" role="alert">
                  {aiError}
                </span>
              ) : (
                <span>Write in full sentences. More detail gives a closer plan.</span>
              )}
              <span>{aiPrompt.length} / 4000</span>
            </div>
          </div>
          <div className="create-examples">
            <span className="mono-label">EXAMPLES</span>
            <div className="create-example-list">
              {EXAMPLES.map((example) => (
                <button
                  key={example.label}
                  type="button"
                  className="create-example"
                  onClick={() => {
                    setAiPrompt(example.text);
                    setAiError("");
                  }}
                >
                  {example.label}
                </button>
              ))}
            </div>
          </div>
          <p className="create-engine-line">
            <span className="status-square" aria-hidden="true" />
            {status
              ? `${status.label}. ${status.note} Research: ${status.research}.`
              : "Checking the planner…"}
          </p>
        </form>
      )}

      {step === "planning" && (
        <div className="plan-stages-wrap">
          <PlanningStages stages={stages} />
          {planError ? (
            <div className="plan-error" role="alert">
              <p>
                <Icon name="alert" size={14} />
                {planError}
              </p>
              <div className="plan-error-actions">
                <button
                  type="button"
                  className="button button-light btn-sm"
                  onClick={() => void runPlanning(aiPrompt.trim())}
                >
                  Try again
                </button>
                <button
                  type="button"
                  className="button button-ghost btn-sm"
                  onClick={() => setStep("ai")}
                >
                  Edit description
                </button>
              </div>
            </div>
          ) : (
            <p className="plan-progress-note">
              Work happens on the server. Your project is only created after you approve the proposal.
            </p>
          )}
        </div>
      )}

      {step === "proposal" && proposal && (
        <PlanProposalView
          proposal={proposal}
          onChange={setProposal}
          onRefine={refineProposal}
          onReplan={replanWithAnswers}
          error={approveError}
        />
      )}
    </Modal>
  );
}
