"""Safe arithmetic expressions for recipe values, e.g. "xheight + overshoot" or "max(stem, 80) * 0.5"."""

from __future__ import annotations

import ast
import math
import operator
from typing import Any, Mapping

_BINOPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}
_UNARY = {ast.USub: operator.neg, ast.UAdd: operator.pos}
_FUNCS = {
    "min": min, "max": max, "abs": abs, "round": round,
    "sqrt": math.sqrt, "sin": lambda d: math.sin(math.radians(d)), "cos": lambda d: math.cos(math.radians(d)),
    "tan": lambda d: math.tan(math.radians(d)),
}


class ExprError(ValueError):
    pass


def evaluate(value: Any, names: Mapping[str, float]) -> float:
    """Numbers pass through; strings are parsed as expressions over `names`."""
    if isinstance(value, bool):
        raise ExprError(f"expected a number or expression, got {value!r}")
    if isinstance(value, (int, float)):
        return float(value)
    if not isinstance(value, str):
        raise ExprError(f"expected a number or expression, got {value!r}")
    if len(value) > 300:
        raise ExprError("expression is too long")
    try:
        tree = ast.parse(value.strip(), mode="eval")
    except SyntaxError as exc:
        raise ExprError(f"cannot parse {value!r}: {exc.msg}") from None
    return float(_eval(tree.body, names, value))


def _eval(node: ast.AST, names: Mapping[str, float], src: str) -> float:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return node.value
    if isinstance(node, ast.Name):
        if node.id not in names:
            raise ExprError(f"unknown name '{node.id}' in {src!r}")
        return names[node.id]
    if isinstance(node, ast.BinOp) and type(node.op) in _BINOPS:
        left, right = _eval(node.left, names, src), _eval(node.right, names, src)
        if isinstance(node.op, ast.Pow) and abs(right) > 8:
            raise ExprError("exponent too large")
        try:
            return _BINOPS[type(node.op)](left, right)
        except ZeroDivisionError:
            raise ExprError(f"division by zero in {src!r}") from None
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY:
        return _UNARY[type(node.op)](_eval(node.operand, names, src))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS and not node.keywords:
        args = [_eval(a, names, src) for a in node.args]
        try:
            return _FUNCS[node.func.id](*args)
        except (TypeError, ValueError) as exc:
            raise ExprError(f"{node.func.id}(): {exc}") from None
    raise ExprError(f"unsupported expression {src!r}")
