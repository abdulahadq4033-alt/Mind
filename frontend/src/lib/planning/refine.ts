import type { CanvasNode } from "@/lib/types";
import type { PlanningProposal, WorkspaceDefinition, WorkspaceType } from "@/lib/workspaces";
import { slugify } from "@/lib/workspaces";
import { modelConfig } from "@/lib/planning/engine";
import { titleCase } from "@/lib/planning/blueprints";
import {
  EXTRA_NODES,
  EXTRA_WORKSPACES,
  inferWorkspaceType,
} from "@/lib/planning/workspace-templates";

function sentenceCase(value: string): string {
  const clean = value.replace(/\s+/g, " ").trim().replace(/^[,.;:-\s]+/, "");
  if (!clean) return "";
  const text = clean.charAt(0).toUpperCase() + clean.slice(1);
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function findWorkspace(
  workspaces: WorkspaceDefinition[],
  query: string,
): WorkspaceDefinition | undefined {
  const value = query.trim().toLowerCase().replace(/\s+workspace$/, "");
  if (!value) return undefined;
  const slug = slugify(value);
  return (
    workspaces.find((workspace) => workspace.id === slug) ??
    workspaces.find((workspace) => workspace.name.toLowerCase() === value) ??
    workspaces.find((workspace) => workspace.type === value) ??
    workspaces.find(
      (workspace) =>
        workspace.name.toLowerCase().includes(value) ||
        value.includes(workspace.name.toLowerCase()),
    )
  );
}

function buildAddedWorkspace(
  id: string,
  name: string,
  type: WorkspaceType,
  detail: string,
): WorkspaceDefinition {
  const template = EXTRA_WORKSPACES[type];
  const description = detail ? sentenceCase(detail) : template.description;
  const sections = template.sections.map((section, index) => ({
    id: slugify(section.title, `section-${index + 1}`),
    title: section.title,
    body: section.body,
    items: section.items ?? [],
  }));
  if (detail) {
    sections.unshift({
      id: "requested-focus",
      title: "Requested focus",
      body: sentenceCase(detail),
      items: [],
    });
  }
  return {
    id,
    name,
    type,
    description,
    initialData: {
      facts: template.facts.map(([key, value]) => ({ key, value })),
      sections,
      services: template.services.map(([serviceName, purpose, technology]) => ({
        name: serviceName,
        purpose,
        technology,
      })),
      tasks: [...template.tasks],
    },
    requiredComponents: [...template.components],
    dependencies: [],
    relationships: [],
    configuration: [],
  };
}

function pickSourceNode(
  nodes: CanvasNode[],
  target: WorkspaceDefinition | undefined,
): CanvasNode | undefined {
  if (target) {
    const names = target.requiredComponents.map((name) => name.toLowerCase());
    const match = nodes.find((node) => {
      const nodeName = node.name.toLowerCase();
      return names.some(
        (name) => nodeName.includes(name) || name.includes(nodeName),
      );
    });
    if (match) return match;
    const own = nodes.find((node) => node.id === `ws-${target.id}`);
    if (own) return own;
  }
  return (
    nodes.find((node) => node.type === "backend") ??
    nodes.find((node) => node.type === "infra") ??
    nodes[0]
  );
}

export function refineProposalLocal(
  previous: PlanningProposal,
  prompt: string,
): { proposal: PlanningProposal; note: string; addedWorkspaceId?: string } {
  const next: PlanningProposal = structuredClone(previous);
  const changes: string[] = [];
  let addedWorkspaceId: string | undefined;
  const sentences = prompt
    .trim()
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  for (const sentence of sentences) {
    const addMatches = [
      ...sentence.matchAll(
        /\b(?:add|create|include|introduce)\s+(?:a|an|the)?\s*([a-z][a-z0-9 &/-]{1,34}?)\s+workspace\b(?:\s*(?:that|which|to|for|called|named|covering|with)\s+([^.;]+))?/gi,
      ),
    ];
    if (addMatches.length > 0) {
      for (const match of addMatches) {
        const rawName = match[1].trim().replace(/\s+/g, " ");
        const rest = (match[2] ?? "").trim();
        const connectMatch = rest.match(
          /\b(?:and\s+)?connect(?:s|ed|ing)?\s+(?:it|them|this workspace)?\s*(?:to|with)\s+([a-z][\w &/-]{1,40})/i,
        );
        const detail = rest
          .replace(/\b(?:and\s+)?connect(?:s|ed|ing)?[\s\S]*$/i, "")
          .replace(/^(?:that|which|to|for|covering|with)\s+/i, "")
          .trim();
        const type = inferWorkspaceType(`${rawName} ${rest}`);
        const workspaceName = titleCase(rawName);
        const base = slugify(rawName);
        let id = base;
        let n = 2;
        const used = new Set(next.workspaces.map((workspace) => workspace.id));
        while (used.has(id)) {
          id = `${base}-${n}`;
          n += 1;
        }
        const def = buildAddedWorkspace(id, workspaceName, type, detail);
        next.workspaces.push(def);
        if (!addedWorkspaceId) addedWorkspaceId = id;
        changes.push(`Added the ${workspaceName} workspace.`);

        if (type === "architecture") continue;
        const template = EXTRA_NODES[type];
        const nodeId = `ws-${id}`;
        const nodes = next.architecture.nodes;
        if (!nodes.some((node) => node.id === nodeId)) {
          const maxX = nodes.reduce((max, node) => Math.max(max, node.x), 0);
          nodes.push({
            id: nodeId,
            kind: "node",
            type: template.type,
            name: template.name,
            description: template.description,
            x: maxX + 280,
            y: 48 + (nodes.length % 3) * 150,
            properties: template.properties.map(([key, value]) => ({ key, value })),
            config: [],
          });
        }

        let target: WorkspaceDefinition | undefined;
        if (connectMatch) {
          target = findWorkspace(
            next.workspaces.filter((workspace) => workspace.id !== id),
            connectMatch[1],
          );
          if (!target) {
            changes.push(`I could not find a workspace called “${connectMatch[1].trim()}” to connect to.`);
          }
        }
        if (!target) {
          target = next.workspaces.find(
            (workspace) =>
              workspace.id !== id &&
              (workspace.type === "infrastructure" || workspace.type === "apis"),
          );
        }
        if (target) {
          if (!def.dependencies.includes(target.id)) def.dependencies.push(target.id);
          const relation = `Connected to ${target.name}`;
          if (!def.relationships.includes(relation)) def.relationships.push(relation);
          const source = pickSourceNode(nodes, target);
          if (source && source.id !== nodeId) {
            const edgeId = `${source.id}-${nodeId}`;
            if (!next.architecture.edges.some((edge) => edge.id === edgeId)) {
              next.architecture.edges.push({
                id: edgeId,
                from: source.id,
                to: nodeId,
                label: "telemetry",
              });
            }
          }
          if (!next.dependencies.some((dep) => dep.from === id && dep.to === target!.id)) {
            next.dependencies.push({
              from: id,
              to: target.id,
              note: `${workspaceName} connects to ${target.name}.`,
            });
          }
          changes.push(`Connected ${workspaceName} to ${target.name}.`);
        }
      }
      continue;
    }

    const removeMatch = sentence.match(
      /\b(?:remove|delete|drop)\s+(?:the\s+)?([a-z][\w &/-]{1,40}?)(?:\s+workspace)?\b/i,
    );
    if (removeMatch) {
      const target = findWorkspace(next.workspaces, removeMatch[1]);
      if (!target) {
        changes.push(`No workspace matched “${removeMatch[1].trim()}”.`);
      } else if (target.type === "architecture") {
        changes.push("The Architecture workspace is required and was kept.");
      } else {
        next.workspaces = next.workspaces.filter((workspace) => workspace.id !== target.id);
        for (const workspace of next.workspaces) {
          workspace.dependencies = workspace.dependencies.filter((dep) => dep !== target.id);
          workspace.relationships = workspace.relationships.filter(
            (relation) => !relation.toLowerCase().includes(target.name.toLowerCase()),
          );
        }
        next.dependencies = next.dependencies.filter(
          (dep) => dep.from !== target.id && dep.to !== target.id,
        );
        const nodeId = `ws-${target.id}`;
        if (next.architecture.nodes.some((node) => node.id === nodeId)) {
          next.architecture.nodes = next.architecture.nodes.filter((node) => node.id !== nodeId);
          next.architecture.edges = next.architecture.edges.filter(
            (edge) => edge.from !== nodeId && edge.to !== nodeId,
          );
        }
        changes.push(`Removed the ${target.name} workspace.`);
      }
      continue;
    }

    const renameMatch = sentence.match(
      /\brename\s+(?:the\s+)?([a-z][\w &/-]{1,40}?)(?:\s+workspace)?\s+to\s+([a-z][\w &/@-]{1,40})/i,
    );
    if (renameMatch) {
      const target = findWorkspace(next.workspaces, renameMatch[1]);
      if (target) {
        const oldName = target.name;
        const newName = titleCase(renameMatch[2].replace(/\s+workspace$/i, "").trim());
        target.name = newName;
        for (const workspace of next.workspaces) {
          workspace.relationships = workspace.relationships.map((relation) =>
            relation.split(oldName).join(newName),
          );
        }
        for (const dep of next.dependencies) {
          if (dep.to === target.id) dep.note = dep.note.split(oldName).join(newName);
        }
        changes.push(`Renamed ${oldName} to ${newName}.`);
      } else {
        changes.push(`No workspace matched “${renameMatch[1].trim()}”.`);
      }
      continue;
    }

    const descMatch = sentence.match(
      /\b(?:update|change|set|edit)\s+(?:the\s+)?([a-z][\w &/-]{1,40}?)(?:\s+workspace)?(?:'s)?\s+description\s+to\s+(.+)$/i,
    );
    if (descMatch) {
      const target = findWorkspace(next.workspaces, descMatch[1]);
      if (target) {
        target.description = descMatch[2].trim().replace(/\s+/g, " ");
        changes.push(`Updated the ${target.name} description.`);
      } else {
        const fallback =
          next.workspaces.find((workspace) => workspace.type === "documentation") ??
          next.workspaces[0];
        fallback.initialData.sections.push({
          id: `refinement-${fallback.initialData.sections.length + 1}`,
          title: "Refinement request",
          body: sentence,
          items: [],
        });
        changes.push(`Added your request as a note in ${fallback.name}.`);
      }
      continue;
    }

    const fallback =
      next.workspaces.find((workspace) => workspace.type === "documentation") ??
      next.workspaces[0];
    if (fallback) {
      fallback.initialData.sections.push({
        id: `refinement-${fallback.initialData.sections.length + 1}`,
        title: "Refinement request",
        body: sentence,
        items: [],
      });
      const short = sentence.length > 64 ? `${sentence.slice(0, 61)}…` : sentence;
      changes.push(`Added “${short}” as a refinement note in ${fallback.name}.`);
    }
  }

  if (changes.length === 0) {
    changes.push("No supported workspace change was found in that request.");
  }
  const note = changes.join(" ");
  return { proposal: { ...next, lastChange: note }, note, addedWorkspaceId };
}

/* ------------------------------------------------------------------ */
/* Optional language model call (OpenAI-compatible chat completions).  */
/* ------------------------------------------------------------------ */

const SCHEMA_HINT = `Return one JSON object with keys: name (string, max 50), description (string), category (string), understanding {summary, coreFunctionality[], functional[], nonFunctional[], technologies[], data[], integrations[], security[], infrastructure[], scalability[], followUps[]}, workspaces[{id, name, type, description, initialData{facts[{key,value}], sections[{id,title,body,items[]}], services[{name,purpose,technology}], tasks[]}, requiredComponents[], dependencies[] (workspace ids), relationships[], configuration[{key,value}]}], architecture{summary, nodes[{id,type,name,description,x,y,properties[{key,value}],config[]}], edges[{id,from,to,label}], tables[{name,columns[]}], endpoints[{method,path,summary}]}, dependencies[{from,to,note}], technologies[{name,role,reason}]. Workspace types: architecture, database, apis, auth, security, infrastructure, documentation, ai, frontend, testing, integrations, monitoring, custom. Component types: frontend, backend, database, auth, api, infra, external, ai. Always include one workspace with type architecture first. Use 3 to 9 workspaces. dependencies and edge endpoints must reference existing workspace ids and node ids. Do not include code, HTML, URLs, or references.`;

export async function requestModelPlan(
  prompt: string,
  previous: PlanningProposal | null,
): Promise<Record<string, unknown> | null> {
  const config = modelConfig();
  if (!config) return null;
  const userContent = previous
    ? `Refine this plan JSON with the request below. Keep unchanged workspaces, ids, and nodes.\n\nPLAN:\n${JSON.stringify(
        previous,
      )}\n\nREQUEST:\n${prompt}`
    : `Project idea from the user:\n${prompt}`;
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `You are a software architecture planner. Follow this JSON shape exactly. ${SCHEMA_HINT}`,
          },
          { role: "user", content: userContent },
        ],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return null;
    const choices = (data as { choices?: unknown }).choices;
    if (!Array.isArray(choices) || choices.length === 0) return null;
    const first = choices[0] as { message?: { content?: unknown } };
    const content = first?.message?.content;
    if (typeof content !== "string") return null;
    const start = content.indexOf("{");
    const end = content.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const parsed: unknown = JSON.parse(content.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
