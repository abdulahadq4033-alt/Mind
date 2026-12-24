"""Unit tests for MarkItDown document ingestion and DeepEval rubric metric."""

from __future__ import annotations

import json

import pytest
from deepeval.test_case import LLMTestCase
from evals.deepeval_scorer import MindProposalMetric

from mind.domain.errors import ValidationFailedError
from mind.ingestion.converter import convert_document_to_markdown


def test_markitdown_converts_html_and_bounds_output() -> None:
    """MarkItDown converts HTML specs to Markdown and respects max_chars."""
    html = b"<h1>Auth Spec</h1><p>Users log in with OAuth2.</p>"
    doc = convert_document_to_markdown(filename="spec.html", content_bytes=html, max_chars=200)
    assert "Auth Spec" in doc.markdown
    assert "OAuth2" in doc.markdown
    assert doc.truncated is False

    long_md = ("# Title\n" + ("word " * 200)).encode("utf-8")
    bounded = convert_document_to_markdown(filename="long.md", content_bytes=long_md, max_chars=100)
    assert bounded.char_count == 100
    assert bounded.truncated is True

    with pytest.raises(ValidationFailedError):
        convert_document_to_markdown(filename="empty.txt", content_bytes=b"")


def test_deepeval_mind_proposal_metric_scores_valid_and_invalid() -> None:
    """MindProposalMetric scores valid drafts 1.0 and invalid outputs 0.0 offline."""
    metric = MindProposalMetric()
    valid_json = json.dumps(
        {
            "rationale": "Add login requirement",
            "operations": [
                {
                    "op": "create_node",
                    "key": "REQ-1",
                    "type": "requirement",
                    "title": "Member login",
                }
            ],
        }
    )
    tc_ok = LLMTestCase(input="Add login requirement", actual_output=valid_json)
    assert metric.measure(tc_ok) == 1.0
    assert metric.is_successful() is True

    tc_bad = LLMTestCase(input="Add login requirement", actual_output='{"rationale": "bad"}')
    assert metric.measure(tc_bad) == 0.0
    assert metric.is_successful() is False
