# Core features (planned)

| Feature | Behaviour | Limit |
|---|---|---|
| Project Context Graph | Typed nodes and edges, per project | Only as accurate as its edges |
| Decisions and revisions | ADRs linked to affected nodes; approved states are preserved | No branching of the graph |
| Change proposals | List of graph operations against a base revision; approve or reject | No automatic merge; stale proposals are rejected |
| Impact analysis | Deterministic traversal that returns affected nodes and the path to each | Finds only recorded dependencies |
| Context retrieval | Bounded subgraph around a task or node | No semantic search planned |
| Implementation reports | Agent states what was done, with commit and test results | A claim, not proof |
| Planning assistance | Model suggests nodes and edges as proposals | Never writes approved state |

Requirement IDs: [PRODUCT_REQUIREMENTS](PRODUCT_REQUIREMENTS.md).
