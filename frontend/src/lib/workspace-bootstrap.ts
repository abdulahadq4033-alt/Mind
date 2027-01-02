import { projectService } from "@/lib/project-service";
import { deriveSchema } from "@/lib/schema";
import {
  buildPlanFromProposal,
  validateProposal,
  type PlanningProposal,
  type ProjectPlanning,
} from "@/lib/workspaces";
import type { Project } from "@/lib/types";

export type SetupStageId = "validate" | "create" | "configure" | "views" | "ready";

/**
 * Creates a real project from an approved proposal. Each stage awaits real
 * work. If a later stage fails, the partial project is removed so a retry
 * does not leave duplicates.
 */
export async function bootstrapAiWorkspace(
  userId: string,
  proposal: PlanningProposal,
  onStage: (stage: SetupStageId) => void,
): Promise<Project> {
  onStage("validate");
  const checked = validateProposal(proposal);
  if (!checked.ok) {
    throw new Error(
      `The workspace plan is not valid: ${checked.errors[0] ?? "unknown error"}`,
    );
  }
  const clean = checked.value;

  onStage("create");
  let created: Project | null = null;
  try {
    created = await projectService.createProject(userId, {
      name: clean.name,
      description: clean.description,
      templateId: "blank",
      category: clean.category,
    });

    onStage("configure");
    const plan = buildPlanFromProposal(clean);
    const schema = deriveSchema(plan);
    const now = new Date().toISOString();
    const planning: ProjectPlanning = {
      category: clean.category,
      source: "ai",
      proposalId: clean.id,
      engine: clean.engine,
      research: clean.research,
      understanding: clean.understanding,
      technologies: clean.technologies,
      dependencies: clean.dependencies,
      architectureSummary: clean.architecture.summary,
      approvedAt: now,
      changeLog: ["Workspace created from an approved Mind proposal."],
      ...(clean.plan ? { plan: clean.plan } : {}),
    };
    const saved = await projectService.saveProject(
      userId,
      {
        ...created,
        name: clean.name,
        description: clean.description || created.description,
        status: "Active",
        templateId: "blank",
        category: clean.category,
        items: clean.architecture.nodes,
        edges: clean.architecture.edges,
        plan,
        schema,
        workspaces: clean.workspaces,
        planning,
        viewport: undefined,
        schemaViewport: undefined,
      },
      { activityKind: "planning" },
    );

    onStage("views");
    const loaded = await projectService.getProject(userId, saved.id);
    if (
      !loaded ||
      !loaded.workspaces ||
      loaded.workspaces.length !== clean.workspaces.length
    ) {
      throw new Error("The workspace was saved but could not be opened. Try again.");
    }

    onStage("ready");
    return loaded;
  } catch (cause) {
    if (created) {
      try {
        await projectService.deleteProject(userId, created.id);
      } catch {
        /* Best-effort cleanup. */
      }
    }
    throw cause;
  }
}
