"""Sandboxed Execution Runtime restricted strictly to an authorized project root."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from mind.domain.errors import ForbiddenError, ValidationFailedError

_BLOCKED_FILENAMES = {".env", ".env.local", ".env.production", "id_rsa", "id_ed25519"}
_ALLOWED_CHECK_COMMANDS: dict[str, list[str]] = {
    "pytest_unit": ["python", "-m", "pytest", "tests/unit", "-q"],
    "tsc": ["npx", "tsc", "--noEmit"],
}


class SandboxedExecutionRuntime:
    """Executes bounded file and verification operations inside an authorized project root."""

    def __init__(self, project_root: str | Path) -> None:
        self._root = Path(project_root).resolve()
        if not self._root.is_dir():
            raise ValidationFailedError(f"Authorized project root does not exist: {project_root}")

    @property
    def root(self) -> Path:
        return self._root

    def resolve_safe_path(self, relative_path: str) -> Path:
        """Resolve relative_path inside project_root; block traversal and secret files."""
        cleaned = relative_path.strip().lstrip("/\\")
        candidate = (self._root / cleaned).resolve()
        try:
            candidate.relative_to(self._root)
        except ValueError as exc:
            raise ForbiddenError(
                "Path traversal outside authorized project root is forbidden.",
                details={"path": relative_path},
            ) from exc

        name = candidate.name.lower()
        if name in _BLOCKED_FILENAMES or name.startswith(".env.") or name.endswith((".pem", ".key")):
            raise ForbiddenError(
                "Access to secret or environment files is forbidden.",
                details={"path": relative_path},
            )
        return candidate

    def list_files(self, relative_dir: str = ".", *, limit: int = 100) -> list[str]:
        """List non-secret relative file paths inside project_root."""
        base = self.resolve_safe_path(relative_dir)
        if not base.is_dir():
            return []
        out: list[str] = []
        for path in base.rglob("*"):
            if not path.is_file():
                continue
            rel = path.relative_to(self._root)
            if any(p in {".git", "node_modules", ".venv", "__pycache__"} for p in rel.parts):
                continue
            if path.name.lower() in _BLOCKED_FILENAMES or path.name.startswith(".env."):
                continue
            out.append(rel.as_posix())
            if len(out) >= limit:
                break
        return sorted(out)

    def read_file(self, relative_path: str, *, max_chars: int = 12000) -> str:
        """Read a non-secret file inside project_root."""
        target = self.resolve_safe_path(relative_path)
        if not target.is_file():
            raise ValidationFailedError(f"File not found: {relative_path}")
        return target.read_text(encoding="utf-8", errors="replace")[:max_chars]

    def run_allowed_check(self, check_name: str, *, timeout_seconds: float = 30.0) -> dict[str, Any]:
        """Run an allow-listed verification command (never arbitrary shell)."""
        cmd = _ALLOWED_CHECK_COMMANDS.get(check_name)
        if cmd is None:
            raise ForbiddenError(
                f"Command '{check_name}' is not in the allow-listed verification set.",
                details={"allowed": sorted(_ALLOWED_CHECK_COMMANDS.keys())},
            )
        proc = subprocess.run(
            cmd,
            cwd=str(self._root),
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            shell=False,
        )
        return {
            "check": check_name,
            "exit_code": proc.returncode,
            "passed": proc.returncode == 0,
            "stdout": proc.stdout[-2000:],
            "stderr": proc.stderr[-2000:],
        }
