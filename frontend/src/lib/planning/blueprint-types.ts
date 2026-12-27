import type { EndpointSpec, NodeType, TableSpec } from "@/lib/types";
import type {
  CrossWorkspaceDependency,
  TechnologyChoice,
  WorkspaceDefinition,
  WorkspaceSection,
  WorkspaceType,
} from "@/lib/workspaces";

export type NodeSeed = {
  id: string;
  type: NodeType;
  name: string;
  description: string;
  properties: Array<[string, string]>;
};

export type WorkspaceSeed = {
  type: WorkspaceType;
  name: string;
  description: string;
  components: string[];
  dependencies?: WorkspaceType[];
  relationships?: string[];
  facts?: Array<[string, string]>;
  sections?: Array<{ title: string; body?: string; items?: string[] }>;
  services?: Array<[string, string, string]>;
  tasks?: string[];
  configuration?: Array<[string, string]>;
};

export type Blueprint = {
  id: string;
  label: string;
  defaultName: string;
  keywords: RegExp[];
  requires?: RegExp;
  pitch: string;
  core: string[];
  technologies: TechnologyChoice[];
  nodes: NodeSeed[];
  edges: Array<[string, string, string?]>;
  tables: TableSpec[];
  endpoints: EndpointSpec[];
  workspaceSeeds: WorkspaceSeed[];
  researchQueries: string[];
  docsTech: string[];
  security: string[];
  nonFunctional: string[];
  scalability: string[];
  followUps: Array<{ missing: RegExp; question: string }>;
};

export function nodeSeed(
  id: string,
  type: NodeType,
  name: string,
  description: string,
  properties: Array<[string, string]> = [],
): NodeSeed {
  return { id, type, name, description, properties };
}

export function archSeed(
  description: string,
  components: string[],
  relationships: string[],
): WorkspaceSeed {
  return {
    type: "architecture",
    name: "Architecture",
    description,
    components,
    relationships,
    facts: [["Source of truth", "This canvas and the workspace definitions in this plan"]],
    sections: [
      {
        title: "How the system fits together",
        body: description,
        items: relationships,
      },
    ],
    tasks: [
      "Review component boundaries with your team",
      "Mark decisions that still need validation",
    ],
  };
}

export function docsSeed(
  brief: string,
  decisions: string[],
  questions: string[],
): WorkspaceSeed {
  return {
    type: "documentation",
    name: "Documentation",
    description:
      "The system brief, key decisions, and open questions for this project.",
    components: ["System brief", "Key decisions", "Open questions"],
    facts: [["Purpose", "Keep the reasoning next to the architecture"]],
    sections: [
      { title: "System brief", body: brief },
      {
        title: "Key decisions",
        body: "Choices made in this plan and why they fit.",
        items: decisions,
      },
      {
        title: "Open questions",
        body: "Questions to answer before or during the build.",
        items: questions,
      },
    ],
    tasks: [
      "Replace placeholders with decisions from your team",
      "Update this workspace when the architecture changes",
    ],
  };
}

export function buildWorkspaces(seeds: WorkspaceSeed[]): WorkspaceDefinition[] {
  const idByType = new Map<WorkspaceType, string>();
  const used = new Set<string>();
  const listed = seeds.map((seed) => {
    let id: string = seed.type;
    let n = 2;
    while (used.has(id)) {
      id = `${seed.type}-${n}`;
      n += 1;
    }
    used.add(id);
    if (!idByType.has(seed.type)) idByType.set(seed.type, id);
    return { seed, id };
  });

  return listed.map(({ seed, id }) => {
    const sectionIds = new Set<string>();
    const sections: WorkspaceSection[] = (seed.sections ?? []).map((section, i) => {
      const base = section.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || `section-${i + 1}`;
      let sectionId = base.slice(0, 40);
      let n = 2;
      while (sectionIds.has(sectionId)) {
        sectionId = `${base.slice(0, 36)}-${n}`;
        n += 1;
      }
      sectionIds.add(sectionId);
      return {
        id: sectionId,
        title: section.title,
        body: section.body ?? "",
        items: section.items ?? [],
      };
    });
    return {
      id,
      name: seed.name,
      type: seed.type,
      description: seed.description,
      initialData: {
        facts: (seed.facts ?? []).map(([key, value]) => ({ key, value })),
        sections,
        services: (seed.services ?? []).map(([name, purpose, technology]) => ({
          name,
          purpose,
          technology,
        })),
        tasks: seed.tasks ?? [],
      },
      requiredComponents: seed.components,
      dependencies: (seed.dependencies ?? [])
        .map((type) => idByType.get(type))
        .filter((dep): dep is string => Boolean(dep)),
      relationships: seed.relationships ?? [],
      configuration: (seed.configuration ?? []).map(([key, value]) => ({ key, value })),
    };
  });
}

export function dependencyList(
  workspaces: WorkspaceDefinition[],
): CrossWorkspaceDependency[] {
  const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  const list: CrossWorkspaceDependency[] = [];
  for (const workspace of workspaces) {
    for (const dep of workspace.dependencies) {
      const target = byId.get(dep);
      if (!target) continue;
      list.push({
        from: workspace.id,
        to: target.id,
        note: `${workspace.name} relies on ${target.name}.`,
      });
    }
  }
  return list;
}
