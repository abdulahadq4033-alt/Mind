"""Minimal human approval CLI (P-002) using ProposalService."""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from collections.abc import Sequence

from sqlalchemy.orm import Session, sessionmaker

from mind.domain.errors import MindError
from mind.repositories.db import create_db_engine, create_session_factory
from mind.services.proposals import ProposalService


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="mind-cli", description="Mind human approval CLI")
    subparsers = parser.add_subparsers(dest="resource", required=True)

    proposals_parser = subparsers.add_parser("proposals", help="Manage change proposals")
    prop_sub = proposals_parser.add_subparsers(dest="action", required=True)

    list_p = prop_sub.add_parser("list", help="List proposals")
    list_p.add_argument("--workspace-id", required=True)
    list_p.add_argument("--project-id", required=True)
    list_p.add_argument("--status", default=None)

    approve_p = prop_sub.add_parser("approve", help="Approve a pending proposal")
    approve_p.add_argument("--workspace-id", required=True)
    approve_p.add_argument("--project-id", required=True)
    approve_p.add_argument("--proposal-id", required=True)
    approve_p.add_argument("--decided-by", required=True)
    approve_p.add_argument("--comment", default=None)

    reject_p = prop_sub.add_parser("reject", help="Reject a pending proposal")
    reject_p.add_argument("--workspace-id", required=True)
    reject_p.add_argument("--project-id", required=True)
    reject_p.add_argument("--proposal-id", required=True)
    reject_p.add_argument("--decided-by", required=True)
    reject_p.add_argument("--comment", default=None)

    return parser


def run_cli(
    argv: Sequence[str] | None = None,
    *,
    session_factory: sessionmaker[Session] | None = None,
) -> int:
    """Execute the approval CLI and write JSON output to stdout/stderr."""
    parser = _build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)

    factory = session_factory or create_session_factory(create_db_engine())
    try:
        ws_id = uuid.UUID(args.workspace_id)
        proj_id = uuid.UUID(args.project_id)
        with factory() as session:
            svc = ProposalService(session)
            if args.resource == "proposals" and args.action == "list":
                items, _ = svc.list_proposals(
                    workspace_id=ws_id,
                    project_id=proj_id,
                    status=args.status,
                )
                payload = [
                    {
                        "id": str(p.id),
                        "base_revision": p.base_revision,
                        "status": p.status,
                        "actor": p.actor,
                        "rationale": p.rationale,
                    }
                    for p in items
                ]
                print(json.dumps({"proposals": payload}, indent=2))
                return 0

            prop_id = uuid.UUID(args.proposal_id)
            if args.resource == "proposals" and args.action == "approve":
                proposal, approval, revision = svc.approve_proposal(
                    workspace_id=ws_id,
                    project_id=proj_id,
                    proposal_id=prop_id,
                    decided_by=args.decided_by,
                    comment=args.comment,
                )
                print(
                    json.dumps(
                        {
                            "proposal_id": str(proposal.id),
                            "status": proposal.status,
                            "decision": approval.decision,
                            "revision": revision.number,
                        },
                        indent=2,
                    )
                )
                return 0

            if args.resource == "proposals" and args.action == "reject":
                proposal, approval = svc.reject_proposal(
                    workspace_id=ws_id,
                    project_id=proj_id,
                    proposal_id=prop_id,
                    decided_by=args.decided_by,
                    comment=args.comment,
                )
                print(
                    json.dumps(
                        {
                            "proposal_id": str(proposal.id),
                            "status": proposal.status,
                            "decision": approval.decision,
                        },
                        indent=2,
                    )
                )
                return 0
    except (MindError, ValueError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        return 1
    return 1


def main() -> None:
    """Console script entrypoint."""
    raise SystemExit(run_cli())
