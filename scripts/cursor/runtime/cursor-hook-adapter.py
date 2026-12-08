#!/usr/bin/env python3
"""Bounded, fail-open bridge from Cursor hooks to Axiom's canonical hooks."""

from __future__ import annotations

import json
import os
import re
import selectors
import signal
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from typing import Any, Dict, Optional

# Importing the sibling detector would otherwise write __pycache__ into the plugin
# directory Cursor manages. A hook must not litter the user's install.
sys.dont_write_bytecode = True


MAX_STDIN_BYTES = 1024 * 1024
MAX_CHILD_OUTPUT_BYTES = 64 * 1024
# The canonical router ignores prompts under 5 chars and — after stripping
# harness notice elements — caps its scan at 2000 chars (GH #56). Do not cap
# here: truncating first would defeat the child's strip-then-cap ordering.
MIN_ROUTED_PROMPT_CHARS = 5
MAX_ROUTED_CONTEXT_CHARS = 2048
# Skill-awareness guidance is legitimately multi-paragraph.
MAX_SUBAGENT_CONTEXT_CHARS = 8192
# Cursor gives this hook 5 seconds. Leave 1.25 seconds for process-group teardown
# and JSON emission if the canonical child reaches its internal deadline.
CHILD_TIMEOUT_SECONDS = 3.75
SCRIPT_DIRECTORY = os.path.dirname(os.path.abspath(__file__))

class AdapterError(Exception):
    """A safely-reportable input or child-process failure."""


def diagnostic(code: str) -> None:
    print("[axiom-cursor-hook] {}".format(code), file=sys.stderr)


def read_payload() -> Dict[str, Any]:
    raw = sys.stdin.buffer.read(MAX_STDIN_BYTES + 1)
    if len(raw) > MAX_STDIN_BYTES:
        raise AdapterError("input too large")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise AdapterError("malformed input")
    if not isinstance(payload, dict):
        raise AdapterError("malformed input")
    return payload


def signal_child(process: subprocess.Popen, child_signal: int) -> None:
    try:
        if process.pid != os.getpgrp():
            os.killpg(process.pid, child_signal)
            return
    except (OSError, ProcessLookupError):
        pass
    try:
        process.send_signal(child_signal)
    except OSError:
        pass


def close_pipe(selector: selectors.BaseSelector, pipe: Any) -> None:
    try:
        selector.unregister(pipe)
    except (KeyError, ValueError):
        pass
    try:
        pipe.close()
    except OSError:
        pass


def stop_and_drain(process: subprocess.Popen, selector: selectors.BaseSelector) -> None:
    signal_child(process, signal.SIGTERM)
    drain_deadline = time.monotonic() + 0.25
    while selector.get_map() and time.monotonic() < drain_deadline:
        for key, _ in selector.select(0.05):
            try:
                chunk = os.read(key.fd, 8192)
            except OSError:
                chunk = b""
            if not chunk:
                close_pipe(selector, key.fileobj)
    signal_child(process, signal.SIGKILL)
    for key in list(selector.get_map().values()):
        close_pipe(selector, key.fileobj)
    try:
        process.wait(timeout=0.25)
    except subprocess.TimeoutExpired:
        signal_child(process, signal.SIGKILL)
        try:
            process.wait(timeout=0.25)
        except subprocess.TimeoutExpired:
            pass


def run_child(filename: str, payload: Dict[str, Any], env: Optional[Dict[str, str]] = None, cwd: Optional[str] = None) -> str:
    child = os.path.join(SCRIPT_DIRECTORY, filename)
    if not os.path.isfile(child):
        raise AdapterError("missing child")
    child_input = json.dumps(payload).encode("utf-8")
    selector = selectors.DefaultSelector()
    process: Optional[subprocess.Popen] = None
    buffers = {"stdout": bytearray(), "stderr": bytearray()}
    failure: Optional[str] = None
    try:
        with tempfile.TemporaryFile() as stdin_file:
            stdin_file.write(child_input)
            stdin_file.seek(0)
            process = subprocess.Popen(
                [sys.executable, "-B", child],  # -B: no __pycache__ in the plugin directory
                stdin=stdin_file,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=env,
                cwd=cwd,
                start_new_session=True,
            )
            assert process.stdout is not None
            assert process.stderr is not None
            selector.register(process.stdout, selectors.EVENT_READ, "stdout")
            selector.register(process.stderr, selectors.EVENT_READ, "stderr")
            deadline = time.monotonic() + CHILD_TIMEOUT_SECONDS
            while selector.get_map():
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    failure = "child timeout"
                    break
                events = selector.select(remaining)
                if not events:
                    failure = "child timeout"
                    break
                for key, _ in events:
                    stream = key.data
                    buffer = buffers[stream]
                    read_size = min(8192, MAX_CHILD_OUTPUT_BYTES + 1 - len(buffer))
                    try:
                        chunk = os.read(key.fd, read_size)
                    except OSError:
                        chunk = b""
                    if not chunk:
                        close_pipe(selector, key.fileobj)
                        continue
                    buffer.extend(chunk)
                    if len(buffer) > MAX_CHILD_OUTPUT_BYTES:
                        failure = "child output too large"
                        break
                if failure is not None:
                    break
            if failure is None:
                try:
                    process.wait(timeout=max(0, deadline - time.monotonic()))
                except subprocess.TimeoutExpired:
                    failure = "child timeout"
    except OSError:
        failure = "child launch failure"
    finally:
        if process is not None and (failure is not None or selector.get_map()):
            stop_and_drain(process, selector)
        selector.close()
    if failure is not None:
        raise AdapterError(failure)
    assert process is not None
    if process.returncode != 0:
        raise AdapterError("child failure")
    return bytes(buffers["stdout"]).decode("utf-8", errors="replace")


def _workspace_root(payload: Dict[str, Any]) -> str:
    """Best available workspace directory for a Cursor hook payload.

    Cursor sends `cwd` on some events and `workspace_roots` on all of them, so prefer
    the explicit value, fall back to the first root, and only then to the adapter's own
    directory. Children run their own project gate against the directory they start in.
    """
    cwd = payload.get("cwd")
    if isinstance(cwd, str) and cwd and os.path.isdir(cwd):
        return cwd
    roots = payload.get("workspace_roots")
    if isinstance(roots, list) and roots and isinstance(roots[0], str) and os.path.isdir(roots[0]):
        return roots[0]
    return os.getcwd()


# The canonical crash hints name the bare `xcsym` binary, which Cursor installs has no
# access to — the plugin routes xcsym through MCP. Map the invocation forms, longest
# first, and fail closed if any backticked invocation survives: shipping no hint is
# strictly better than telling the model to run a binary that is not there.
_XCSYM_CRASH_FORMS = (
    (re.compile(r'`xcsym crash --format=summary "([^"\n]*)"`'),
     r'the `axiom_xcsym_crash` MCP tool with `file: "\1"` and `format: "summary"`'),
    (re.compile(r"`xcsym crash --format=summary <path>`"),
     'the `axiom_xcsym_crash` MCP tool with `format: "summary"`'),
    (re.compile(r"`xcsym crash --format=summary`"),
     'the `axiom_xcsym_crash` MCP tool with `format: "summary"`'),
    (re.compile(r"`xcsym crash`"), "the `axiom_xcsym_crash` MCP tool"),
)


def _cursor_crash_hint(context: str) -> str:
    for pattern, replacement in _XCSYM_CRASH_FORMS:
        context = pattern.sub(replacement, context)
    if "`xcsym" in context:
        raise AdapterError("unmapped xcsym invocation in crash hint")
    return context


def pretool_read(payload: Dict[str, Any]) -> Dict[str, str]:
    """Port of the canonical PreToolUse(Read) crash routing to Cursor's preToolUse.

    Emits advisory context only. No `permission` field is returned, so the read is
    never gated by this plugin.
    """
    if payload.get("tool_name") != "Read":
        raise AdapterError("unexpected read tool")
    tool_input = payload.get("tool_input")
    if not isinstance(tool_input, dict):
        return {}
    file_path = tool_input.get("file_path")
    if not isinstance(file_path, str) or not file_path or _has_control_characters(file_path):
        return {}
    child_output = run_child(
        "pretool-crash-route.py",
        {"tool_name": "Read", "tool_input": {"file_path": file_path}},
        cwd=_workspace_root(payload),
    )
    if not child_output.strip():
        return {}
    try:
        response = json.loads(child_output)
    except json.JSONDecodeError:
        raise AdapterError("invalid child JSON")
    if not isinstance(response, dict):
        raise AdapterError("invalid child JSON")
    specific = response.get("hookSpecificOutput")
    if not isinstance(specific, dict):
        return {}
    context = specific.get("additionalContext")
    if not isinstance(context, str):
        return {}
    context = context.strip()
    # The hint interpolates the file path, so it carries caller-influenced text.
    if not context or len(context) > MAX_ROUTED_CONTEXT_CHARS or _has_control_characters(context):
        raise AdapterError("unexpected crash hint")
    return {"additional_context": _cursor_crash_hint(context)}


def subagent_start(payload: Dict[str, Any]) -> Dict[str, str]:
    """Port of the canonical SubagentStart skill awareness to Cursor's subagentStart.

    Cursor names the field `subagent_type`; the canonical hook reads `agent_type`.
    This is additive to the per-agent Required Skills preamble in the generated agent
    files: the preamble carries that agent's declared skills, this carries the general
    skill-usage awareness the canonical hook injects, gated by agent type.
    """
    subagent_type = payload.get("subagent_type")
    if not isinstance(subagent_type, str) or not subagent_type:
        return {}
    if _has_control_characters(subagent_type):
        return {}
    child_output = run_child(
        "subagent-start.py",
        {"agent_type": subagent_type},
        env={**os.environ, "AXIOM_HARNESS": "cursor"},
        cwd=_workspace_root(payload),
    )
    if not child_output.strip():
        return {}
    try:
        response = json.loads(child_output)
    except json.JSONDecodeError:
        raise AdapterError("invalid child JSON")
    if not isinstance(response, dict):
        raise AdapterError("invalid child JSON")
    specific = response.get("hookSpecificOutput")
    if not isinstance(specific, dict):
        return {}
    context = specific.get("additionalContext")
    if not isinstance(context, str):
        return {}
    context = context.strip()
    if not context:
        return {}
    if len(context) > MAX_SUBAGENT_CONTEXT_CHARS or _has_unsafe_control_characters(context):
        raise AdapterError("unexpected subagent context")
    return {"additional_context": context}


def prompt_submit(payload: Dict[str, Any]) -> Dict[str, str]:
    """Port of the canonical UserPromptSubmit router to Cursor's beforeSubmitPrompt.

    Cursor supplies the prompt text and accepts `additional_context` in the response,
    so per-prompt router injection carries over intact rather than being dropped.
    """
    prompt = payload.get("prompt")
    if not isinstance(prompt, str) or len(prompt) < MIN_ROUTED_PROMPT_CHARS:
        return {}
    workspace = _workspace_root(payload)
    child_output = run_child("user-prompt-submit.py", {"prompt": prompt}, cwd=workspace)
    if not child_output.strip():
        return {}
    try:
        response = json.loads(child_output)
    except json.JSONDecodeError:
        raise AdapterError("invalid child JSON")
    if not isinstance(response, dict):
        raise AdapterError("invalid child JSON")
    specific = response.get("hookSpecificOutput")
    if not isinstance(specific, dict):
        return {}
    context = specific.get("additionalContext")
    if not isinstance(context, str):
        return {}
    context = context.strip()
    # The router emits a fixed template naming skills from its own table, never prompt
    # text, so bound the length and reject anything that is not that shape rather than
    # forwarding arbitrary child output into the model's turn.
    if not context.startswith("Axiom:") or len(context) > MAX_ROUTED_CONTEXT_CHARS:
        raise AdapterError("unexpected router context")
    if _has_control_characters(context):
        raise AdapterError("unexpected router context")
    return {"additional_context": context}


def session_start(payload: Dict[str, Any]) -> Dict[str, str]:
    try:
        from project_detect import resolve_context_decision
    except Exception as error:
        raise AdapterError("missing project detector") from error
    try:
        import version_context
        from xcode_path import detect_toolchain
    except Exception as error:
        raise AdapterError("missing version context") from error
    cwd = _workspace_root(payload)
    if not resolve_context_decision(cwd, os.environ.get("AXIOM_SESSION_CONTEXT")):
        return {}

    skill_path = os.path.join(SCRIPT_DIRECTORY, "..", "skills", "axiom-tools", "SKILL.md")
    try:
        with open(skill_path, encoding="utf-8") as skill_file:
            skill = skill_file.read()
    except OSError:
        raise AdapterError("missing session skill")

    title = next((line[2:].strip() for line in skill.splitlines() if line.startswith("# ")), "Axiom Tools")
    context = (
        "Axiom Cursor session context v1 — {}. For Apple/Swift work, check the matching "
        "axiom-* router before responding. Route environment and build questions first; then "
        "use architecture routers such as axiom-swiftui, axiom-data, and axiom-concurrency. {}"
    ).format(title, version_context.ATTRIBUTION)
    # The same version ground truth every Axiom harness states (version_context.py).
    ground_truth = version_context.version_ground_truth(
        version_context.format_date(datetime.now()), detect_toolchain(os.environ)
    )
    return {"additional_context": f"{context}\n\n{ground_truth}"}


def post_shell(payload: Dict[str, Any]) -> Dict[str, str]:
    if payload.get("tool_name") != "Shell":
        raise AdapterError("unexpected shell tool")
    output = payload.get("tool_output")
    if not isinstance(output, str):
        raise AdapterError("malformed shell output")
    try:
        decoded_output = json.loads(output)
    except json.JSONDecodeError:
        raise AdapterError("malformed shell output")
    if not isinstance(decoded_output, dict):
        raise AdapterError("malformed shell output")

    tool_input = payload.get("tool_input")
    if not isinstance(tool_input, dict):
        raise AdapterError("malformed shell input")
    command = tool_input.get("command")
    if not isinstance(command, str):
        raise AdapterError("malformed shell input")
    output_text = "\n".join(
        value for value in (decoded_output.get("stdout"), decoded_output.get("stderr"), decoded_output.get("output"))
        if isinstance(value, str) and value
    )
    duration = payload.get("duration")
    canonical_payload: Dict[str, Any] = {
        "tool_name": "Bash",
        "tool_input": {"command": command},
    }
    # Cursor sends fractional milliseconds (e.g. 11554.364), so an int-only check
    # silently drops every duration and no duration hint can ever fire.
    if isinstance(duration, (int, float)) and not isinstance(duration, bool) and duration > 0:
        canonical_payload["duration_ms"] = int(duration)
    environment = dict(os.environ)
    environment["CLAUDE_TOOL_OUTPUT"] = output_text
    child_output = run_child("posttool-bash-hints.py", canonical_payload, environment, cwd=_workspace_root(payload))
    lines = [line.strip() for line in child_output.splitlines() if line.strip()]
    return {"additional_context": "\n".join(lines)} if lines else {}


def _has_unsafe_control_characters(value: str) -> bool:
    """Control characters other than newline and tab.

    Multi-line guidance is legitimate for injected context; raw escapes and NULs are not.
    """
    return any((ord(ch) < 32 or ord(ch) == 127) and ch not in "\n\t" for ch in value)


def _has_control_characters(value: str) -> bool:
    return any(ord(character) < 32 or ord(character) == 127 for character in value)


def dispatch(mode: str, payload: Dict[str, Any]) -> Dict[str, str]:
    if mode == "session-start":
        return session_start(payload)
    if mode == "post-shell":
        return post_shell(payload)
    if mode == "prompt-submit":
        return prompt_submit(payload)
    if mode == "pretool-read":
        return pretool_read(payload)
    if mode == "subagent-start":
        return subagent_start(payload)
    raise AdapterError("unknown mode")


def main() -> int:
    response: Dict[str, str] = {}
    try:
        if len(sys.argv) != 2:
            raise AdapterError("unknown mode")
        response = dispatch(sys.argv[1], read_payload())
    except AdapterError as error:
        diagnostic(str(error))
    except Exception:
        diagnostic("internal failure")
    print(json.dumps(response, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
