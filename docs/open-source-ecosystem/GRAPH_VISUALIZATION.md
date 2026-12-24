# Graph Visualization & System Diagrams

## Selected Stack (Minimal, Non-Redundant)
1. **Interactive Project Context Graph**: [React Flow (`xyflow/xyflow`)](https://github.com/xyflow/xyflow) (MIT)
2. **Automatic Hierarchical Layout**: [ELK.js (`kieler/elkjs`)](https://github.com/kieler/elkjs) (EPL-2.0 / GPL-3.0-or-later)
3. **Generated Technical Diagrams**: [Mermaid (`mermaid-js/mermaid`)](https://github.com/mermaid-js/mermaid) (MIT)

*Rejected alternatives:* `D3.js`, `Cytoscape.js`, and `Sigma.js` duplicate React Flow; `D2` and `PlantUML` duplicate Mermaid (`PlantUML` also requires Java/GPL-3.0).

## 1. Interactive Project Context Graph (React Flow + ELK.js)
- **Data source**: Mind REST API (`/nodes`, `/edges`, `/proposals`, `/verification/context-pack`, and NetworkX analysis endpoints). Zustand stores **view state only** (selected node, filters, layout mode).
- **Interaction**: Zoom/pan, node/edge inspection drawer (metadata, provenance, revision), type/status filtering, search, expand/collapse neighborhood, upstream/downstream highlight.
- **Graph Intelligence Overlay**:
  - Direct (`distance == 1`) vs. transitive (`distance >= 2`) impact highlighting from `/check_architecture_impact` or NetworkX.
  - Cycle & orphan component badges.
  - Approved vs. proposed diff view (overlaying pending `ChangeProposal` operations).
- **Graph Editing**: Creating/updating/retiring nodes and edges in the UI submits a `ChangeProposal` via `POST /proposals` (human-in-the-loop single-action approve if desired per `P-004`).

## 2. Generated Diagrams (Mermaid from Graph Data)
Mind's backend (or deterministic frontend transform over `/nodes` + `/edges`) generates Mermaid syntax from approved graph state:
- **System Architecture (`flowchart TB/LR`)**: `component`, `infrastructure`, `ui_view`, external services, and `depends_on` edges.
- **Database ER Diagram (`erDiagram`)**: `data_entity` nodes, `fields`, and relationships.
- **API Flow (`flowchart LR`)**: `ui_view` -> `api_contract` (`auth_rule`, `security_control`) -> `data_entity`.
- **Sequence Diagram (`sequenceDiagram`)**: Interactions between UI, API, services, DB, and inference/external services.
- **Implementation Dependency Graph (`flowchart LR`)**: `task` nodes, `depends_on` edges, status colors (`todo`, `in_progress`, `review`, `done`, `blocked`).
