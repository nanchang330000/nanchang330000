#!/usr/bin/env python3
"""Check that api/openapi.yaml is a valid OpenAPI document covering every router.go route.

Validates YAML syntax with a dependency-free parser for the subset used by the
contract (block maps/sequences, flow collections, plain/quoted scalars). Repeated
path blocks documenting different HTTP methods are merged; duplicate mapping keys
elsewhere are rejected. No PyYAML install or network access is required.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
router = (ROOT / "server" / "internal" / "server" / "router.go").read_text(encoding="utf-8")
spec = (ROOT / "api" / "openapi.yaml").read_text(encoding="utf-8")

METHODS = {"get", "post", "put", "patch", "delete", "head", "options", "trace"}
PATH_ITEM_KEYS = METHODS | {"summary", "description", "servers", "parameters", "$ref"}


class YamlError(ValueError):
    pass


def _strip_comment(text: str) -> str:
    """Strip an unquoted trailing `#` comment."""
    quote = ""
    for i, ch in enumerate(text):
        if quote:
            if ch == quote and (i == 0 or text[i - 1] != "\\"):
                quote = ""
        elif ch in ("'", '"'):
            quote = ch
        elif ch == "#" and (i == 0 or text[i - 1] in (" ", "\t")):
            return text[:i].rstrip()
    return text.rstrip()


def _flow_value(text: str, pos: int) -> tuple[object, int]:
    """Parse one YAML flow value (mapping, sequence or scalar) starting at pos."""
    n = len(text)
    while pos < n and text[pos] in " \t":
        pos += 1
    if pos >= n:
        raise YamlError("unexpected end of flow value")
    if text[pos] == "{":
        out: dict[str, object] = {}
        pos += 1
        while True:
            while pos < n and text[pos] in " \t":
                pos += 1
            if pos >= n:
                raise YamlError("unclosed flow mapping")
            if text[pos] == "}":
                return out, pos + 1
            key, pos = _flow_scalar(text, pos, ":},")
            while pos < n and text[pos] in " \t":
                pos += 1
            if pos >= n or text[pos] != ":":
                raise YamlError(f"expected ':' after flow key {key!r}")
            pos += 1
            val, pos = _flow_value(text, pos)
            if key in out:
                raise YamlError(f"duplicate flow key {key!r}")
            out[key] = val
            while pos < n and text[pos] in " \t":
                pos += 1
            if pos >= n:
                raise YamlError("unclosed flow mapping")
            if text[pos] == ",":
                pos += 1
            elif text[pos] == "}":
                return out, pos + 1
            else:
                raise YamlError(f"expected ',' or '}}' in flow mapping at {text[pos:]!r}")
    if text[pos] == "[":
        out_list: list[object] = []
        pos += 1
        while True:
            while pos < n and text[pos] in " \t":
                pos += 1
            if pos >= n:
                raise YamlError("unclosed flow sequence")
            if text[pos] == "]":
                return out_list, pos + 1
            val, pos = _flow_value(text, pos)
            out_list.append(val)
            while pos < n and text[pos] in " \t":
                pos += 1
            if pos >= n:
                raise YamlError("unclosed flow sequence")
            if text[pos] == ",":
                pos += 1
            elif text[pos] == "]":
                return out_list, pos + 1
            else:
                raise YamlError(f"expected ',' or ']' in flow sequence at {text[pos:]!r}")
    return _flow_scalar(text, pos, ",]}")


def _flow_scalar(text: str, pos: int, stop: str) -> tuple[str, int]:
    n = len(text)
    if pos < n and text[pos] in ("'", '"'):
        quote = text[pos]
        pos += 1
        buf: list[str] = []
        while pos < n:
            ch = text[pos]
            if ch == quote:
                if quote == "'" and pos + 1 < n and text[pos + 1] == "'":
                    buf.append("'")
                    pos += 2
                    continue
                return "".join(buf), pos + 1
            if quote == '"' and ch == "\\" and pos + 1 < n:
                buf.append(text[pos + 1])
                pos += 2
                continue
            buf.append(ch)
            pos += 1
        raise YamlError("unclosed quoted string")
    start = pos
    depth = 0
    while pos < n:
        ch = text[pos]
        if depth == 0 and ch in stop:
            break
        if ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
        pos += 1
    value = text[start:pos].strip()
    if any(c in value for c in "{}[]"):
        raise YamlError(f"invalid plain scalar {value!r}")
    return value, pos


def parse_scalar(text: str) -> object:
    text = _strip_comment(text).strip()
    if not text:
        return None
    if text[0] in "{[":
        val, end = _flow_value(text, 0)
        if _strip_comment(text[end:]).strip():
            raise YamlError(f"trailing content after flow value: {text[end:]!r}")
        return val
    if text[0] in ("'", '"'):
        val, end = _flow_scalar(text, 0, "")
        if _strip_comment(text[end:]).strip():
            raise YamlError(f"trailing content after quoted scalar: {text[end:]!r}")
        return val
    if text in ("null", "~"):
        return None
    if text in ("true", "false"):
        return text == "true"
    return text


def _map_entry(text: str) -> tuple[str, str]:
    """Split 'key: value' outside quotes; returns (key, value), value='' when absent."""
    quote = ""
    depth = 0
    for i, ch in enumerate(text):
        if quote:
            if ch == quote and (i == 0 or text[i - 1] != "\\"):
                quote = ""
            continue
        if ch in ("'", '"'):
            quote = ch
        elif ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
        elif ch == ":" and depth == 0 and (i + 1 == len(text) or text[i + 1] in (" ", "\t")):
            key = text[:i].strip()
            if not key or key[0] in "-?&*!|>%{[":
                raise YamlError(f"invalid mapping key {key!r}")
            if key[0] in ("'", '"'):
                key, _ = _flow_scalar(key, 0, "")
            return key, text[i + 1:].strip()
    raise YamlError(f"expected mapping entry, got {text!r}")


def _assign(mapping: dict[str, object], key: str, value: object) -> None:
    """Assign a key; repeated path blocks with mapping values are merged."""
    if key in mapping:
        old = mapping[key]
        if isinstance(old, dict) and isinstance(value, dict):
            for k, v in value.items():
                _assign(old, k, v)
            return
        raise YamlError(f"duplicate mapping key {key!r}")
    mapping[key] = value


def parse_yaml_light(text: str) -> object:
    """Strict indentation parser for the block/flow YAML subset used by openapi.yaml."""
    lines: list[tuple[int, str]] = []
    for lineno, raw in enumerate(text.splitlines(), 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        if "\t" in raw[:indent]:
            raise YamlError(f"line {lineno}: tabs are not allowed for indentation")
        body = _strip_comment(raw[indent:]).strip()
        if body:
            lines.append((indent, body))
    if not lines:
        return None

    pos = 0

    def block(indent: int) -> object:
        nonlocal pos
        if pos >= len(lines) or lines[pos][0] != indent:
            raise YamlError(f"line {pos + 1}: expected indentation {indent}")
        if lines[pos][1] == "-" or lines[pos][1].startswith("- "):
            seq: list[object] = []
            while pos < len(lines) and lines[pos][0] == indent and (
                lines[pos][1] == "-" or lines[pos][1].startswith("- ")
            ):
                rest = lines[pos][1][1:].strip()
                pos += 1
                if not rest:
                    if pos < len(lines) and lines[pos][0] > indent:
                        seq.append(block(lines[pos][0]))
                    else:
                        seq.append(None)
                elif rest.endswith(":") or ": " in rest:
                    key, val = _map_entry(rest)
                    mapping = {key: None}
                    child_indent = indent + 2
                    if val:
                        mapping[key] = parse_scalar(val)
                    elif pos < len(lines) and lines[pos][0] > indent:
                        child_indent = lines[pos][0]
                        mapping[key] = block(child_indent)
                    while pos < len(lines) and lines[pos][0] == child_indent and not (
                        lines[pos][1] == "-" or lines[pos][1].startswith("- ")
                    ):
                        k, v = _map_entry(lines[pos][1])
                        pos += 1
                        if v:
                            parsed = parse_scalar(v)
                        elif pos < len(lines) and lines[pos][0] > child_indent:
                            parsed = block(lines[pos][0])
                        else:
                            parsed = None
                        _assign(mapping, k, parsed)
                    seq.append(mapping)
                else:
                    seq.append(parse_scalar(rest))
            return seq

        mapping: dict[str, object] = {}
        while pos < len(lines) and lines[pos][0] == indent and not (
            lines[pos][1] == "-" or lines[pos][1].startswith("- ")
        ):
            key, val = _map_entry(lines[pos][1])
            pos += 1
            if val:
                parsed = parse_scalar(val)
            elif pos < len(lines) and lines[pos][0] > indent:
                parsed = block(lines[pos][0])
            else:
                parsed = None
            _assign(mapping, key, parsed)
        return mapping

    result = block(lines[0][0])
    if pos != len(lines):
        raise YamlError(f"line {pos + 1}: unexpected indentation {lines[pos][0]}")
    return result


def load_spec(text: str) -> dict:
    doc = parse_yaml_light(text)
    if not isinstance(doc, dict):
        raise ValueError("OpenAPI document root must be a mapping")
    return doc


def check_structure(doc: dict) -> tuple[dict[str, set[str]], int]:
    errors: list[str] = []
    version = doc.get("openapi")
    if not isinstance(version, str) or not version.startswith("3."):
        errors.append(f"openapi version invalid: {version!r}")
    info = doc.get("info")
    if not isinstance(info, dict) or not info.get("title") or not info.get("version"):
        errors.append("info.title and info.version are required")
    paths = doc.get("paths")
    if not isinstance(paths, dict) or not paths:
        errors.append("paths must be a non-empty mapping")
        return {}, len(errors)

    docs: dict[str, set[str]] = {}
    operation_ids: set[str] = set()
    components = doc.get("components")
    schemes = set((components.get("securitySchemes") or {}) if isinstance(components, dict) else {})
    warnings: list[str] = []
    operations = 0
    responses = 0
    for path, item in paths.items():
        if not isinstance(path, str) or not path.startswith("/"):
            errors.append(f"invalid path key {path!r}")
            continue
        if not isinstance(item, dict):
            errors.append(f"path item {path} must be a mapping")
            continue
        unknown = set(item) - PATH_ITEM_KEYS
        if unknown:
            errors.append(f"path item {path} has unknown keys: {sorted(unknown)}")
        docs[path] = set()
        for method, op in item.items():
            if method not in METHODS:
                continue
            docs[path].add(method)
            operations += 1
            if not isinstance(op, dict):
                errors.append(f"{method.upper()} {path} must be a mapping")
                continue
            op_id = op.get("operationId")
            if op_id is None:
                errors.append(f"{method.upper()} {path} missing operationId")
            elif not isinstance(op_id, str) or not op_id.strip():
                errors.append(f"{method.upper()} {path} has invalid operationId {op_id!r}")
            elif op_id in operation_ids:
                errors.append(f"duplicate operationId {op_id!r}")
            else:
                operation_ids.add(op_id)
            sec = op.get("security")
            if isinstance(sec, list) and schemes:
                for req in sec:
                    if not isinstance(req, dict):
                        warnings.append(f"{method.upper()} {path} has invalid security requirement {req!r}")
                    else:
                        for name in req:
                            if not name or name not in schemes:
                                warnings.append(f"{method.upper()} {path} references unknown securityScheme {name!r}")
            op_responses = op.get("responses")
            if not isinstance(op_responses, dict) or not op_responses:
                errors.append(f"{method.upper()} {path} missing responses")
                continue
            for code, resp in op_responses.items():
                responses += 1
                if code != "default" and not (isinstance(code, str) and re.fullmatch(r"[1-5]\d\d", code)):
                    errors.append(f"{method.upper()} {path} invalid response status {code!r}")
                if not isinstance(resp, dict) or not resp.get("description"):
                    errors.append(f"{method.upper()} {path} response {code} missing description")
    for w in warnings[:10]:
        print("note:", w, file=sys.stderr)
    if errors:
        for e in errors:
            print("FAIL", e, file=sys.stderr)
        return docs, len(errors)
    print(f"openapi structure ok: {len(paths)} paths / {operations} operations / {responses} responses")
    return docs, 0


def check_refs(doc: dict) -> list[str]:
    """Ensure every local schema $ref points at a declared components.schemas entry."""
    schemas = ((doc.get("components") or {}).get("schemas") or {}) if isinstance(doc, dict) else {}
    if not isinstance(schemas, dict):
        return ["components.schemas must be a mapping"]
    errors: list[str] = []

    def walk(node: object) -> None:
        if isinstance(node, dict):
            ref = node.get("$ref")
            if isinstance(ref, str) and ref.startswith("#/components/schemas/"):
                name = ref[len("#/components/schemas/"):]
                if name not in schemas:
                    errors.append(f"unresolved schema $ref {ref!r}")
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(doc)
    return errors


def main() -> int:
    try:
        doc = load_spec(spec)
    except Exception as exc:  # noqa: BLE001
        print(f"openapi.yaml is not parseable YAML: {exc}", file=sys.stderr)
        return 1

    docs_by_path, structure_errors = check_structure(doc)
    ref_errors = check_refs(doc)
    for e in ref_errors:
        print("FAIL", e, file=sys.stderr)
    docs = {(method, path) for path, methods in docs_by_path.items() for method in methods}

    routes = set()
    for m in re.finditer(r'\b(api|admin)\.(GET|POST|PUT|PATCH|DELETE)\("([^"]+)"', router):
        prefix = "/api/v1" if m.group(1) == "api" else "/admin/api/v1"
        path = prefix + m.group(3)
        path = re.sub(r":([a-zA-Z_]+)", r"{\1}", path)
        routes.add((m.group(2).lower(), path))
    for m in re.finditer(r'\br\.(GET|POST|PUT|PATCH|DELETE)\("(/[^"]+)"', router):
        routes.add((m.group(1).lower(), m.group(2)))

    missing = sorted(routes - docs)
    extra = sorted(docs - routes)
    if missing:
        print("routes missing from openapi.yaml:", missing)
    if extra:
        print("openapi.yaml documents unknown routes:", extra)
    if missing or extra or structure_errors or ref_errors:
        return 1
    print(f"openapi ok: {len(routes)} routes documented")
    return 0


if __name__ == "__main__":
    sys.exit(main())
