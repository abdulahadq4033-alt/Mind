# Graph Engine Design (NetworkX)

**Repository:** `https://github.com/networkx/networkx` (BSD-3-Clause)

## Role in Mind
NetworkX operates as an **in-memory analysis layer** over Mind's existing `Node` and `Edge` domain model (`mind/domain/graph.py`), never as a replacement for PostgreSQL.

## Mapping Mind's Graph to `nx.DiGraph`
- **Nodes**: Keyed by `node.key` with attributes `id`, `type`, `title`, `status`, `provenance`.
- **Impact Graph (`build_impact_graph`)**: Directed edges oriented along `EDGE_IMPACT_DIRECTION` (`changed_node -> affected_node`) so standard NetworkX algorithms compute upstream/downstream impact directly.
- **Structural Graph (`build_structural_graph`)**: Directed edges oriented `source_key -> target_key` with `edge_type`.

## Algorithms to Implement
1. **Direct vs. Transitive Impact (`nx.single_source_shortest_path_length`)**:
   - Distance `1` = direct impact; distance `>= 2` = transitive impact.
   - `nx.shortest_path` provides human-readable dependency chains.
2. **Upstream & Downstream Dependencies**:
   - `nx.descendants(G, key)` / `nx.ancestors(G, key)` for any node (e.g., changing `auth_rule` highlights affected `api_contract`, `data_entity`, `ui_view`, `task` nodes).
3. **Cycle Detection (`nx.simple_cycles`)**:
   - Enforce acyclic `task -> task` `depends_on` subgraphs (`nx.is_directed_acyclic_graph`), while surfacing architectural cycles (`component <-> component`) as warnings.
4. **Critical Dependency Identification**:
   - In-degree / out-degree and betweenness centrality (`nx.betweenness_centrality`) to rank bottleneck components or entities.
5. **Disconnected Components (`nx.weakly_connected_components`)**:
   - Detect orphan requirements, unimplemented APIs, or disconnected architecture islands.
6. **Subgraph Extraction (`G.subgraph(...)`)**:
   - Extract bounded k-hop neighborhoods for React Flow visualization and MCP `get_project_context`.
