"""Project-specific technology stack recommendation and compatibility engine."""

from __future__ import annotations

import re
from typing import Any

from mind.domain.errors import ValidationFailedError
from mind.domain.project_plan import (
    StackCompatibilityReport,
    StackDecisionInput,
    TechAlternative,
    TechnologyRecommendation,
    TechStackPlan,
)
from mind.services.project_classifier import ProjectClassification


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "tech"


def _rec(
    *,
    category: str,
    name: str,
    role: str,
    purpose: str,
    why: str,
    advantages: list[str],
    limitations: list[str],
    alternatives: list[tuple[str, str]] | None = None,
    compatibility: list[str] | None = None,
    hosting_cost: str = "",
    docs: str | None = None,
    confidence: str = "high",
    uncertainty: str | None = None,
) -> TechnologyRecommendation:
    return TechnologyRecommendation(
        id=f"{category}-{_slug(name)}",
        category=category,
        name=name,
        role=role,
        purpose=purpose,
        why=why,
        advantages=advantages,
        limitations=limitations,
        alternatives=[TechAlternative(name=n, why=w) for n, w in (alternatives or [])],
        compatibility=compatibility or [],
        hosting_cost_implications=hosting_cost,
        documentation_url=docs,
        confidence=confidence,  # type: ignore[arg-type]
        uncertainty_note=uncertainty,
    )


class TechStackRecommenderService:
    """Recommends technologies from actual project requirements, not fixed stacks."""

    def recommend(self, classification: ProjectClassification, description: str) -> TechStackPlan:
        """Build a project-specific stack with alternatives and compatibility notes."""
        lower = f"{description} {classification.required_stack}".lower()
        recs: list[TechnologyRecommendation] = []

        def add(rec: TechnologyRecommendation) -> None:
            if any(r.id == rec.id for r in recs):
                return
            recs.append(rec)

        self._frontend(classification, lower, add)
        self._backend(classification, lower, add)
        self._databases(classification, lower, add)
        self._ai_ml(classification, lower, add)
        self._specialised(classification, lower, add)
        self._infrastructure(classification, lower, add)
        self._auth_security(classification, lower, add)
        self._integrations(classification, lower, add)

        compatibility = self.validate(recs, classification)
        return TechStackPlan(recommendations=recs, compatibility=compatibility)

    # ------------------------------------------------------------------ #
    # Recommendations
    # ------------------------------------------------------------------ #
    def _frontend(self, c: ProjectClassification, lower: str, add: Any) -> None:
        if not c.wants_frontend:
            return
        if c.wants_mobile:
            add(
                _rec(
                    category="frontend",
                    name="React Native (Expo)",
                    role="Mobile frontend framework",
                    purpose="Build one codebase for iOS and Android clients.",
                    why="A mobile app was requested; React Native shares language and patterns with React.",
                    advantages=["Single codebase", "Large ecosystem", "Expo tooling for builds"],
                    limitations=[
                        "Native modules may need custom bridges",
                        "Platform differences need testing",
                    ],
                    alternatives=[
                        ("Flutter", "Strong UI toolkit with Dart"),
                        ("Swift/Kotlin", "Native performance"),
                    ],
                    hosting_cost="Free and open-source; app-store fees apply when publishing.",
                    docs="https://reactnative.dev/docs/getting-started",
                )
            )
            return
        if c.wants_desktop:
            add(
                _rec(
                    category="frontend",
                    name="Tauri",
                    role="Desktop application shell",
                    purpose="Package the web UI as a lightweight desktop app.",
                    why="A desktop app was requested; Tauri keeps bundles small and uses system webviews.",
                    advantages=["Small bundles", "Rust security model", "Cross-platform"],
                    limitations=[
                        "Requires Rust toolchain for builds",
                        "Webview differences across OS versions",
                    ],
                    alternatives=[("Electron", "Larger ecosystem and Chromium consistency")],
                    hosting_cost="Free and open-source; no server hosting required.",
                    docs="https://tauri.app/start/",
                )
            )
            return
        if "next.js" in lower or re.search(r"\b(seo|server[- ]rendered|marketing site)\b", lower):
            add(
                _rec(
                    category="frontend",
                    name="Next.js (App Router)",
                    role="Full-stack frontend framework",
                    purpose="Render pages on the server and client with routing and API routes.",
                    why="Server rendering or SEO was requested, and Next.js covers both UI and server routes.",
                    advantages=[
                        "Server rendering",
                        "File-based routing",
                        "Strong TypeScript support",
                    ],
                    limitations=[
                        "Server/client boundary rules add complexity",
                        "Tied to Node runtime conventions",
                    ],
                    alternatives=[
                        ("React + Vite", "Simpler single-page app"),
                        ("SvelteKit", "Lighter alternative"),
                    ],
                    hosting_cost="Open-source; hosting cost depends on the chosen platform.",
                    docs="https://nextjs.org/docs",
                )
            )
        else:
            add(
                _rec(
                    category="frontend",
                    name="React + Vite",
                    role="Frontend framework and build tool",
                    purpose="Build the interactive single-page client.",
                    why="The project needs a typed interactive UI; Vite gives fast builds and React has a mature ecosystem.",
                    advantages=[
                        "Fast dev server",
                        "Component ecosystem",
                        "Clear typing with TypeScript",
                    ],
                    limitations=[
                        "Client-side rendering needs separate SEO work",
                        "Routing and data fetching need libraries",
                    ],
                    alternatives=[
                        ("Next.js", "Server rendering and API routes"),
                        ("Vue 3 + Vite", "Smaller learning curve"),
                        ("SvelteKit", "Less runtime code"),
                    ],
                    compatibility=["Pairs with Tailwind CSS and typed API clients"],
                    hosting_cost="Open-source; builds can be hosted as static files.",
                    docs="https://vite.dev/guide/",
                )
            )
        add(
            _rec(
                category="frontend",
                name="Tailwind CSS",
                role="Styling system",
                purpose="Style components with utility classes and design tokens.",
                why="A responsive design system is required; Tailwind keeps styles close to components.",
                advantages=[
                    "Consistent spacing/typography",
                    "Small production CSS",
                    "No runtime CSS-in-JS",
                ],
                limitations=["Markup can get verbose", "Requires team conventions for reuse"],
                alternatives=[
                    ("CSS Modules", "Scoped plain CSS"),
                    ("Sass", "Preprocessor-based styles"),
                ],
                hosting_cost="Free and open-source.",
                docs="https://tailwindcss.com/docs",
                confidence="high",
            )
        )
        if c.complexity != "low" or c.wants_realtime:
            add(
                _rec(
                    category="frontend",
                    name="Zustand",
                    role="Client state management",
                    purpose="Keep shared client state predictable across views.",
                    why="Multiple views share state; Zustand adds minimal boilerplate over React context.",
                    advantages=[
                        "Small API",
                        "Works with React hooks",
                        "Easy persistence middleware",
                    ],
                    limitations=[
                        "Not a full data-fetching cache",
                        "Requires discipline for large stores",
                    ],
                    alternatives=[
                        ("Redux Toolkit", "Stricter structure and devtools"),
                        ("React Context", "No extra dependency for small state"),
                    ],
                    hosting_cost="Free and open-source.",
                    docs="https://zustand.docs.pmnd.rs/",
                    confidence="medium",
                )
            )
        if re.search(
            r"\b(graph|diagram|flowchart|canvas|whiteboard|erd|architecture map|visuali[sz]ation)\b",
            lower,
        ):
            if re.search(r"\b(whiteboard|draw|freehand|sticky note)\b", lower):
                add(
                    _rec(
                        category="frontend",
                        name="Konva (react-konva)",
                        role="Canvas drawing library",
                        purpose="Render draggable shapes, sticky notes, and custom canvas interactions.",
                        why="The project needs an interactive drawing surface; Konva provides a canvas scene graph for React.",
                        advantages=[
                            "Canvas performance",
                            "Shape and transformer primitives",
                            "Event handling for drag/draw",
                        ],
                        limitations=[
                            "Canvas text accessibility needs extra work",
                            "Large scenes need virtualization",
                        ],
                        alternatives=[
                            ("Fabric.js", "Canvas object model"),
                            ("SVG + React Flow", "Better for node/edge diagrams"),
                        ],
                        hosting_cost="Free and open-source (MIT).",
                        docs="https://konvajs.org/docs/react/",
                        confidence="medium",
                    )
                )
            else:
                add(
                    _rec(
                        category="frontend",
                        name="React Flow (XYFlow)",
                        role="Node-based diagram library",
                        purpose="Render interactive nodes, edges, pan/zoom, and minimaps.",
                        why="The project needs an interactive graph or flowchart; React Flow provides editable nodes and edges.",
                        advantages=[
                            "Built-in pan/zoom/minimap",
                            "Custom nodes and handles",
                            "TypeScript support",
                        ],
                        limitations=[
                            "Very large graphs need layout and rendering care",
                            "Layout engine is separate",
                        ],
                        alternatives=[
                            ("Cytoscape.js", "Graph analysis and layouts"),
                            ("D3", "Fully custom visualisation"),
                        ],
                        hosting_cost="Free and open-source (MIT).",
                        docs="https://reactflow.dev/",
                        confidence="medium",
                    )
                )

    def _backend(self, c: ProjectClassification, lower: str, add: Any) -> None:
        if not c.wants_backend:
            return
        node_stack = (
            c.wants_mern
            or any(
                t in c.detected_technologies
                for t in ("Node.js", "Express.js", "JavaScript", "TypeScript")
            )
            or ("node" in lower and "node" not in "not")
        )
        python_stack = (
            any(t in c.detected_technologies for t in ("FastAPI", "Django", "Flask", "PyTorch"))
            or c.wants_rag
            or c.wants_cv
            or c.wants_ml
            or c.wants_data_intensive
            or c.wants_iot
        )
        if node_stack and not (python_stack and c.wants_rag):
            add(
                _rec(
                    category="backend",
                    name="Node.js + Express",
                    role="Backend framework",
                    purpose="Serve REST endpoints, validation, and domain services.",
                    why="The idea uses JavaScript/TypeScript; one language across client and server reduces context switching.",
                    advantages=[
                        "Shared language with React",
                        "Huge middleware ecosystem",
                        "Simple HTTP routing",
                    ],
                    limitations=[
                        "CPU-heavy ML workloads are better in Python",
                        "Needs discipline for structure and validation",
                    ],
                    alternatives=[
                        ("NestJS", "Opinionated structure for larger teams"),
                        ("Fastify", "Higher performance routing"),
                    ],
                    compatibility=[
                        "Pairs with Zod or JSON Schema validation and Mongoose/SQL drivers"
                    ],
                    hosting_cost="Open-source; runs on any Node host.",
                    docs="https://expressjs.com/",
                )
            )
        else:
            framework = "FastAPI"
            docs = "https://fastapi.tiangolo.com/"
            why = "The backend needs typed validation and async services; FastAPI is a strong fit beside Python AI/ML tooling."
            if "django" in c.detected_technologies:
                framework, docs = "Django", "https://docs.djangoproject.com/en/stable/"
                why = "The idea mentions Django; its ORM, admin, and structured apps cover the required backend quickly."
            elif "flask" in c.detected_technologies:
                framework, docs = "Flask", "https://flask.palletsprojects.com/"
                why = "The idea mentions Flask; it provides a minimal backend for the required endpoints."
            add(
                _rec(
                    category="backend",
                    name=framework,
                    role="Backend framework",
                    purpose="Serve API endpoints, validation, and domain services.",
                    why=why,
                    advantages=["Typed request/response models", "Async support", "OpenAPI docs"],
                    limitations=[
                        "Python CPU-heavy work may need workers",
                        "Requires clear module boundaries as it grows",
                    ],
                    alternatives=[
                        ("Django REST Framework", "Batteries-included admin/ORM"),
                        ("Node.js + Express", "JS-first alternative"),
                    ],
                    compatibility=[
                        "Works with SQLAlchemy/Alembic when PostgreSQL is used",
                        "Background jobs need a worker when tasks exceed request timeouts",
                    ],
                    hosting_cost="Open-source; self-host or container host.",
                    docs=docs,
                )
            )
        style = "GraphQL" if "graphql" in lower else "REST"
        add(
            _rec(
                category="backend",
                name=f"{style} API",
                role="API architecture",
                purpose="Define stable client-server contracts with validation and error shapes.",
                why="Clients and agents need predictable contracts; a documented API is simplest to version and test.",
                advantages=["Clear contracts", "Easy to test", "Works with generated clients"],
                limitations=[
                    "Multiple round-trips for complex screens",
                    "Needs versioning discipline",
                ],
                alternatives=[
                    ("GraphQL", "Flexible queries from many clients"),
                    ("RPC", "Compact internal calls"),
                ],
                hosting_cost="No separate licence cost.",
                docs="https://fastapi.tiangolo.com/tutorial/",
                confidence="high",
            )
        )
        if (
            c.wants_data_intensive
            or c.wants_cv
            or (c.wants_rag and "upload" in lower)
            or c.wants_ml
        ):
            if node_stack:
                add(
                    _rec(
                        category="backend",
                        name="BullMQ",
                        role="Background job queue",
                        purpose="Run long ingestion, training, or document jobs outside request handlers.",
                        why="Some work runs for seconds to minutes; a queue keeps requests responsive.",
                        advantages=["Retries and backoff", "Job progress tracking", "Redis-backed"],
                        limitations=["Requires Redis", "More moving parts to operate"],
                        alternatives=[
                            ("In-process worker", "Simpler for small local workloads"),
                            ("Temporal", "Heavy durable workflows"),
                        ],
                        compatibility=["Requires Redis"],
                        hosting_cost="Open-source; Redis hosting adds cost if managed.",
                        docs="https://docs.bullmq.io/",
                        confidence="medium",
                    )
                )
            else:
                add(
                    _rec(
                        category="backend",
                        name="RQ (Python task queue)",
                        role="Background job queue",
                        purpose="Run long ingestion, training, or document jobs outside request handlers.",
                        why="Document and model work can exceed request timeouts; a small queue keeps requests fast.",
                        advantages=["Simple Python API", "Retries", "Readable job records"],
                        limitations=["Requires Redis", "Fewer workflow primitives than Celery"],
                        alternatives=[
                            ("Celery", "Larger feature set"),
                            ("FastAPI BackgroundTasks", "No extra service for tiny jobs"),
                        ],
                        compatibility=["Requires Redis"],
                        hosting_cost="Open-source; Redis hosting adds cost if managed.",
                        docs="https://python-rq.org/",
                        confidence="medium",
                    )
                )

    def _databases(self, c: ProjectClassification, lower: str, add: Any) -> None:
        if not c.wants_database:
            return
        mongo = "MongoDB" in c.detected_technologies or c.wants_mern
        primary_is_relational = False
        if mongo:
            add(
                _rec(
                    category="database",
                    name="MongoDB",
                    role="Primary document database",
                    purpose="Persist flexible documents with collection schemas.",
                    why="MongoDB or the MERN stack was requested; document storage fits nested task/document records.",
                    advantages=[
                        "Flexible document shape",
                        "Good JS ecosystem",
                        "Mongoose schema validation",
                    ],
                    limitations=[
                        "Weaker relational joins",
                        "Transactions need care across collections",
                    ],
                    alternatives=[
                        ("PostgreSQL with JSONB", "Relational integrity plus JSONB"),
                        ("FerretDB", "Mongo-compatible API on PostgreSQL"),
                    ],
                    hosting_cost="Open-source self-host; managed Atlas pricing depends on tier and usage.",
                    docs="https://www.mongodb.com/docs/",
                )
            )
        elif c.wants_data_intensive and not c.wants_auth:
            # The analytics engine is added in _specialised based on hosting/cost signals.
            pass
        else:
            name = "SQLite" if len(c.required_stack) == 0 else "PostgreSQL"
            if c.wants_desktop and not c.wants_deploy:
                name = "SQLite"
            add(
                _rec(
                    category="database",
                    name=name,
                    role="Primary relational database",
                    purpose="Persist users, domain entities, and relationships with constraints.",
                    why="Structured entities and access rules make a relational store the safest default.",
                    advantages=[
                        "Transactions and constraints",
                        "Strong query and indexing support",
                        "Mature migration tooling",
                    ],
                    limitations=[
                        "Schema changes need migrations",
                        "Scaling writes requires tuning",
                    ],
                    alternatives=[
                        ("MySQL", "Wide hosting support"),
                        ("MongoDB", "Document flexibility"),
                        ("SQLite", "Zero-ops local store"),
                    ],
                    compatibility=[
                        "Supports pgvector when RAG semantic search is required",
                        "Works with SQLAlchemy and Alembic",
                    ],
                    hosting_cost="Open-source; managed hosting cost depends on provider tier.",
                    docs="https://www.postgresql.org/docs/",
                )
            )
            primary_is_relational = name == "PostgreSQL"

        if c.wants_iot:
            add(
                _rec(
                    category="database",
                    name="TimescaleDB",
                    role="Time-series database",
                    purpose="Store high-volume timestamped device telemetry with retention policies.",
                    why="IoT telemetry is append-heavy and queried by time ranges; TimescaleDB extends PostgreSQL for this.",
                    advantages=["SQL access", "Time-range partitioning", "Continuous aggregates"],
                    limitations=[
                        "Extension support depends on host",
                        "Needs retention policy tuning",
                    ],
                    alternatives=[
                        ("InfluxDB", "Dedicated time-series database"),
                        ("QuestDB", "High-throughput timestamp store"),
                    ],
                    compatibility=["Requires PostgreSQL"],
                    hosting_cost="Open-source edition self-host; managed tier costs vary.",
                    docs="https://docs.timescale.com/",
                    confidence="medium",
                )
            )

        if c.wants_rag:
            if primary_is_relational or "PostgreSQL" in c.required_stack:
                add(
                    _rec(
                        category="vector_database",
                        name="pgvector",
                        role="Vector similarity search",
                        purpose="Store chunk embeddings beside relational data and query nearest neighbours.",
                        why="Using the existing PostgreSQL database avoids a second datastore and keeps document metadata joined to vectors.",
                        advantages=[
                            "One database to operate",
                            "SQL joins with metadata",
                            "Open-source",
                        ],
                        limitations=[
                            "Large vector sets need index tuning (HNSW/IVF)",
                            "Not ideal for billions of vectors",
                        ],
                        alternatives=[
                            ("Qdrant", "Dedicated vector database with filtering"),
                            ("Pinecone", "Managed vector service"),
                        ],
                        compatibility=["Requires PostgreSQL with the pgvector extension"],
                        hosting_cost="Free extension; hosting cost follows the PostgreSQL host.",
                        docs="https://github.com/pgvector/pgvector",
                    )
                )
            else:
                add(
                    _rec(
                        category="vector_database",
                        name="Qdrant",
                        role="Vector similarity search",
                        purpose="Store embeddings and filter chunks by metadata during retrieval.",
                        why="The project uses semantic search and the primary database is not PostgreSQL; Qdrant is an open-source vector store.",
                        advantages=[
                            "Rich metadata filtering",
                            "Open-source",
                            "Simple HTTP/gRPC API",
                        ],
                        limitations=[
                            "Extra service to deploy and back up",
                            "Needs its own persistence volume",
                        ],
                        alternatives=[
                            ("pgvector", "Keep vectors in PostgreSQL"),
                            ("Pinecone", "Managed vector service"),
                        ],
                        compatibility=["Works beside MongoDB or other primary stores"],
                        hosting_cost="Open-source self-host; managed Qdrant costs depend on provider.",
                        docs="https://qdrant.tech/documentation/",
                    )
                )

        if any(
            "upload" in f.lower() or "storage" in f.lower() or "document processing" in f.lower()
            for f in c.features
        ):
            if c.preferred_hosting == "local" or c.prefers_low_cost:
                name, docs = (
                    "Local filesystem storage (with S3-compatible option)",
                    "https://min.io/docs/minio/linux/index.html",
                )
                why = "Documents can be stored on a local volume during development; a MinIO/S3 interface eases later migration."
                alternatives = [
                    ("MinIO", "S3-compatible self-hosted object store"),
                    ("AWS S3 / other cloud storage", "Managed object storage"),
                ]
                hosting = (
                    "No managed service fee for local disk; cloud object storage is usage-priced."
                )
                compat = [
                    "Store only file references in the database; keep uploads outside the repo"
                ]
            else:
                name, docs = (
                    "S3-compatible object storage",
                    "https://min.io/docs/minio/linux/index.html",
                )
                why = "Uploaded documents are better stored as objects than database blobs, keeping backups and scaling simpler."
                alternatives = [
                    ("Local filesystem (development)", "Simpler local setup"),
                    ("Cloud provider object storage", "Managed durability"),
                ]
                hosting = "Self-hosted MinIO is free; cloud object storage is usage-priced."
                compat = ["Store object keys and checksums in the database"]
            add(
                _rec(
                    category="object_storage",
                    name=name,
                    role="Document storage",
                    purpose="Store uploaded files and generated artifacts outside the database.",
                    why=why,
                    advantages=[
                        "Separates large files from queries",
                        "Supports backups and signed URLs",
                    ],
                    limitations=[
                        "Needs access control and lifecycle rules",
                        "Local disk does not scale across servers",
                    ],
                    alternatives=alternatives,
                    compatibility=compat,
                    hosting_cost=hosting,
                    docs=docs,
                    confidence="medium",
                )
            )

        if c.wants_realtime and re.search(
            r"\b(scale|high traffic|many instances|kubernetes|horizontal)\b", lower
        ):
            add(
                _rec(
                    category="cache",
                    name="Redis",
                    role="Cache and pub/sub",
                    purpose="Share presence state and fan out WebSocket messages across server instances.",
                    why="The real-time app is expected to scale; Redis pub/sub connects multiple server instances.",
                    advantages=["Fast in-memory pub/sub", "Presence TTL keys", "Widely supported"],
                    limitations=["Extra stateful service", "Persistence/backup must be configured"],
                    alternatives=[
                        ("PostgreSQL LISTEN/NOTIFY", "No extra service for small scale"),
                        ("In-process pub/sub", "Single-instance only"),
                    ],
                    compatibility=["Pair with WebSocket gateway"],
                    hosting_cost="Open-source self-host; managed Redis costs depend on provider.",
                    docs="https://redis.io/docs/latest/",
                    confidence="medium",
                )
            )

    def _ai_ml(self, c: ProjectClassification, lower: str, add: Any) -> None:
        wants_llm = (
            c.wants_rag
            or c.wants_ai_ml
            or re.search(
                r"\b(llm|language model|chat|assistant|question answering|summari[sz]|rag)\b", lower
            )
        )
        if wants_llm:
            local_required = c.preferred_hosting == "local" or bool(
                re.search(
                    r"\b(local(?:ly)?(?: hosted)?|on[- ]prem|ollama|llama\.cpp|self[- ]hosted model)\b",
                    lower,
                )
            )
            if local_required:
                add(
                    _rec(
                        category="ai_ml",
                        name="Ollama",
                        role="Local LLM runtime",
                        purpose="Run open-weight language models on local or on-premises hardware.",
                        why="Local model hosting was requested; Ollama provides an OpenAI-compatible local endpoint.",
                        advantages=[
                            "Data stays on your hardware",
                            "Simple model pull/run",
                            "OpenAI-compatible API",
                        ],
                        limitations=[
                            "Depends on local GPU/RAM",
                            "Model quality depends on chosen open-weight model",
                        ],
                        alternatives=[
                            ("llama.cpp", "Lower-level local inference"),
                            (
                                "Groq API",
                                "Hosted low-latency inference when data may leave the device",
                            ),
                        ],
                        compatibility=[
                            "Use through a provider adapter so a hosted provider can be swapped later"
                        ],
                        hosting_cost="No API fee; hardware/electricity cost applies.",
                        docs="https://docs.ollama.com/",
                        confidence="high",
                    )
                )
            else:
                add(
                    _rec(
                        category="ai_ml",
                        name="Groq API",
                        role="Hosted LLM inference",
                        purpose="Generate grounded answers and summaries with a hosted API.",
                        why="The project needs language-model inference without local hardware; Groq exposes an OpenAI-compatible API.",
                        advantages=[
                            "Fast hosted inference",
                            "OpenAI-compatible API",
                            "No model hosting",
                        ],
                        limitations=[
                            "Requires API key and network",
                            "Data leaves your infrastructure",
                            "Rate limits apply",
                        ],
                        alternatives=[
                            ("Ollama", "Local inference when data must stay on-premises"),
                            ("OpenAI API", "Alternative hosted provider"),
                        ],
                        compatibility=["Keep behind a provider adapter with a local fallback"],
                        hosting_cost="Usage-priced by token; check current provider pricing. No self-hosting cost.",
                        docs="https://console.groq.com/docs",
                        confidence="high",
                    )
                )
        if c.wants_rag:
            embedding_name = (
                "sentence-transformers"
                if (c.preferred_hosting == "local" or c.prefers_open_source or c.prefers_low_cost)
                else "sentence-transformers (or hosted embedding API)"
            )
            add(
                _rec(
                    category="ai_ml",
                    name=embedding_name,
                    role="Embedding model",
                    purpose="Convert document chunks and questions into vectors for semantic search.",
                    why="Retrieval needs a consistent embedding model; sentence-transformers runs locally and is open-source.",
                    advantages=[
                        "Local inference",
                        "Many pretrained models",
                        "Works with pgvector/Qdrant",
                    ],
                    limitations=[
                        "CPU embedding is slower for large corpora",
                        "Changing models requires re-indexing",
                    ],
                    alternatives=[
                        ("OpenAI embeddings", "Hosted embedding API"),
                        ("Hugging Face Inference", "Managed open-model embeddings"),
                    ],
                    compatibility=["Embedding dimension must match the vector store index"],
                    hosting_cost="Open-source model weights; local compute or hosting applies.",
                    docs="https://www.sbert.net/",
                )
            )
            add(
                _rec(
                    category="ai_ml",
                    name="LlamaIndex",
                    role="RAG orchestration framework",
                    purpose="Load documents, build nodes, index them, and run retrieval queries.",
                    why="RAG ingestion and retrieval have many moving parts; LlamaIndex provides document loaders and query engines.",
                    advantages=[
                        "Document loaders",
                        "Index and retriever abstractions",
                        "Citations support",
                    ],
                    limitations=[
                        "Framework abstractions can hide prompts",
                        "Version upgrades need checking",
                    ],
                    alternatives=[
                        ("LangChain", "Broad integration ecosystem"),
                        ("Custom retrieval pipeline", "Full control with less dependency"),
                    ],
                    compatibility=["Use with any embedding model and pgvector/Qdrant"],
                    hosting_cost="Open-source (MIT); no licence fee.",
                    docs="https://docs.llamaindex.ai/",
                    confidence="medium",
                    uncertainty="RAG framework choice depends on team preference; a custom pipeline is viable.",
                )
            )
            add(
                _rec(
                    category="ai_ml",
                    name="Cross-encoder reranker (sentence-transformers)",
                    role="Retrieval reranker",
                    purpose="Rerank retrieved chunks by relevance before answer generation.",
                    why="A reranker improves precision when vector search returns many plausible chunks.",
                    advantages=[
                        "Better top-k relevance",
                        "Runs locally",
                        "Pairs with sentence-transformers",
                    ],
                    limitations=["Adds latency per query", "Small models may miss domain nuances"],
                    alternatives=[
                        ("No reranker", "Lower latency for small corpora"),
                        ("Hosted rerank API", "Managed service"),
                    ],
                    compatibility=["Runs after vector search"],
                    hosting_cost="Open-source; local CPU/GPU cost.",
                    docs="https://www.sbert.net/docs/cross_encoder/usage/usage.html",
                    confidence="medium",
                )
            )
            add(
                _rec(
                    category="ai_ml",
                    name="Evaluation set with Ragas metrics",
                    role="RAG evaluation",
                    purpose="Measure retrieval hit rate, faithfulness, and answer relevance on fixed questions.",
                    why="RAG systems need measurable quality checks before and after changes.",
                    advantages=[
                        "Focused RAG metrics",
                        "Works with local or hosted models",
                        "Supports regression checks",
                    ],
                    limitations=[
                        "LLM-based metrics cost tokens",
                        "Evaluation set must reflect real questions",
                    ],
                    alternatives=[
                        ("Custom evaluation scripts", "No extra dependency"),
                        ("Human review", "High-quality but slow"),
                    ],
                    hosting_cost="Open-source library; LLM calls may cost tokens.",
                    docs="https://docs.ragas.io/",
                    confidence="medium",
                )
            )
        if c.wants_cv:
            add(
                _rec(
                    category="ai_ml",
                    name="PyTorch",
                    role="Deep-learning framework",
                    purpose="Define, train, evaluate, and export computer vision models.",
                    why="Computer vision requires a deep-learning framework; PyTorch has strong vision and research support.",
                    advantages=[
                        "Flexible model code",
                        "Pretrained model ecosystem",
                        "Good debugging",
                    ],
                    limitations=[
                        "GPU availability affects training time",
                        "Requires environment management",
                    ],
                    alternatives=[
                        ("TensorFlow/Keras", "Production deployment tooling"),
                        ("ONNX Runtime", "Inference optimisation"),
                    ],
                    compatibility=["Pairs with OpenCV preprocessing and FastAPI inference service"],
                    hosting_cost="Open-source; GPU compute cost depends on hardware or cloud provider.",
                    docs="https://pytorch.org/docs/stable/index.html",
                    confidence="high",
                )
            )
            add(
                _rec(
                    category="ai_ml",
                    name="OpenCV",
                    role="Image preprocessing library",
                    purpose="Decode, resize, crop, filter, and augment images.",
                    why="Vision pipelines need reliable image preprocessing before model input.",
                    advantages=["Fast image operations", "Wide format support", "Mature API"],
                    limitations=[
                        "Not a training framework",
                        "Some algorithms need careful parameter tuning",
                    ],
                    alternatives=[
                        ("Pillow", "Basic image loading/editing"),
                        ("torchvision transforms", "Training-focused transforms"),
                    ],
                    hosting_cost="Open-source (Apache 2.0).",
                    docs="https://docs.opencv.org/",
                    confidence="high",
                )
            )
            add(
                _rec(
                    category="ai_ml",
                    name="Hugging Face Transformers",
                    role="Pretrained model library",
                    purpose="Load pretrained vision models and fine-tune them for the task.",
                    why="Fine-tuning a pretrained model usually needs less data and compute than training from scratch.",
                    advantages=[
                        "Many pretrained checkpoints",
                        "PyTorch integration",
                        "Tokenizer/processor utilities",
                    ],
                    limitations=["Model licences vary", "Large checkpoints need memory"],
                    alternatives=[
                        ("torchvision models", "Built-in reference models"),
                        ("Training from scratch", "Needed when data and architecture require it"),
                    ],
                    hosting_cost="Open-source library; model downloads are free with licence checks.",
                    docs="https://huggingface.co/docs/transformers/index",
                    confidence="medium",
                )
            )
        if c.wants_ml and not c.wants_cv:
            add(
                _rec(
                    category="ai_ml",
                    name="scikit-learn",
                    role="Classical ML framework",
                    purpose="Train, validate, and evaluate tabular or text models.",
                    why="The project needs a machine-learning model; scikit-learn provides reliable baselines and pipelines.",
                    advantages=[
                        "Simple API",
                        "Strong preprocessing tools",
                        "Well-documented metrics",
                    ],
                    limitations=[
                        "Not for large deep-learning models",
                        "Large datasets need sampling or another engine",
                    ],
                    alternatives=[
                        ("XGBoost", "Strong gradient boosting for tabular data"),
                        ("PyTorch", "Deep learning when neural networks fit"),
                    ],
                    compatibility=[
                        "Serve trained artifacts through the backend inference endpoint"
                    ],
                    hosting_cost="Open-source; CPU training is usually sufficient.",
                    docs="https://scikit-learn.org/stable/",
                    confidence="high",
                )
            )
            add(
                _rec(
                    category="ai_ml",
                    name="ML model registry (database-backed)",
                    role="Model versioning",
                    purpose="Track model versions, feature schema, metrics, and artifact paths.",
                    why="Models must be reproducible and only promoted when evaluation metrics are recorded.",
                    advantages=[
                        "Auditable model history",
                        "Simple persistence with existing database",
                        "No extra service",
                    ],
                    limitations=[
                        "Not a full experiment platform",
                        "Artifact storage must be backed up",
                    ],
                    alternatives=[
                        ("MLflow", "Full experiment tracking and registry"),
                        ("Weights & Biases", "Hosted experiment tracking"),
                    ],
                    hosting_cost="Uses the existing database; MLflow self-host is free.",
                    docs="https://mlflow.org/docs/latest/index.html",
                    confidence="medium",
                )
            )
            if re.search(r"\b(deep learning|neural network|pytorch|tensorflow)\b", lower):
                add(
                    _rec(
                        category="ai_ml",
                        name="PyTorch",
                        role="Deep-learning framework",
                        purpose="Define and train neural-network models.",
                        why="Deep learning was requested; PyTorch supports custom architectures and pretrained models.",
                        advantages=["Flexible models", "Strong ecosystem", "Good debugging"],
                        limitations=["Needs tuning", "GPU recommended for larger models"],
                        alternatives=[
                            ("TensorFlow/Keras", "Alternative framework"),
                            ("scikit-learn", "Sufficient for smaller tabular problems"),
                        ],
                        hosting_cost="Open-source; GPU compute cost depends on hardware.",
                        docs="https://pytorch.org/docs/stable/index.html",
                        confidence="medium",
                    )
                )

    def _specialised(self, c: ProjectClassification, lower: str, add: Any) -> None:
        if c.wants_iot:
            add(
                _rec(
                    category="integrations",
                    name="Eclipse Mosquitto",
                    role="MQTT broker",
                    purpose="Receive authenticated telemetry from devices and route topic messages.",
                    why="IoT devices need a lightweight publish/subscribe protocol; MQTT is the standard fit.",
                    advantages=["Lightweight devices", "QoS delivery levels", "TLS support"],
                    limitations=[
                        "Needs topic/permission design",
                        "Broker availability is critical",
                    ],
                    alternatives=[
                        ("EMQX", "Cluster-ready broker"),
                        ("HiveMQ", "Commercial broker"),
                    ],
                    compatibility=["Pairs with device firmware and telemetry ingestion service"],
                    hosting_cost="Open-source (EPL/EDL); self-host or managed broker costs vary.",
                    docs="https://mosquitto.org/documentation/",
                    confidence="high",
                )
            )
            add(
                _rec(
                    category="integrations",
                    name="PlatformIO",
                    role="Embedded firmware toolchain",
                    purpose="Build, flash, and test device firmware.",
                    why="Edge devices need reproducible firmware builds and library management.",
                    advantages=[
                        "Multi-board support",
                        "Library management",
                        "Unit testing support",
                    ],
                    limitations=[
                        "Hardware access required for flashing",
                        "Board-specific debugging",
                    ],
                    alternatives=[
                        ("Arduino IDE", "Simpler prototyping"),
                        ("ESP-IDF", "Vendor-specific advanced tooling"),
                    ],
                    hosting_cost="Free and open-source.",
                    docs="https://docs.platformio.org/",
                    confidence="medium",
                )
            )
        if c.wants_realtime:
            node_backend = c.wants_mern or any(
                t in c.detected_technologies
                for t in ("Node.js", "Express.js", "JavaScript", "TypeScript")
            )
            ws_name = "Socket.IO" if node_backend else "FastAPI WebSockets"
            ws_docs = (
                "https://socket.io/docs/v4/"
                if node_backend
                else "https://fastapi.tiangolo.com/advanced/websockets/"
            )
            add(
                _rec(
                    category="backend",
                    name=ws_name,
                    role="WebSocket gateway",
                    purpose="Keep authenticated live connections and broadcast ordered updates.",
                    why="Real-time collaboration needs server-pushed updates; WebSockets provide bidirectional low-latency messaging.",
                    advantages=["Instant updates", "Room/channel support", "Reconnection handling"],
                    limitations=[
                        "Stateful connections need scaling plan",
                        "Proxy/load-balancer support required",
                    ],
                    alternatives=[
                        ("Server-Sent Events", "One-way updates"),
                        ("Polling", "Simpler fallback"),
                    ],
                    compatibility=["Pair with presence/session state and shared-state sync"],
                    hosting_cost="No licence fee; sticky sessions or pub/sub add hosting needs.",
                    docs=ws_docs,
                    confidence="high",
                )
            )
            if re.search(r"\b(whiteboard|draw|canvas|document|editor|live editing|board)\b", lower):
                add(
                    _rec(
                        category="frontend",
                        name="Yjs (CRDT)",
                        role="Shared-state synchronisation",
                        purpose="Merge concurrent edits and cursor updates without central conflict locks.",
                        why="Collaborative editing needs conflict-free merges; Yjs provides CRDTs with WebSocket providers.",
                        advantages=[
                            "Conflict-free merging",
                            "Offline/reconnection support",
                            "Shared cursors awareness",
                        ],
                        limitations=[
                            "Requires persistence snapshot strategy",
                            "Large documents need compaction",
                        ],
                        alternatives=[
                            ("Automerge", "Alternative CRDT library"),
                            ("Operational transform (custom)", "More control, more work"),
                        ],
                        compatibility=["Works with WebSocket gateway"],
                        hosting_cost="Open-source (MIT).",
                        docs="https://docs.yjs.dev/",
                        confidence="medium",
                    )
                )
        if c.wants_data_intensive:
            names = [f.lower() for f in c.features]
            if "spark" in lower or "kafka" in lower or any("data ingestion" in n for n in names):
                add(
                    _rec(
                        category="ai_ml",
                        name="Apache Spark",
                        role="Batch data processing",
                        purpose="Transform large datasets across partitions.",
                        why="The project processes data at scale; Spark handles distributed batch transformations.",
                        advantages=[
                            "Distributed processing",
                            "SQL/DataFrame APIs",
                            "Mature ecosystem",
                        ],
                        limitations=[
                            "Cluster memory tuning needed",
                            "Heavy for small local datasets",
                        ],
                        alternatives=[
                            ("DuckDB", "Single-node analytics for local data"),
                            ("Polars", "Fast single-machine DataFrames"),
                        ],
                        hosting_cost="Open-source; cluster compute cost depends on hardware/cloud.",
                        docs="https://spark.apache.org/docs/latest/",
                        confidence="medium",
                    )
                )
            if "kafka" in lower or "stream" in lower:
                add(
                    _rec(
                        category="backend",
                        name="Apache Kafka",
                        role="Event streaming platform",
                        purpose="Durable event log for streaming ingestion between producers and consumers.",
                        why="Streaming ingestion needs durable ordered events; Kafka decouples producers from processors.",
                        advantages=["Durable replay", "High throughput", "Ecosystem connectors"],
                        limitations=["Operational complexity", "Overkill for small batch jobs"],
                        alternatives=[
                            ("Redpanda", "Kafka-compatible simpler cluster"),
                            ("RabbitMQ", "Task queue rather than log"),
                        ],
                        hosting_cost="Open-source; cluster hosting cost depends on provider/hardware.",
                        docs="https://kafka.apache.org/documentation/",
                        confidence="medium",
                    )
                )
            if (
                any("orchestration" in n or "pipeline" in n for n in names)
                or "airflow" in lower
                or "etl" in lower
            ):
                add(
                    _rec(
                        category="infrastructure",
                        name="Apache Airflow",
                        role="Pipeline orchestration",
                        purpose="Schedule, retry, and monitor data pipeline runs.",
                        why="Multi-step data pipelines need dependency scheduling and run history.",
                        advantages=["Scheduler and retries", "Run history", "Many operators"],
                        limitations=[
                            "Extra metadata database and scheduler",
                            "Heavy for a single script",
                        ],
                        alternatives=[
                            ("Dagster", "Asset-oriented orchestration"),
                            ("Prefect", "Python-first workflows"),
                        ],
                        hosting_cost="Open-source; self-host or managed costs vary.",
                        docs="https://airflow.apache.org/docs/",
                        confidence="medium",
                    )
                )
            if not (c.prefers_low_cost or c.preferred_hosting == "local"):
                analytics_name, analytics_docs = "ClickHouse", "https://clickhouse.com/docs"
                analytics_why = "Analytical queries over large event tables need columnar storage."
                analytics_alt = [
                    ("DuckDB", "Embedded analytics"),
                    ("PostgreSQL", "Smaller volumes"),
                ]
            else:
                analytics_name, analytics_docs = "DuckDB", "https://duckdb.org/docs/"
                analytics_why = (
                    "DuckDB gives strong analytical SQL on local files with zero server setup."
                )
                analytics_alt = [
                    ("ClickHouse", "Distributed analytics at larger scale"),
                    ("PostgreSQL", "Existing relational store"),
                ]
            add(
                _rec(
                    category="database",
                    name=analytics_name,
                    role="Analytics query engine",
                    purpose="Serve analytical queries over curated datasets.",
                    why=analytics_why,
                    advantages=["Fast OLAP queries", "Compact deployment", "SQL interface"],
                    limitations=[
                        "Limited transactional workload support",
                        "Data refresh pipeline needed",
                    ],
                    alternatives=analytics_alt,
                    compatibility=["Curated tables land here from the transformation pipeline"],
                    hosting_cost="Open-source; compute/storage costs depend on host.",
                    docs=analytics_docs,
                    confidence="medium",
                )
            )
            add(
                _rec(
                    category="testing",
                    name="pandera",
                    role="Data validation",
                    purpose="Validate schemas, types, and ranges on dataframes at pipeline boundaries.",
                    why="Data pipelines fail silently without schema checks; pandera adds explicit validation.",
                    advantages=[
                        "DataFrame schemas",
                        "Pytest integration",
                        "Clear validation errors",
                    ],
                    limitations=["Python-only", "Large datasets need sampling/streaming care"],
                    alternatives=[
                        ("Great Expectations", "Larger validation framework"),
                        ("Custom checks", "Lighter setup"),
                    ],
                    hosting_cost="Open-source (MIT).",
                    docs="https://pandera.readthedocs.io/",
                    confidence="medium",
                )
            )

    def _infrastructure(self, c: ProjectClassification, lower: str, add: Any) -> None:
        multi_service = (
            c.wants_backend
            or c.wants_rag
            or c.wants_cv
            or c.wants_iot
            or c.wants_realtime
            or c.wants_data_intensive
        )
        if c.wants_deploy or multi_service or c.preferred_hosting == "local":
            add(
                _rec(
                    category="infrastructure",
                    name="Docker Compose",
                    role="Local and deployment container orchestration",
                    purpose="Run the app, database, and supporting services with one reproducible configuration.",
                    why="The project has multiple services (app, database, and pipelines); Compose keeps local setup reproducible.",
                    advantages=[
                        "Reproducible environments",
                        "Simple multi-container setup",
                        "Works locally and on single servers",
                    ],
                    limitations=[
                        "Not a full cluster orchestrator",
                        "Secrets need careful handling",
                    ],
                    alternatives=[
                        ("Kubernetes", "Multi-node scaling"),
                        ("Podman Compose", "Rootless container alternative"),
                    ],
                    compatibility=[
                        "Pair with health checks and persistent volumes for database/uploads"
                    ],
                    hosting_cost="Free and open-source; runs on local hardware or a container host.",
                    docs="https://docs.docker.com/compose/",
                    confidence="high",
                )
            )
        if c.wants_deploy or multi_service:
            add(
                _rec(
                    category="infrastructure",
                    name="GitHub Actions",
                    role="CI/CD pipeline",
                    purpose="Run lint, tests, migrations checks, and builds on each push or pull request.",
                    why="Automated checks keep the architecture and tests from drifting as the project grows.",
                    advantages=["Integrated with GitHub", "Matrix builds", "Artifact publishing"],
                    limitations=[
                        "Hosted minutes limits depend on plan",
                        "Workflow security needs care",
                    ],
                    alternatives=[
                        ("GitLab CI", "GitLab-native pipelines"),
                        ("Local task runner", "Simpler for solo local work"),
                    ],
                    hosting_cost="Free tier for public repos; paid tiers depend on current GitHub pricing.",
                    docs="https://docs.github.com/en/actions",
                    confidence="high",
                )
            )
        if c.complexity != "low" or c.wants_iot or c.wants_realtime or c.wants_data_intensive:
            add(
                _rec(
                    category="infrastructure",
                    name="OpenTelemetry + structured logs",
                    role="Observability",
                    purpose="Emit traces, metrics, and structured logs with correlation IDs.",
                    why="Distributed services and pipelines need traceable failures and latency visibility.",
                    advantages=[
                        "Vendor-neutral standard",
                        "Correlates requests and jobs",
                        "Integrates with many backends",
                    ],
                    limitations=[
                        "Requires instrumentation work",
                        "Log volume needs retention rules",
                    ],
                    alternatives=[
                        ("Sentry", "Error tracking focused"),
                        ("Prometheus + Grafana", "Metrics dashboards"),
                    ],
                    hosting_cost="Open-source instrumentation; backend storage costs depend on provider.",
                    docs="https://opentelemetry.io/docs/",
                    confidence="medium",
                )
            )
        cloud_provider = next(
            (t for t in c.detected_technologies if t in ("AWS", "GCP", "Azure")), None
        )
        if cloud_provider:
            docs = {
                "AWS": "https://docs.aws.amazon.com/",
                "GCP": "https://cloud.google.com/docs",
                "Azure": "https://learn.microsoft.com/azure/",
            }[cloud_provider]
            add(
                _rec(
                    category="infrastructure",
                    name=cloud_provider,
                    role="Cloud hosting provider",
                    purpose="Host compute, managed database, storage, and secrets.",
                    why=f"{cloud_provider} was mentioned in the description.",
                    advantages=["Managed services", "Scalable infrastructure", "Managed secrets"],
                    limitations=["Costs scale with usage", "Provider-specific configuration"],
                    alternatives=[
                        ("Self-hosted server", "Lower recurring cost"),
                        ("Other cloud provider", "Compare regional needs"),
                    ],
                    hosting_cost="Usage-priced; check the provider's current pricing calculator.",
                    docs=docs,
                    confidence="medium",
                )
            )
        elif c.preferred_hosting == "cloud":
            add(
                _rec(
                    category="infrastructure",
                    name="Managed container platform",
                    role="Cloud runtime",
                    purpose="Deploy the API, frontend, and workers to a managed container host.",
                    why="Cloud hosting was requested; a container platform keeps deployment provider-flexible.",
                    advantages=["Managed scaling", "Rolling deployments", "TLS and domains"],
                    limitations=[
                        "Vendor options differ in free tiers and limits",
                        "Egress/bandwidth pricing varies",
                    ],
                    alternatives=[
                        ("Provider-specific serverless", "Automatic scaling"),
                        ("Single VM + Docker Compose", "Lower cost and control"),
                    ],
                    hosting_cost="Usage-priced; compare provider pricing before committing.",
                    docs="https://docs.docker.com/get-started/",
                    confidence="low",
                    uncertainty="No specific cloud provider was named; evaluate provider costs and data residency.",
                )
            )

    def _auth_security(self, c: ProjectClassification, lower: str, add: Any) -> None:
        sensitive = bool(
            re.search(r"\b(hipaa|phi|medical|patient|health|gdpr|financial|personal data)\b", lower)
        )
        if c.wants_auth:
            if "supabase" in c.detected_technologies:
                name, docs = "Supabase Auth", "https://supabase.com/docs/guides/auth"
                why = "Supabase was mentioned; its auth service provides sessions and OAuth providers."
                alternatives = [
                    ("Auth.js", "Self-managed auth library"),
                    ("Custom sessions", "Full control"),
                ]
            elif "auth0" in c.detected_technologies:
                name, docs = "Auth0", "https://auth0.com/docs"
                why = "Auth0 was mentioned; it provides hosted identity and OAuth."
                alternatives = [
                    ("Custom sessions", "No vendor dependency"),
                    ("OAuth provider directly", "Fewer layers"),
                ]
            elif re.search(r"\b(oauth|oidc|sso|google sign[- ]?in)\b", lower):
                name, docs = (
                    "OAuth 2.0 / OIDC",
                    "https://openid.net/specs/openid-connect-core-1_0.html",
                )
                why = "An OAuth/OIDC flow was requested; a standard authorisation server avoids custom credential handling."
                alternatives = [
                    ("Auth.js", "Ready-made OAuth integration"),
                    ("Supabase Auth", "Hosted auth with providers"),
                ]
            elif "jwt" in c.detected_technologies or re.search(r"\bjwt\b", lower):
                name, docs = (
                    "JWT access + refresh tokens",
                    "https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html",
                )
                why = "JWT was requested; short-lived access tokens with refresh rotation support stateless APIs."
                alternatives = [
                    ("Session cookies", "Simpler revocation"),
                    ("OAuth provider", "Managed identity"),
                ]
            else:
                name, docs = (
                    "Server-side sessions with HttpOnly cookies",
                    "https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html",
                )
                why = "The project needs sign-in and user scoping; HttpOnly session cookies are simple and easy to revoke."
                alternatives = [
                    ("JWT access/refresh tokens", "Stateless API auth"),
                    ("Auth.js", "Library-managed sessions"),
                    ("Supabase Auth", "Hosted identity"),
                ]
            add(
                _rec(
                    category="auth_security",
                    name=name,
                    role="Authentication",
                    purpose="Register and sign in users, verify sessions, and scope data to the owner.",
                    why=why,
                    advantages=[
                        "Well-understood flow",
                        "Password hashing with a strong KDF",
                        "Session revocation",
                    ],
                    limitations=[
                        "Needs CSRF protection for cookie flows",
                        "Password reset and verification flows must be built",
                    ],
                    alternatives=alternatives,
                    compatibility=["Add RBAC checks when multiple roles or organisations exist"],
                    hosting_cost="Open-source/custom: no licence fee; hosted identity providers may charge per user.",
                    docs=docs,
                    confidence="high",
                )
            )
            if any(
                re.search(
                    r"\b(role|rbac|admin|multi[- ]?(?:tenant|organi[sz]ation)|organization)\b",
                    f,
                    re.I,
                )
                for f in [*c.features, *c.auth_requirements, *c.technical_constraints]
            ) or re.search(r"\b(rbac|roles?|organi[sz]ations?|multi[- ]?tenant)\b", lower):
                add(
                    _rec(
                        category="auth_security",
                        name="Role-based access control (RBAC)",
                        role="Authorisation",
                        purpose="Restrict each endpoint and query by role and organisation membership.",
                        why="Different user roles and multi-organisation data require explicit server-side permission checks.",
                        advantages=[
                            "Central permission rules",
                            "Testable access matrix",
                            "Least privilege",
                        ],
                        limitations=[
                            "Role explosion needs review",
                            "Every query must enforce scope",
                        ],
                        alternatives=[
                            ("Attribute-based access control", "Finer-grained policies"),
                            ("Row-level security in PostgreSQL", "Database-enforced isolation"),
                        ],
                        compatibility=[
                            "Enforce in backend services and database filters, not only in the UI"
                        ],
                        hosting_cost="No licence cost.",
                        docs="https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html",
                        confidence="high",
                    )
                )
        if sensitive:
            add(
                _rec(
                    category="auth_security",
                    name="Audit logging and encryption",
                    role="Data protection",
                    purpose="Record sensitive actions and encrypt data in transit and at rest.",
                    why="Sensitive or regulated data was mentioned; audit trails and encryption reduce privacy and compliance risk.",
                    advantages=[
                        "Traceable access",
                        "Protects stored data",
                        "Supports compliance reviews",
                    ],
                    limitations=[
                        "Key management adds work",
                        "Logs must not store secrets or raw sensitive data",
                    ],
                    alternatives=[
                        ("Managed KMS", "Outsourced key management"),
                        ("Application-level field encryption", "Extra control for specific fields"),
                    ],
                    compatibility=["Use TLS at the reverse proxy and database encryption at rest"],
                    hosting_cost="TLS is free with public certificate tools; KMS costs depend on provider.",
                    docs="https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html",
                    confidence="medium",
                )
            )

    def _integrations(self, c: ProjectClassification, lower: str, add: Any) -> None:
        known: list[tuple[str, str, str]] = [
            ("Stripe", "https://docs.stripe.com/", "payments and billing"),
            ("GitHub", "https://docs.github.com/en/rest", "repository integration"),
            ("Slack", "https://api.slack.com/docs", "notifications"),
            ("Twilio", "https://www.twilio.com/docs", "messaging"),
        ]
        for name, docs, purpose in known:
            if name.lower() in lower:
                add(
                    _rec(
                        category="integrations",
                        name=f"{name} API",
                        role="External service integration",
                        purpose=f"Integrate {name} for {purpose}.",
                        why=f"{name} was mentioned in the description.",
                        advantages=["Hosted capability", "Official SDKs", "Webhook support"],
                        limitations=["API key management", "Rate limits and vendor outages"],
                        alternatives=[
                            ("Direct provider API", "Fewer wrapper layers"),
                            ("Self-hosted alternative", "More control, more work"),
                        ],
                        compatibility=[
                            "Call through a server-side adapter and verify webhook signatures"
                        ],
                        hosting_cost="Vendor pricing depends on usage; check current provider rates.",
                        docs=docs,
                        confidence="medium",
                    )
                )

    # ------------------------------------------------------------------ #
    # Validation and decisions
    # ------------------------------------------------------------------ #
    def validate(
        self,
        recommendations: list[TechnologyRecommendation],
        classification: ProjectClassification,
    ) -> StackCompatibilityReport:
        """Deterministically detect missing, duplicate, and incompatible choices."""
        active = [r for r in recommendations if r.status not in ("rejected", "replaced")]
        by_cat: dict[str, list[TechnologyRecommendation]] = {}
        for rec in active:
            by_cat.setdefault(rec.category, []).append(rec)
        names = {r.name.lower() for r in active}
        issues: list[str] = []
        notes: list[str] = []

        def has_name(fragment: str) -> bool:
            return any(fragment.lower() in name for name in names)

        if classification.wants_frontend and not any(
            "framework" in r.role.lower() for r in by_cat.get("frontend", [])
        ):
            issues.append("Frontend requirement has no active frontend framework.")
        if classification.wants_backend and not any(
            "framework" in r.role.lower() for r in by_cat.get("backend", [])
        ):
            issues.append("Backend requirement has no active backend framework.")
        if classification.wants_database and not by_cat.get("database"):
            issues.append("Persistence requirement has no active database technology.")
        if classification.wants_rag:
            if not by_cat.get("vector_database"):
                issues.append("RAG requirement has no active vector search technology.")
            if not any(
                r.role.lower() in {"embedding model", "local llm runtime", "hosted llm inference"}
                for r in by_cat.get("ai_ml", [])
            ):
                issues.append("RAG requirement needs an embedding and language model choice.")
        if classification.wants_cv and not any(
            r.name.lower() in {"pytorch", "tensorflow"} for r in by_cat.get("ai_ml", [])
        ):
            issues.append("Computer vision requirement has no deep-learning framework.")
        if classification.wants_ml and not by_cat.get("ai_ml"):
            issues.append("Machine learning requirement has no ML framework.")
        if classification.wants_iot and not (
            has_name("mosquitto") or has_name("mqtt") or has_name("emqx")
        ):
            issues.append("IoT requirement has no MQTT broker or device messaging technology.")
        if classification.wants_realtime and not (
            any("websocket" in r.name.lower() for r in active)
            or any("socket.io" in r.name.lower() for r in active)
        ):
            issues.append("Real-time requirement has no WebSocket or realtime transport.")
        if classification.wants_auth and not by_cat.get("auth_security"):
            issues.append("Authentication requirement has no active auth technology.")

        # Incompatibility checks
        if has_name("sqlalchemy") and has_name("mongodb"):
            issues.append("SQLAlchemy is incompatible with the selected MongoDB primary database.")
        if has_name("mongoose") and not (
            has_name("node.js") or has_name("express") or has_name("nestjs")
        ):
            issues.append("Mongoose requires a Node.js backend.")
        if has_name("pgvector") and not has_name("postgres"):
            issues.append("pgvector requires PostgreSQL as the primary database.")
        if has_name("yjs") and not (
            any("websocket" in r.name.lower() for r in active)
            or any("socket.io" in r.name.lower() for r in active)
        ):
            issues.append("Shared-state CRDT sync requires a realtime transport.")

        # Duplicate responsibilities (same category + same role)
        seen_roles: set[tuple[str, str]] = set()
        for rec in active:
            key = (rec.category, rec.role.lower())
            if key in seen_roles:
                issues.append(f"Duplicate technology responsibility: {rec.role} ({rec.category}).")
            seen_roles.add(key)

        for cat in sorted({r.category for r in active}):
            notes.append(f"{cat}: {', '.join(r.name for r in active if r.category == cat)}")
        return StackCompatibilityReport(
            compatible=not issues,
            issues=issues,
            notes=notes,
        )

    def apply_decisions(
        self,
        stack: TechStackPlan,
        decisions: list[StackDecisionInput],
        classification: ProjectClassification,
    ) -> TechStackPlan:
        """Apply accept/reject/replace choices and recompute compatibility."""
        recs = [r.model_copy(deep=True) for r in stack.recommendations]
        history = [dict(item) for item in stack.decision_history]
        for decision in decisions:
            active_targets = [
                r
                for r in recs
                if r.category == decision.category and r.status not in ("rejected", "replaced")
            ]
            if decision.name:
                active_targets = [
                    r for r in active_targets if r.name.lower() == decision.name.lower()
                ]
            if not active_targets:
                raise ValidationFailedError(
                    "No active technology recommendation matches the decision.",
                    details={"category": decision.category, "name": decision.name},
                )
            target = active_targets[0]
            history.append(
                {
                    "category": decision.category,
                    "name": target.name,
                    "decision": decision.decision,
                    "replacement_name": decision.replacement_name or "",
                    "reason": decision.reason,
                }
            )
            if decision.decision == "accept":
                target.status = "accepted"
            elif decision.decision == "reject":
                target.status = "rejected"
            else:
                replacement = (decision.replacement_name or "").strip()
                if not replacement:
                    raise ValidationFailedError(
                        "A replacement technology name is required for a replace decision.",
                        details={"category": decision.category, "name": target.name},
                    )
                alt = next(
                    (a for a in target.alternatives if a.name.lower() == replacement.lower()),
                    None,
                )
                target.status = "replaced"
                target.replacement_name = replacement
                new_rec = _rec(
                    category=target.category,
                    name=replacement,
                    role=target.role,
                    purpose=target.purpose,
                    why=(
                        alt.why
                        if alt is not None and alt.why
                        else f"User-selected replacement for {target.name}."
                    ),
                    advantages=[],
                    limitations=[
                        "User-selected replacement; validate library compatibility and hosting needs."
                    ],
                    alternatives=[(target.name, "Previous recommendation")],
                    compatibility=[],
                    hosting_cost="Check the replacement's licence, hosting, and cost before adoption.",
                    docs=None,
                    confidence="low",
                    uncertainty="Selected by the user; compatibility and costs were not independently verified.",
                )
                new_rec.id = f"{target.category}-{_slug(replacement)}-replacement"
                new_rec.status = "accepted"
                new_rec.replaced_from = target.name
                recs = [r for r in recs if r.id != new_rec.id]
                recs.append(new_rec)
        compatibility = self.validate(recs, classification)
        return TechStackPlan(
            recommendations=recs,
            compatibility=compatibility,
            decision_history=history,
        )
