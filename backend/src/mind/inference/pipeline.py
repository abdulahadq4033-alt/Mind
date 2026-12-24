"""Inference pipeline: routing -> provider -> schema validation (1 repair) -> metrics."""

from __future__ import annotations

import json
import logging
import time
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from mind.domain.errors import ValidationFailedError
from mind.inference.port import InferenceMetrics, TaskType, extract_json_object
from mind.inference.prompts import PROMPT_VERSION, get_module_prompt
from mind.inference.routing import StaticRouter

logger = logging.getLogger("mind.inference")

T = TypeVar("T", bound=BaseModel)


class InferencePipeline:
    """Validated generation pipeline with one schema-repair retry."""

    def __init__(self, router: StaticRouter) -> None:
        self._router = router

    def generate(
        self,
        *,
        task_type: TaskType,
        output_schema: type[T],
        input_data: dict[str, Any],
        prompt_version: str = PROMPT_VERSION,
    ) -> tuple[T, InferenceMetrics]:
        """Generate and validate structured output against output_schema."""
        route = self._router.resolve(task_type)
        schema_json = json.dumps(output_schema.model_json_schema())
        system_prompt = (
            f"{get_module_prompt(task_type)} "
            f"Return ONLY valid JSON matching this JSON Schema: {schema_json}"
        )
        user_prompt = json.dumps(input_data)

        started = time.monotonic()
        total_in = 0
        total_out = 0
        repaired = False

        raw_resp = route.provider.complete(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            model=route.model,
        )
        total_in += raw_resp.input_tokens
        total_out += raw_resp.output_tokens

        try:
            parsed = extract_json_object(raw_resp.content)
            validated = output_schema.model_validate(parsed)
        except (ValueError, ValidationError) as first_err:
            repaired = True
            repair_prompt = (
                f"Previous output failed JSON/schema validation: {first_err}. "
                f"Fix it and return ONLY valid JSON matching the schema. "
                f"Previous output: {raw_resp.content}"
            )
            retry_resp = route.provider.complete(
                system_prompt=system_prompt,
                user_prompt=repair_prompt,
                model=route.model,
            )
            total_in += retry_resp.input_tokens
            total_out += retry_resp.output_tokens
            try:
                parsed_retry = extract_json_object(retry_resp.content)
                validated = output_schema.model_validate(parsed_retry)
            except (ValueError, ValidationError) as second_err:
                raise ValidationFailedError(
                    "Model output failed schema validation after repair retry.",
                    details={"error": str(second_err)},
                ) from second_err

        latency_ms = int((time.monotonic() - started) * 1000)
        metrics = InferenceMetrics(
            model=raw_resp.model,
            prompt_version=prompt_version,
            input_tokens=total_in,
            output_tokens=total_out,
            latency_ms=latency_ms,
            repaired=repaired,
        )
        logger.info(
            "inference task=%s model=%s prompt=%s in_tok=%d out_tok=%d latency_ms=%d repaired=%s",
            task_type.value,
            metrics.model,
            metrics.prompt_version,
            metrics.input_tokens,
            metrics.output_tokens,
            metrics.latency_ms,
            metrics.repaired,
        )
        return validated, metrics
