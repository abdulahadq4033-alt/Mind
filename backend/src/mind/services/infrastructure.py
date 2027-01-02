"""Infrastructure engineering domain service: 3D topology, NetworkX analysis, IaC parser & generator."""

from __future__ import annotations

import re
import uuid
from typing import Any

import networkx as nx
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.models import Project
from mind.repositories.projects import ProjectRepository

INFRA_LAYERS: tuple[str, ...] = (
    "application",
    "compute",
    "data",
    "networking",
    "storage",
    "deployment",
    "external",
)


def _derive_default_blueprint(project: Project) -> dict[str, Any]:
    """Conditionally derive an infrastructure blueprint from the project's actual stack/category."""
    state = dict(project.workspace_state or {})
    planning = state.get("planning") if isinstance(state.get("planning"), dict) else {}
    category = (project.category or str(planning.get("category") or "")).lower()
    items = state.get("items") if isinstance(state.get("items"), list) else []
    desc = (project.description or "").lower()

    is_frontend_only = category == "frontend_application" and not any(
        isinstance(i, dict) and i.get("type") in {"database", "backend", "api"} for i in items
    )

    resources: list[dict[str, Any]] = []
    connections: list[dict[str, Any]] = []

    if is_frontend_only:
        resources = [
            {
                "id": "infra-cdn",
                "name": "Edge CDN & Static Hosting",
                "resource_type": "frontend_hosting",
                "layer": "networking",
                "status": "proposed",
                "provider": "Vercel / Cloudflare",
                "description": "Serves static React/Next.js assets over HTTPS with global edge caching.",
                "config": {"https": True, "caching": "immutable-assets"},
                "env_vars": ["NEXT_PUBLIC_SITE_URL"],
                "security_notes": "Enforce HTTPS/HSTS and CSP headers.",
                "position_3d": {"x": 0, "y": 40, "z": 0},
            },
            {
                "id": "infra-dns",
                "name": "DNS & TLS Certificate",
                "resource_type": "firewall",
                "layer": "networking",
                "status": "proposed",
                "provider": "Managed DNS",
                "description": "Routes custom domain traffic to edge hosting.",
                "config": {"tls": "1.3"},
                "env_vars": [],
                "security_notes": "DNSSEC enabled.",
                "position_3d": {"x": -90, "y": 40, "z": 0},
            },
        ]
        connections = [
            {
                "id": "ic-1",
                "source": "infra-dns",
                "target": "infra-cdn",
                "protocol": "HTTPS",
                "port": 443,
                "kind": "traffic",
            }
        ]
        return {"resources": resources, "connections": connections, "source": "conditional_derived"}

    # Full-stack / Backend / MERN / AI baseline (never overengineered with K8s unless requested)
    resources.append(
        {
            "id": "infra-proxy",
            "name": "Nginx Reverse Proxy",
            "resource_type": "reverse_proxy",
            "layer": "networking",
            "status": "proposed",
            "provider": "Nginx",
            "description": "Terminates TLS and routes traffic between frontend and backend API.",
            "config": {"listen": 443, "rate_limit": "100r/s"},
            "env_vars": ["ALLOWED_ORIGINS"],
            "security_notes": "Enforce TLS and request size limits.",
            "position_3d": {"x": -130, "y": 30, "z": 0},
        }
    )
    resources.append(
        {
            "id": "infra-fe",
            "name": "Frontend App Server",
            "resource_type": "frontend_hosting",
            "layer": "application",
            "status": "proposed",
            "provider": "Node / Static CDN",
            "description": "Hosts the React/Next.js client application.",
            "config": {"port": 3000},
            "env_vars": ["NEXT_PUBLIC_API_URL"],
            "security_notes": "No server-side secrets in client bundle.",
            "position_3d": {"x": -40, "y": 70, "z": 35},
        }
    )
    resources.append(
        {
            "id": "infra-be",
            "name": "Backend API Container",
            "resource_type": "backend_server",
            "layer": "compute",
            "status": "proposed",
            "provider": "Docker",
            "description": "Runs the FastAPI / Express REST API and domain services.",
            "config": {"port": 8000, "healthcheck": "/health"},
            "env_vars": ["DATABASE_URL", "JWT_SECRET"],
            "security_notes": "Run as non-root user; validate all inputs.",
            "position_3d": {"x": 40, "y": 20, "z": 0},
        }
    )
    connections.extend(
        [
            {"id": "ic-1", "source": "infra-proxy", "target": "infra-fe", "protocol": "HTTP", "port": 3000, "kind": "traffic"},
            {"id": "ic-2", "source": "infra-proxy", "target": "infra-be", "protocol": "HTTP", "port": 8000, "kind": "traffic"},
            {"id": "ic-3", "source": "infra-fe", "target": "infra-be", "protocol": "REST/JSON", "port": 8000, "kind": "traffic"},
        ]
    )

    has_db = "mongo" in desc or "postgres" in desc or "mern" in category or any(
        isinstance(i, dict) and i.get("type") == "database" for i in items
    )
    if has_db:
        is_mongo = "mongo" in desc or "mern" in category
        resources.append(
            {
                "id": "infra-db",
                "name": "MongoDB Primary" if is_mongo else "PostgreSQL Primary",
                "resource_type": "database_server",
                "layer": "data",
                "status": "proposed",
                "provider": "MongoDB" if is_mongo else "PostgreSQL 17",
                "description": "Persistent database instance on private subnet with volume backups.",
                "config": {"port": 27017 if is_mongo else 5432, "persistent_volume": True},
                "env_vars": ["DATABASE_URL"],
                "security_notes": "Bind to private network only; encrypted at rest.",
                "position_3d": {"x": 140, "y": -20, "z": -30},
            }
        )
        connections.append(
            {
                "id": "ic-4",
                "source": "infra-be",
                "target": "infra-db",
                "protocol": "Mongo" if is_mongo else "TCP/PG",
                "port": 27017 if is_mongo else 5432,
                "kind": "data",
            }
        )

    if "redis" in desc or "cache" in desc:
        resources.append(
            {
                "id": "infra-redis",
                "name": "Redis Cache",
                "resource_type": "redis_cache",
                "layer": "data",
                "status": "proposed",
                "provider": "Redis 7",
                "description": "In-memory cache and rate-limit store.",
                "config": {"port": 6379, "maxmemory_policy": "allkeys-lru"},
                "env_vars": ["REDIS_URL"],
                "security_notes": "Require password auth; private subnet only.",
                "position_3d": {"x": 110, "y": 50, "z": 45},
            }
        )
        connections.append(
            {"id": "ic-redis", "source": "infra-be", "target": "infra-redis", "protocol": "RESP", "port": 6379, "kind": "cache"}
        )

    if "ci" in desc or "github" in desc or "docker" in desc:
        resources.append(
            {
                "id": "infra-cicd",
                "name": "CI/CD Build & Test Runner",
                "resource_type": "cicd_runner",
                "layer": "deployment",
                "status": "proposed",
                "provider": "GitHub Actions",
                "description": "Runs automated tests, builds container images, and validates deployments.",
                "config": {"triggers": ["push", "pull_request"]},
                "env_vars": [],
                "security_notes": "Use OIDC / scoped deploy tokens.",
                "position_3d": {"x": -40, "y": -60, "z": -50},
            }
        )
        connections.append(
            {"id": "ic-cicd", "source": "infra-cicd", "target": "infra-be", "protocol": "Deploy", "port": 0, "kind": "deploy"}
        )

    return {"resources": resources, "connections": connections, "source": "conditional_derived"}


def parse_docker_compose(yaml_text: str) -> dict[str, Any]:
    """Parse docker-compose.yml services, ports, volumes, and depends_on deterministically."""
    lines = yaml_text.splitlines()
    resources: list[dict[str, Any]] = []
    connections: list[dict[str, Any]] = []
    in_services = False
    current_svc: dict[str, Any] | None = None
    svc_indent = -1
    sub_section: str | None = None

    for raw in lines:
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        if stripped == "services:":
            in_services = True
            continue
        if in_services and indent == 0 and stripped.endswith(":"):
            in_services = False
            current_svc = None
            continue
        if not in_services:
            continue

        if svc_indent == -1 or indent <= svc_indent:
            if stripped.endswith(":"):
                svc_name = stripped[:-1].strip()
                svc_indent = indent
                sub_section = None
                current_svc = {
                    "id": f"compose-{svc_name}",
                    "name": svc_name,
                    "resource_type": "database_server" if "postgres" in svc_name or "mongo" in svc_name else ("redis_cache" if "redis" in svc_name else "docker_container"),
                    "layer": "data" if any(k in svc_name for k in ("db", "postgres", "mongo", "redis")) else "compute",
                    "status": "configured",
                    "provider": "Docker Compose",
                    "description": f"Docker Compose service '{svc_name}'.",
                    "config": {"ports": [], "volumes": [], "depends_on": []},
                    "env_vars": [],
                    "security_notes": "Parsed from docker-compose.yml.",
                    "position_3d": {"x": len(resources) * 110 - 110, "y": 0, "z": 0},
                }
                resources.append(current_svc)
            continue

        if current_svc is None:
            continue

        if stripped.startswith("image:"):
            current_svc["config"]["image"] = stripped.split(":", 1)[1].strip()
            sub_section = None
        elif stripped in {"ports:", "volumes:", "depends_on:", "environment:"}:
            sub_section = stripped[:-1]
        elif stripped.startswith("-") and sub_section in {"ports", "volumes", "depends_on"}:
            val = stripped[1:].strip().strip("'\"")
            current_svc["config"][sub_section].append(val)
            if sub_section == "depends_on":
                connections.append(
                    {
                        "id": f"dep-{current_svc['name']}-{val}",
                        "source": current_svc["id"],
                        "target": f"compose-{val}",
                        "protocol": "Docker Network",
                        "port": 0,
                        "kind": "network",
                    }
                )
        elif sub_section == "environment" and "=" in stripped:
            env_key = stripped.split("=", 1)[0].lstrip("- ").strip()
            current_svc["env_vars"].append(env_key)

    if not resources:
        raise ValidationFailedError("No services found in docker-compose.yml.")
    return {"resources": resources, "connections": connections, "source": "parsed_docker_compose"}


class InfrastructureService:
    """Manages persisted infrastructure blueprints, NetworkX topology analysis, and IaC."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def get_blueprint(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> dict[str, Any]:
        """Return persisted infrastructure blueprint (or derive & persist on first access)."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        state = dict(project.workspace_state or {})
        bp = state.get("infrastructure_blueprint")
        if not isinstance(bp, dict) or not isinstance(bp.get("resources"), list):
            bp = _derive_default_blueprint(project)
            state["infrastructure_blueprint"] = bp
            project.workspace_state = state
            self._session.commit()
        analysis = self.analyze_topology(bp)
        return {**bp, "analysis": analysis}

    def save_blueprint(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        resources: list[dict[str, Any]],
        connections: list[dict[str, Any]],
        source: str = "user_edited",
    ) -> dict[str, Any]:
        """Persist validated infrastructure resources and connections."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        ids = {str(r.get("id")) for r in resources if r.get("id")}
        clean_conns = [
            c for c in connections
            if str(c.get("source")) in ids and str(c.get("target")) in ids and c.get("source") != c.get("target")
        ]
        bp = {"resources": resources, "connections": clean_conns, "source": source}
        state = dict(project.workspace_state or {})
        state["infrastructure_blueprint"] = bp
        project.workspace_state = state
        self._session.commit()
        return {**bp, "analysis": self.analyze_topology(bp)}

    def analyze_topology(self, blueprint: dict[str, Any]) -> dict[str, Any]:
        """Run NetworkX topology & single-point-of-failure analysis."""
        graph = nx.DiGraph()
        resources = blueprint.get("resources") or []
        connections = blueprint.get("connections") or []
        by_id = {str(r["id"]): r for r in resources if r.get("id")}
        for rid in by_id:
            graph.add_node(rid)
        for c in connections:
            src, tgt = str(c.get("source", "")), str(c.get("target", ""))
            if src in by_id and tgt in by_id and src != tgt:
                graph.add_edge(src, tgt)

        cycles = [list(c) for c in nx.simple_cycles(graph)]
        spofs = [
            {"id": nid, "name": by_id[nid]["name"], "in_degree": graph.in_degree(nid)}
            for nid in graph.nodes()
            if graph.in_degree(nid) >= 2
        ]
        return {
            "resource_count": len(resources),
            "connection_count": graph.number_of_edges(),
            "cycles": cycles,
            "single_points_of_failure": spofs,
        }

    def generate_iac(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, target: str) -> dict[str, Any]:
        """Generate implementation-ready IaC configuration with secret placeholders."""
        bp = self.get_blueprint(workspace_id=workspace_id, project_id=project_id)
        resources = bp.get("resources", [])
        target_norm = target.strip().lower()

        if target_norm in {"docker-compose", "docker_compose", "compose"}:
            lines = ["services:"]
            for r in resources:
                slug = re.sub(r"[^a-z0-9_]+", "_", r["name"].lower()).strip("_") or "service"
                rtype = r.get("resource_type", "")
                if rtype == "database_server":
                    lines.extend([f"  {slug}:", "    image: postgres:17", "    environment:", "      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}", "    ports:", "      - \"5432:5432\""])
                elif rtype == "redis_cache":
                    lines.extend([f"  {slug}:", "    image: redis:7-alpine", "    ports:", "      - \"6379:6379\""])
                elif rtype in {"backend_server", "frontend_hosting", "reverse_proxy", "docker_container"}:
                    port = (r.get("config") or {}).get("port", 8000)
                    lines.extend([f"  {slug}:", "    build: .", "    ports:", f"      - \"{port}:{port}\""])
            content = "\n".join(lines) + "\n"
            return {"target": "docker-compose.yml", "content": content, "valid": len(lines) > 1}

        if target_norm == "nginx":
            content = (
                "server {\n"
                "  listen 80;\n"
                "  location /api/ {\n"
                "    proxy_pass http://backend:8000;\n"
                "  }\n"
                "  location / {\n"
                "    proxy_pass http://frontend:3000;\n"
                "  }\n"
                "}\n"
            )
            return {"target": "nginx.conf", "content": content, "valid": True}

        if target_norm in {"env", "dotenv"}:
            env_vars = sorted({v for r in resources for v in r.get("env_vars", []) if v})
            content = "\n".join(f"{k}=your-{k.lower()}-here" for k in env_vars) + "\n"
            return {"target": ".env.example", "content": content, "valid": True}

        raise ValidationFailedError(f"Unsupported IaC target '{target}'. Use docker-compose, nginx, or env.")

    def apply_nl_modification(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, instruction: str
    ) -> dict[str, Any]:
        """Apply natural-language infrastructure modification and persist to blueprint."""
        bp = self.get_blueprint(workspace_id=workspace_id, project_id=project_id)
        resources = list(bp["resources"])
        connections = list(bp["connections"])
        lower = instruction.lower()
        actions: list[str] = []

        backend_id = next(
            (r["id"] for r in resources if r.get("resource_type") in {"backend_server", "docker_container"}),
            resources[0]["id"] if resources else None,
        )

        if "redis" in lower and not any(r.get("resource_type") == "redis_cache" for r in resources):
            rid = "infra-redis"
            resources.append(
                {
                    "id": rid,
                    "name": "Redis Cache",
                    "resource_type": "redis_cache",
                    "layer": "data",
                    "status": "proposed",
                    "provider": "Redis 7",
                    "description": "In-memory cache and rate-limit store added via Mind assistant.",
                    "config": {"port": 6379, "maxmemory_policy": "allkeys-lru"},
                    "env_vars": ["REDIS_URL"],
                    "security_notes": "Require password auth; private subnet only.",
                    "position_3d": {"x": 120, "y": 60, "z": 50},
                }
            )
            if backend_id:
                connections.append(
                    {"id": f"ic-{rid}", "source": backend_id, "target": rid, "protocol": "RESP", "port": 6379, "kind": "cache"}
                )
            actions.append("Added Redis Cache connected to backend")

        if "load balancer" in lower and not any(r.get("resource_type") == "load_balancer" for r in resources):
            rid = "infra-lb"
            resources.append(
                {
                    "id": rid,
                    "name": "Application Load Balancer",
                    "resource_type": "load_balancer",
                    "layer": "networking",
                    "status": "proposed",
                    "provider": "Managed ALB",
                    "description": "Distributes inbound HTTPS traffic across compute instances.",
                    "config": {"port": 443, "healthcheck": "/health"},
                    "env_vars": [],
                    "security_notes": "TLS 1.3 termination.",
                    "position_3d": {"x": -180, "y": 40, "z": 0},
                }
            )
            if backend_id:
                connections.append(
                    {"id": f"ic-{rid}", "source": rid, "target": backend_id, "protocol": "HTTPS", "port": 443, "kind": "traffic"}
                )
            actions.append("Added Application Load Balancer")

        if "docker" in lower and not any(r.get("provider") == "Docker" for r in resources):
            for r in resources:
                if r.get("resource_type") == "backend_server":
                    r["provider"] = "Docker"
            actions.append("Configured Docker containerization on backend service")

        if not actions:
            return {
                "modified": False,
                "summary": "No structural infrastructure change applied; use 'Add Redis', 'Add load balancer', or 'Introduce Docker'.",
                "blueprint": bp,
            }

        saved = self.save_blueprint(
            workspace_id=workspace_id,
            project_id=project_id,
            resources=resources,
            connections=connections,
            source="ai_modified",
        )
        return {"modified": True, "summary": "; ".join(actions), "blueprint": saved}
