"""Narrow containers from json.loads before validating individual fields."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from typing import TypeGuard


def is_record(value: object) -> TypeGuard[dict[str, object]]:
    # JSON object keys are always strings.
    return isinstance(value, dict)


def is_entries(value: object) -> TypeGuard[list[object]]:
    return isinstance(value, list)
