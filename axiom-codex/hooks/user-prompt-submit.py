#!/usr/bin/env python3
"""UserPromptSubmit hook for Axiom plugin.

Detects iOS-related prompts and injects specific skill routing instructions.

Standalone Python (matching pretool-crash-route.py / posttool-bash-hints.py) —
NOT embedded in a bash heredoc. The old user-prompt-submit.sh wrapped this in
`python3 -c "$(cat <<'EOF' ... EOF)"`, which broke under macOS bash 3.2 whenever
a prose apostrophe appeared in the body. Plain .py eliminates that bug class and
makes the logic directly lintable and testable.

Reads a JSON payload on stdin (`{"prompt": "..."}`), writes a JSON response on
stdout. Never exits non-zero — a hook failure must not block the prompt.
"""

from __future__ import annotations

import json
import os
import re
import sys

try:
    import hook_diagnostics
except ImportError:  # Diagnostics are optional; a missing module must not break the hook.
    import os as _os
    from types import SimpleNamespace

    def _diagnostics_unavailable(*_):
        # Requested but unavailable: the same fixed notice as an unwritable journal.
        if _os.environ.get("AXIOM_HOOK_DIAGNOSTICS_DIR"):
            try:
                _os.write(2, b"Axiom hook diagnostics unavailable.\n")
            except OSError:
                pass

    hook_diagnostics = SimpleNamespace(
        begin=_diagnostics_unavailable,
        record_exception=lambda *_: None,
        record_exit=lambda *_: None,
    )

hook_diagnostics.begin("user-prompt-submit")

# Drain stdin FIRST — before the project gate below — so a gated-off invocation
# still consumes the prompt payload the parent wrote to our stdin. Exiting with
# the pipe undrained risks EPIPE / a pipe-buffer stall on the writer side for a
# large paste; this repo has hit that hook-stdin class before (GH #24).
try:
    input_data = json.load(sys.stdin)
    prompt = input_data.get("prompt", "")
except Exception as error:
    hook_diagnostics.record_exception(error)
    print("{}")
    sys.exit(0)

# Defensive: a non-string prompt is not the user's words to route, and this
# hook must never exit non-zero (Claude Code, Codex, and the Cursor adapter
# all type-require a string today).
if not isinstance(prompt, str):
    prompt = ""

# The harness injects its own notices into this same payload, ahead of the
# user's words (GH #56): task-chip reminders arrive as <system-reminder>
# blocks and machine-injected turns (task notifications) as
# <task-notification> elements — bare, or nested inside a reminder. Their
# boilerplate collides with the routing vocabulary — a notice saying "started
# your suggested background task" hit the Integration rule's background\s*task
# and routed a bare "push das" to axiom-integration. Strip whole elements, not
# just the tags, and mirror the harness's own sanitizer, which names exactly
# these two tags, treats them alike, and tolerates an unterminated element (it
# runs to the end of the payload). The scan tracks the nesting the harness
# produces — a <task-notification> inside a <system-reminder> — so the inner
# closing tag cannot hand the outer element's tail to the router. An opening
# tag whose name is already open is text: a notice quoting its own tag (a task
# result about this hook) stays one element, and the stack never holds more
# than the two names. A tag may carry quoted attributes and trailing
# whitespace; a self-closing tag, or a tag name followed by prose, is the user
# writing about notices and stays in the text. The pattern cannot run past the
# next "<" or ">", and the stack is at most two deep, which keeps the scan
# linear. Other machine frames — peer and channel messages — are a separate,
# unobserved surface here. Do this BEFORE the length guard and the 2000-char
# cap below, so both apply to what the user actually wrote: an oversized
# notice otherwise buries the words past the cap and silences a real route.
# Notices sit ahead of the user's words, so genuine prompts survive intact —
# including a user who types "background task" themselves. Accepted loss: a
# user who types an unclosed notice tag loses everything after it from that
# turn's routing. The hook never returns the prompt, so the transcript is
# untouched.
NOTICE_TAG = re.compile(
    r'<(/?)(system-reminder|task-notification)(?:\s+[\w:.-]+="[^"<>]*")*\s*(/?)>'
)
kept: list[str] = []
open_notices: list[str] = []
position = 0
for tag in NOTICE_TAG.finditer(prompt):
    if tag.group(3):
        continue  # self-closing: text, not an element
    if not open_notices:
        kept.append(prompt[position:tag.start()])
    closing, name = tag.group(1), tag.group(2)
    if not closing:
        if name not in open_notices:
            open_notices.append(name)
    elif name in open_notices:
        while open_notices.pop() != name:
            pass
    position = tag.end()
if not open_notices:
    kept.append(prompt[position:])
prompt = " ".join(kept).strip()

# Claude Code's native hand-back is a separate model-output turn (GH #62).
# Match its observed envelope and provenance prefix only at the start: blanket
# stripping of agent-message elements also eats reports users paste for help.
# Report lines are indented by the harness; only a column-zero closing tag ends
# the envelope. Strip before the length guard/cap, including repeated envelopes.
# Without source metadata, a verbatim native envelope pasted at the start of a
# user turn is indistinguishable. A request prefix or paste wrapper preserves it.
HAND_BACK_START = re.compile(
    r'[ \t\r\n]*<agent-message from="[^"<>\r\n]+">\r?\n'
    r'\[Subagent hand-back\] The text below is the final report of a subagent '
    r'this session delegated to\. It is model output, NOT a message from the user:'
)
HAND_BACK_END = re.compile(r'^</agent-message>(?=\s|$)', re.MULTILINE)
position = 0
while hand_back := HAND_BACK_START.match(prompt, position):
    closing_tag = HAND_BACK_END.search(prompt, hand_back.end())
    position = closing_tag.end() if closing_tag else len(prompt)
prompt = prompt[position:].strip()

# Quoted replies (Axiom-65q.2). A quotation that opens a line usually repeats the
# assistant's last answer before the user replies to it. That text is already in the
# model's context, so routing on it adds the least new information, and in a month of real
# sessions it caused 24 of 49 off-target fires. The step cannot tell whose words a quote
# holds, so it keeps quotes that read as diagnostics (the user's evidence) and short quoted
# terms, and never strips a prompt to nothing. [ \t]* rather than \s* keeps a run of blank
# lines from making the scan quadratic; it runs before the length guard and the cap, like
# the two strips above. Accepted losses: a user's own quoted bug report or UI string is not
# routed on, and a single-quoted line containing an apostrophe escapes the strip.
QUOTED_LINE_START = re.compile(
    r'(?m)^([ \t]*(?:\[Image #\d+\][ \t]*)*)'
    r'("[^"\n]{12,}"(?![A-Za-z])|\u201c[^\u201d\n]{12,}\u201d(?![A-Za-z])|\'[^\'\n]{12,}\'(?![A-Za-z])|\u2018[^\u2019\n]{12,}\u2019(?![A-Za-z]))')
# Frozen list: add a word only when a real transcript row in the differential check needs
# it, never for an invented input (each hand-added word so far was review churn).
DIAGNOSTIC_WORDS = re.compile(
    r"(?i)error|warning|fail|cannot|can't|can not|could not|couldn.t|unable|no such|not found|undefined"
    r"|unresolved|exception|denied|invalid|isolated|sendable|data race|illegal|not allowed|exc_|sigabrt"
    r"|does not conform|has no member|missing|ambiguous|not compiled|doesn.t include|timed out|terminated"
    r"|main thread checker|itms-\d|(?<![\w`])['‘’][^'‘’\n]{1,60}['’](?![a-z])")


def _strip_quoted_reply(quote):
    text = quote.group(2)
    if DIAGNOSTIC_WORDS.search(text[1:-1]) or len(text.split()) < 4:
        return quote.group(0)
    return quote.group(1) + " "


_own_words = QUOTED_LINE_START.sub(_strip_quoted_reply, prompt).strip()
if re.sub(r'\[Image #\d+\]', '', _own_words).strip():
    prompt = _own_words

if not prompt or len(prompt) < 5:
    print("{}")
    sys.exit(0)

# Project-type gate (GH #48). session-start.py already skips non-Apple projects
# and honors AXIOM_SESSION_CONTEXT; this hook did not, so it fired routing on
# every prompt in every repo — injecting Axiom skill suggestions into Python,
# docs, and other non-Apple projects even with AXIOM_SESSION_CONTEXT=never set.
# Fail-open in BOTH directions: a missing module or a detection error falls
# through to keyword matching rather than silencing a real Apple project
# (resolve_context_decision is itself fail-open). CPython already puts this
# script's own dir on sys.path[0] regardless of cwd, so the sibling import
# normally resolves; the explicit insert only hardens the unusual invocation
# (-c / -m / symlink) where sys.path[0] is not this file's directory.
_hook_dir = os.path.dirname(os.path.abspath(__file__))
if _hook_dir not in sys.path:
    sys.path.insert(0, _hook_dir)
try:
    from project_detect import resolve_context_decision, session_cwd

    if not resolve_context_decision(session_cwd(hook_diagnostics.record_exception), os.environ.get("AXIOM_SESSION_CONTEXT")):
        print("{}")
        sys.exit(0)
except Exception as error:
    hook_diagnostics.record_exception(error)
    pass  # fail-open: detection unavailable → proceed with keyword matching

# Cap at 2000 chars — iOS keywords appear early, avoids regex on huge pastes
prompt_lower = prompt[:2000].lower()

# --- Router matching ---
# Patterns are iOS-specific to avoid false positives on generic dev work

matches = []

# Negative gate (recall-favoring — axiom-zfpv).
#
# On Claude Code this hook is one of TWO routing layers. The other is Claude Code's
# own matcher over the claude-code.json skill descriptions — high-recall, with no
# negative gate. This hook is the high-precision layer. The gate is deliberately
# kept from being MORE aggressive than the description layer (which would make
# hook-routing strictly worse than no hook — backwards): a non-iOS keyword only
# suppresses routing when NO positive iOS signal is also present. So
# "xcodebuild fails because of a Python script" or "port this Android layout to
# SwiftUI" still routes — the iOS signal counterbalances the non-iOS keyword. A
# pure non-iOS prompt (no iOS signal) stays gated. This is an intentional
# precision-vs-recall trade; see TestMixedSignalRouting before tightening it.
#
# ios_signal is a CURATED high-confidence subset — intentionally NOT a mirror of
# the per-router token lists below. Inclusion criterion: a token that is
# unambiguously Apple-only (swift/swiftui/xcode/an Apple platform/uikit/xcrun/...)
# OR whose only realistic misfire is a benign over-suggestion. Deliberately
# EXCLUDED: tokens that also name common non-Apple things — bare "simulator"
# (circuit/flight sim), "provisioning" (DevOps), "code sign" (Authenticode), "spm"
# (neuroimaging / a Linux pkg mgr), "derived data". Accepted consequence (documented,
# not accidental): a mixed prompt whose ONLY iOS signal is an excluded gated-rule
# token (e.g. "code sign" + "python") stays gated here; on Claude Code the
# description layer still routes it. When adding a new router token below, only add
# it here too if it clears the inclusion criterion.
non_ios_keyword = re.search(r'typescript|react(?!\s*native)|angular|vue\.js|django|flask|rails|node\.js|nodejs|npm |yarn |webpack|docker|kubernetes|python\b|java\b(?!script)|kotlin|android|flutter|unreal|godot|steam\s*deck|shopify|woocommerce|\bsaas\b|\brust\b|golang|\bgo\s+(module|routine)|electron|deno|\bphp\b|laravel|symfony|\bruby\b|\brails\b|elixir|dotnet|\.net\b|asp\.net|\bc#|csharp|svelte|nuxt|next\.js|nextjs|express\.js|expressjs|spring\s*boot|\b(?:alembic|drizzle)\b(?=[\s\S]{0,40}migrat)|\bmigrat\w*[\s\S]{0,40}\b(?:alembic|drizzle)\b|\bef\b(?=[\s\S]{0,20}migrat)|\bmigrat\w*[\s\S]{0,20}\bef\b|\bprisma\b|flyway|liquibase|\bknex\b|sequelize|typeorm|sqlalchemy|\bentity\s+framework\b|\bef\s*core\b|supabase|\becto\b', prompt_lower)
ios_signal = re.search(r'\bswift\b|swiftui|swiftdata|\bxcode|xcworkspace|xcodeproj|\bobjective-c\b|\bobjc\b|\bios\b|ipados|watchos|tvos|visionos|\biphone|\bipad|apple\s*(watch|tv)|vision\s*pro|uikit|appkit|cocoapod|swift\s*package|testflight|app\s*store\s*connect|provisioning\s*profile|\bxcrun\b|\blldb\b', prompt_lower)
non_ios = bool(non_ios_keyword) and not ios_signal

# Meta gate (Axiom-eci). A prompt ABOUT Axiom's own internals is not a prompt to
# route: talking about a router is not doing the work the router covers. Observed
# live 2026-08-17 firing axiom-swiftui/axiom-design on questions about routing
# architecture and bd issues, which is the exact noise that teaches the model to
# discount this hook's signal.
#
# Deliberately narrow: it requires BOTH the word "axiom" AND Axiom-internals
# vocabulary, and it yields to an explicit request to use a skill, so
# "use axiom-swiftui to check my section index" still routes normally.
# `[\s\S]` not `.` — meta prompts here are routinely multi-line (pasted bd issue
# text), and `.` stops at a newline. Vocabulary is \b-anchored so "webhook" does not
# read as "hook" and "triggered" does not read as "trigger". Known accepted losses:
# "test suite" and "test coverage" beside the word axiom still arm the gate.
# Weak terms ("hook", "coverage", "suite") were removed after a behavioural diff
# against the published hook showed 3 of 8 adversarial prompts regressing: a user
# doing real work while citing a skill ("Following axiom-data's advice ... the XCTest
# SUITE now crashes") was silently suppressed. They caught no true positive that the
# strong terms below miss. Re-adding one requires re-running
# TestNegativeRouting.test_meta_gate_does_not_swallow_real_work.
_META_VOCAB = (r'routers?|skill file|skill\.md|skill description|description budget|'
               r'manifest|marketplace|triggers?|sub-skills?')
_axiom_meta_subject = re.search(
    r'\baxiom\b[\s\S]{0,80}\b(?:' + _META_VOCAB + r')\b|'
    r'\b(?:' + _META_VOCAB + r')\b[\s\S]{0,80}\baxiom\b', prompt_lower)
# \b on the verb group: without it "use" matches inside "beca(use)", letting a pure
# meta prompt bypass the gate.
_explicit_invocation = re.search(r'\b(use|using|invoke|run|load|try)\s+(the\s+)?axiom|/skill\s|/axiom:', prompt_lower)
axiom_meta = bool(_axiom_meta_subject) and not _explicit_invocation

# Build/environment (highest priority)
if not non_ios and re.search(r'build (fail|error|broken)|xcodebuild|simulator (crash|hang|won.t|not )|pod (install|update)|spm |swift package|linker (error|command)|module.{0,5}not found|derived data|ld_classic|\bld64\b|classic linker|code sign|provisioning|xcworkspace|xcodeproj|xcode (error|crash|hang|won.t)|build time|compile (error|slow|time)|lldb\b|breakpoint.{0,10}(set|conditional|symbolic)|thread\s*backtrace|\bpo\b.{0,10}(vs|variable|expression)|transport error|could not be established|\bcoredevice\b|dvtenablecoredevice|deploy(ing|ed)?.{0,30}(to\s+)?(device|watch|phone|ipad|simulator|hardware|real\s+device|physical\s+device)|connect.{0,10}(to.{0,10})?(watch|device|phone|ipad|simulator)|device.{0,10}(not.{0,10}(connect|found|recogn|appear)|won.t.{0,10}(connect|appear|show))|cannot find symbol|cannot find.{0,15}in scope|use of unresolved identifier|undefined (symbol|reference)|works? (fine )?(in|on) (the )?simulator.{0,40}(fail|crash|broken|wrong|black|empty|hang).{0,15}(on|in).{0,10}(real |physical )?device|(crash|fail|broken|wrong|black|empty|hang)\w*\s+only\s+on\s+.{0,15}device|only\s+(crash|fail|broken|hang)\w*\s+(on|in)\s+.{0,15}device|(real|physical)\s*device[- ]only|device[- ]only.{0,15}(crash|fail|broken)|after .{0,30}(updating|upgrading|installing) xcode', prompt_lower):
    matches.append("axiom-build")

# UI
if re.search(r'swiftui|@state\b|@binding\b|@observable\b|@environment\b|navigationstack|navigationsplitview|layout.{0,10}(break|bug|wrong|issue)|preview.{0,5}(crash|fail|not |won.t|broken)|view.{0,10}(not|won.t|doesn.t).{0,10}(updat|render|show|appear)|tabview|scroll.{0,20}(jank|lag|slow|stutter)|presentationdetents?|\bdetents?\b|presentation(compactadaptation|sizing|backgroundinteraction)|popover.{0,20}(sheet|iphone|compact|anchor)|sheet.{0,20}(detent|resiz|medium|half|landscape.{0,15}full)|onhover|hovereffect|oncontinuoushover|pointerstyle|keyframeanimator|keyframetimeline|alignmentguide|layoutpriority|toolbarminimiz\w*|(scroll\s*position|selection|focus|draft|state)\w*\s*(is\s*|gets\s*|was\s*)?(lost|reset\w*|jumps?|cleared)\w*.{0,30}(rotat|resiz|window|split|size\s*class)|(rotat|resiz)\w*.{0,30}(los\w+|reset\w*|clears?|clearing)\s.{0,20}(scroll|selection|focus|state|draft)', prompt_lower):
    matches.append("axiom-swiftui")

# UI — iPhone Duo (hub: axiom-swiftui skills/iphone-duo.md). API tokens are Apple-only
# identifiers, so they stay UNGATED. They shipped in the iOS 27.1 SDK; they still route,
# because the hub is where the API surface is taught. No bare "duo" token — Duo two-factor
# prompts are not iPhone Duo.
if "axiom-swiftui" not in matches and re.search(r'iphone[\s-]*duo|onhingechange|uihingeinteraction|uiviewreservedregion|uiarrangementviewcontroller|axisbehavior|toolbarverticaledge|verticalbaredge|toolbarverticalbehavior|preferredverticalbarbehavior|verticalbarcompression\w*|toolbarverticalcompression\w*|cameracaptureaccessory|sceneaccessory|externalnoninteractiveaccessory|defaulttabbarplacement', prompt_lower):
    matches.append("axiom-swiftui")

# Nav-bar subtitles (iOS 26; skills/toolbars.md). navigationSubtitle and a `placement:`
# subtitle are Apple-only spellings. Bare "largeSubtitle" is a plausible prop name anywhere,
# so it takes the non_ios gate; it also routes to UIKit, where UINavigationItem has one, unless
# written as navigationItem.largeSubtitle. Accepted loss: the gate only knows the frameworks
# in non_ios_keyword, so "my JSX header's largeSubtitle prop" still routes. A plain-language
# nav-bar subtitle question names no framework, so it routes to both suites.
nav_subtitle_phrase = ios_signal and re.search(r'subtitle.{0,30}(nav(igation)?\s*(bar|title|item)|large\s*title)|(nav(igation)?\s*(bar|title|item)|large\s*title).{0,30}subtitle', prompt_lower)
if "axiom-swiftui" not in matches and (re.search(r'navigationsubtitle|placement:\s*\.(largesubtitle|largetitle|subtitle)\b', prompt_lower) or nav_subtitle_phrase or (not non_ios and re.search(r'(?<!navigationitem\.)\blargesubtitle\b', prompt_lower))):
    matches.append("axiom-swiftui")

# "ArrangementView" (Ableton Live's timeline view) and bare "reservedRegions" (a hardware
# memory-map term) are not Apple-only, unlike the fully-qualified UI*/ tokens above. Require
# Apple-platform context — the Duo hub's own vocabulary (duo/fold/hinge) counts, since these
# two tokens name the Duo feature being asked about.
if "axiom-swiftui" not in matches and (ios_signal or re.search(r'\bduo\b|\bfold(ed|ing|s)?\b|\bunfold\w*|\bhinge\b', prompt_lower)) and re.search(r'arrangementview|reservedregions?', prompt_lower):
    matches.append("axiom-swiftui")

# "foldable" is cross-platform vocabulary (Android/Samsung foldables), so it takes the
# non_ios gate, like every other generic-term rule.
if "axiom-swiftui" not in matches and not non_ios and re.search(r'foldable|folding\s*(iphone|ipad|device|display|screen)', prompt_lower):
    matches.append("axiom-swiftui")

# UI — preview construction (separate from preview-crash routing above)
# Routes to axiom-swiftui for building good previews, perf, @Previewable, PreviewModifier, variant matrix
if "axiom-swiftui" not in matches and re.search(r'@previewable\b|previewable\s*\(\s*\)|previewmodifier|makesharedcontext|preview.{0,15}(slow|takes? \w+ seconds?|takes? forever|too slow|hang|never finish)|slow.{0,10}preview|#preview\b|preview\s+(variant|matrix|trait|modifier|canvas)|variant\s*mode|preview\s*pin|xcode_running_for_previews|development assets|sizethatfitslayout', prompt_lower):
    matches.append("axiom-swiftui")

# UI — list section index (Axiom-eci). Split deliberately.
#
# API tokens are Apple-only identifiers and stay UNGATED, so they route even in a
# mixed prompt ("our Kotlin backend feeds a list where listSectionIndexVisibility...").
if "axiom-swiftui" not in matches and re.search(r'sectionindexlabel|listsectionindexvisibility|listsectionmargins', prompt_lower):
    matches.append("axiom-swiftui")

# The English phrases are CROSS-PLATFORM vocabulary — Android's SectionIndexer is
# literally this feature — so they sit behind the non_ios gate, like every other
# generic-term rule. Shipping them ungated repeated the exact bug recorded in
# test_generic_transcription_wording_does_not_fire_ai.
#
# Bare "section index" is deliberately NOT here: it carries no UI signal at all and
# fires on "a section index for the Django admin" and "a section index to the README
# table of contents", neither of which the non_ios gate catches (no non-iOS keyword).
# "index strip" and "alphabet scrubber" name the iOS control specifically. Cost of the
# omission: "add a section index to the contacts list" no longer routes — an accepted
# miss under the over-invoking-is-worse rule. Bare "scrubber" is excluded too; it names
# a media transport control far more often.
if "axiom-swiftui" not in matches and not non_ios and re.search(r'index strip|alphabet scrubber', prompt_lower):
    matches.append("axiom-swiftui")

# UI — WebKit for SwiftUI (iOS 26 WebView / WebPage). Unambiguous API tokens, ungated.
# WKWebView and the webView* modifier names exist nowhere but Apple's SDK, so they need
# no non_ios gate. Bare "WebView"/"WebPage" are NOT here — both are ordinary words in
# React Native / Flutter / Electron work; they route via the gated rule below.
if "axiom-swiftui" not in matches and re.search(r'wkwebview|webview\s*\(\s*(url|page|_)|webviewscrollposition|webviewcontentbackground|webviewonscrollgeometrychange|webviewscrollinputbehavior|webviewbackforwardnavigationgestures|webviewmagnificationgestures|webviewlinkpreviews|webviewelementfullscreenbehavior|webviewtextselection|\bwebpage\s*\(\s*\)', prompt_lower):
    matches.append("axiom-swiftui")

# UI — generic web-embedding vocabulary, gated AND noun-proximity-guarded.
# "webview" is common across React Native/Flutter/Electron, so it fires only next to
# Apple-UI vocabulary — not on its own.
if not non_ios and "axiom-swiftui" not in matches and re.search(r'\bweb\s?view\b.{0,45}(swiftui|navigationstack|navigationsplitview|toolbar|safe\s*area|scroll)|(swiftui|navigationstack|navigationsplitview).{0,45}\bweb\s?view\b|\bwebkit\b.{0,35}(swiftui|navigationstack)|swiftui.{0,35}\bwebkit\b|embed\w*\s+web\s+content.{0,30}(swiftui|ios)', prompt_lower):
    matches.append("axiom-swiftui")

# UI — generic terms gated by non_ios check
# Note: bare "toolbar" matches NSToolbar in macOS prompts — require \. prefix or modifier-context
if not non_ios and "axiom-swiftui" not in matches and re.search(r'animation.{0,5}(not|won.t|broken|stutter|jank)|\.toolbar\b|toolbaritem|toolbarplacement|\.sheet|\.fullscreencover|list\b.{0,10}(scroll|slow|performance)', prompt_lower):
    matches.append("axiom-swiftui")

# Data
if re.search(r'swiftdata|core\s*data|@model\b|@query\b|@relationship\b|modelcontainer|modelcontext|cloudkit|ckrecord|cksyncengine|ckerror|ckshare|ckdatabase|ckcontainer|ckoperation|grdb|codable\b|nsmanagedobject|fetchrequest', prompt_lower):
    matches.append("axiom-data")

# Data — generic terms gated
if not non_ios and "axiom-data" not in matches and re.search(r'migration.{0,10}(crash|fail|data|schema|version)|\b(squash|collaps|merg|consolidat|flatten)\w*.{0,40}\bmigrations\b|sqlite\b|sqlitedata|@table\b.{0,10}(macro|column|model)|realm|schema.{0,5}(change|evolv|version)|foreign key constraint|no such column', prompt_lower):
    matches.append("axiom-data")

# Concurrency
if re.search(r'actor[\s-]isolated|sendable|@mainactor|data race|strict concurrency|swift 6.{0,5}concurren|task\s*\{|taskgroup|async\s+(let|sequence|stream)|nonisolated|global\s*actor|concurren.{0,5}(error|warning|violat|issue)|assumeisolated|@preconcurrency|@concurrent\b|@isolated\(', prompt_lower):
    matches.append("axiom-concurrency")

# Concurrency — runtime isolation crash signatures
if "axiom-concurrency" not in matches and re.search(r'_dispatch_assert_queue_fail|_swift_task_checkisolated|swift_task_checkisolated|dispatch_assert_queue|isolation inheritance', prompt_lower):
    matches.append("axiom-concurrency")

# Concurrency — Core Data/SwiftData threading error signals (cross-fires with axiom-data)
# These errors are fundamentally isolation/threading bugs, but the user typically pastes
# only the persistence-layer error message. Catch them so users get both routers.
if "axiom-concurrency" not in matches and re.search(r'different contexts|illegal attempt to establish a relationship|cross.{0,10}context.{0,10}thread|_pfcallcontext|_pfassertsafe', prompt_lower):
    matches.append("axiom-concurrency")

# Concurrency — generic terms gated
# UI-freeze symptoms (long async work blocking caller) — high signal for "ran on main" misuse.
if not non_ios and "axiom-concurrency" not in matches and re.search(r'main thread.{0,10}(block|freeze|hang|busy)|block.{0,15}main thread|(freeze|hang|stuck|frozen).{0,15}(ui|the ui|interface|screen)|(ui|the ui|interface|screen|app)\s+(freeze|hang|stuck|frozen)|freezes the (ui|app|screen|view)', prompt_lower):
    matches.append("axiom-concurrency")

# Performance
if re.search(r'memory leak|retain cycle|instruments\b.{0,10}(profil|trace|template)|time profiler|allocations\b.{0,5}(instrument|tool|track)|app launch.{0,5}(time|perf|slow|template|instrument)|launch times?\b|mergeable\s+librar|pre-?main\b|dyld\b|static initializer|first frame|extended launch|xctapplicationlaunchmetric|mxapplaunchmetric|\bcold launch\b|\bwarm launch\b|\b\d{1,3}\s*fps\b|drops?.{0,10}to.{0,5}\d+\s*fps|frame\s*rate.{0,15}(drop|low|stutter|janky|tank)|fps.{0,10}(drop|low|stutter|tank)|metrickit|mxmetric\w*|mxdiagnostic\w*|\bmetricmanager\b|statereporting|reportablemetadata|state reporter\b|per-?state metrics|crashreportextension|crash\s*report(er|ing)?\s*extension|crashedprocess|(top functions|run comparisons?).{0,40}(instruments?\b|profil|trace)|(instruments?\b|profil|trace).{0,40}(top functions|run comparisons?)', prompt_lower):
    matches.append("axiom-performance")

# Performance — generic terms gated
if not non_ios and "axiom-performance" not in matches and re.search(r'performance.{0,10}(slow|issue|bad|poor)|profil.{0,5}(app|cpu|memory)|battery drain|energy.{0,5}(issue|audit)|memory.{0,5}(grow|pressure|warning)|(slow|slug|sluggish).{0,15}(launch|startup)|launch.{0,15}(slow|sluggish|regress|too long)|startup.{0,5}(time|slow|perf)|(optimi[sz]e|speed\s*up)\w*\b.{0,15}\blaunch(?!\s*(day|date|week|checklist|e-?mail|plan|campaign|part(y|ner)|timeline|event|strateg|announce|cost|price|config|window|template|script|argument|option|flag|funnel|customer))\b|(optimi[sz]e|speed\s*up|reduce|trim|shorten|improve|cut|fix)\w*\b.{0,25}\b(app|application|cold|warm|first|initial)\s+(launch|start-?up)\b|(optimi[sz]e|speed\s*up|reduce|trim|shorten|improve)\w*\b.{0,25}\blaunch\s*(times?|path|phase|speed|perf\w*|sequence)\b|\bapp\w*\b.{0,30}\d+\s*(ms|sec\w*|second\w*|minute\w*)\s+to\s+launch\b|slow.{0,20}(after|when).{0,5}(tapping|tap).{0,15}(push|notification)|state reporting\b', prompt_lower):
    matches.append("axiom-performance")

# Networking
if re.search(r'urlsession|network\.framework|networkconnection\b|nwconnection\b|nwlistener', prompt_lower):
    matches.append("axiom-networking")

# Networking — generic terms gated
if not non_ios and "axiom-networking" not in matches and re.search(r'api.{0,5}(call|request|endpoint|fail)|http.{0,5}(request|error|status|timeout)|websocket|tls.{0,5}(handshake|error|fail)|certificate.{0,5}(pin|trust|error)', prompt_lower):
    matches.append("axiom-networking")

# Testing
if re.search(r'(xcode|xctest|xcresult).{0,40}coverage|coverage.{0,40}(xcode|xctest|xcresult)|xctest|xcuitest|swift\s*testing|@test\b|@suite\b|#expect\b|ui\s*test.{0,10}(fail|flak|slow|crash|record)|test.{0,10}(without simulator|faster|speed)|xcuivoiceoverservice|voiceoverservice|voice\s*over.{0,30}(ui\s*test|xctest|assert|spoken|utterance)|(ui\s*test|xctest).{0,30}voice\s*over|pseudoloc|nsdoublelocalizedstrings|appletextdirection|applelanguages|test\w*.{0,25}(resiz|window\s*sizes|rtl|right.to.left)|(resiz|rtl).{0,20}test', prompt_lower):
    matches.append("axiom-testing")

# Integration
if re.search(r'widgetkit|widgetcenter|reloadalltimelines|reloadtimelines|add.{0,10}widget|widget.{0,10}(timeline|entry|not updat|show|display)|widget.{0,30}(not updat|never updat|stale)|siri\b|sirikit|sirievaluations|siriscenario|sirimetadataanalyzer|skillsbundle|toolintent|generableentity|appschema|inplaymediaintent|in(?:addtasks|settaskattribute|snoozetasks|createnote|searchfornotebookitems|appendtonote|createtasklist|deletetasks)intent|mediaintents|audiosearch|audio\.playaudio|storekit|in-app purchase|iap\b|subscription\s*group|eventkit|ekevents|reminder.{0,5}(access|permiss)|cncontact|app\s*intent|app\s*shortcut|spotlight.{0,5}(index|search)|spotlightsearchtool|localization|string\s*catalog|live\s*activit|control\s*center.{0,5}(widget|control)|push\s*notif|background\s*task|bgtask|timer.{0,5}(pattern|crash|dispatch)|accessorysetupkit|asaccessorysession|asdiscoverydescriptor|accessory\s*(setup|pairing|picker)|weatherkit|weatherservice|callkit|cxprovider|pushkit|pkpushregistry|voip\s*(push|call|app)|livecommunicationkit|conversationmanager|cxcalldirectory|caller\s*id|call\s*directory|livecalleridlookup|assetpack\w*|ba-package|ba-serve|nsbundleresourcerequest|storedownloaderextension|badownloaderextension|pricingterms|billingplantype|commitmentinfo|redeemoption|offercoderedemption|presentoffercoderedeemsheet|bluetooth\s*channel\s*sounding|channelsounding|startchannelsoundingsession|cbchannelsounding|shareplay|groupactivit\w*|groupsession\w*|groupstateobserver|systemcoordinator|spatialtemplate\w*|spatial\s*persona|prepareforactivation|facetime.{0,20}(share|activity|session|watch\s*together|listen\s*together)|(watch|listen|play|workout|shop|read|explore|learn|create)\s*together\b', prompt_lower):
    matches.append("axiom-integration")

# Integration — generic asset/commerce phrases gated
# Spaced forms of the OS27 StoreKit/Background Assets vocabulary. Zero-space API
# tokens live ungated above; these phrase forms also appear in web/marketing/SaaS
# prompts, so they take the non_ios gate plus purchase/asset-context proximity.
if not non_ios and "axiom-integration" not in matches and re.search(r'background\s*assets\b|asset\s*packs?\b|apple\s*unity\s*plug|on.?demand\s*resources?\b.{0,50}(deprecat|migrat|asset|tag|bundle|ios|xcode|app\s*store|background\s*assets)|(deprecat\w*|migrat\w*|odr)\b.{0,40}on.?demand\s*resources|retention\s*messag\w*.{0,60}(subscription|cancel|app\s*store|storekit)|(subscription|cancel\w*|storekit|app\s*store).{0,60}retention\s*messag|billing\s*plan.{0,40}(subscription|commitment|iap|in.app|storekit|app\s*store)|(subscription|commitment|iap|in.app|storekit|app\s*store).{0,40}billing\s*plan|(subscription|monthly|plan)s?\b.{0,40}12.?month\s*commitment|12.?month\s*commitment.{0,40}(subscription|monthly|plan)|offer\s*codes?\b.{0,40}(redeem|redemption|storekit|app\s*store|iap|in.app|sheet)|(redeem|redemption)\w*.{0,30}offer\s*codes?\b', prompt_lower):
    matches.append("axiom-integration")

# Media
if re.search(r'avcapture|phpicker|photospicker|photo.{0,5}(library|picker|capture)|core\s*haptics|haptic|now\s*playing|shazamkit|audio\s*recogni|avfoundation|cpmappanel|allowsminiplayer|cpchargingstation|musickit|camera.{0,5}(capture|preview|session|app|launch)|center\s*stage|deferred\s*start|pro\s*video\s*storage|prores\b|smart\s*framing|dockkit|dockaccessory|dock\s*accessory|motorized.{0,12}(stand|dock)|playbackcoordinator|avdelegatingplaybackcoordinator|avplayerplaybackcoordinator|avplaybackcoordinationmedium|avcoordinatedplaybacksuspension|coordinatewithsession|coordinated\s*playback|playback\s*coordinat\w*|shareplay.{0,40}(playback|play|audio|video|media|sync|track|queue|position|timeline)|(playback|audio|video|media|sync|timeline).{0,40}shareplay|media\s*intelligence|facegroupanalyzer|videoanalyzer|highlightanalysisrequest|keyframeanalysisrequest|musicunderstanding|instrumentactivity|avcapturedevicedirectioncoordinator|avcapturedevicedescriptor|setexposuremodecustom|enabledexposuresignals|avcapturedeviceexposuresignal|continuousautofocustracking|cinematicvideometadata|lowlightvideonoisereduction|avcaptureancillarydata|recommendedlensaperturestops', prompt_lower):
    matches.append("axiom-media")

# CarPlay: the original narrow rule, which a month of real prompts showed never misfiring,
# plus CarPlay template class names (CPNowPlayingTemplate, CPListTemplate), which are
# unambiguous API tokens (Axiom-65q.2).
if "axiom-media" not in matches and (
        re.search(r"carplay.{0,12}(audio|now|map\s*panel|charging|mini\s*player|overlay)", prompt_lower)
        or (not non_ios and re.search(r"\bcp[a-z]*template", prompt_lower))):
    matches.append("axiom-media")

# Coverage via a test plan or scheme counts only beside an Apple signal: both words are general
# testing vocabulary (and Scheme is a language). Xcode, XCTest and xcresult are Apple-only.
if "axiom-testing" not in matches and ios_signal and re.search(
        r"test\s*plan.{0,40}coverage|coverage.{0,40}test\s*plan|scheme.{0,40}code\s*coverage|code\s*coverage.{0,40}scheme",
        prompt_lower):
    matches.append("axiom-testing")

# Media — generic terms gated (MediaIntelligence, MusicUnderstanding: "face grouping",
# "highlight reel", "key frames", "photos by person", "tempo", "bpm", "beatsPerMinute",
# "chorus/verse" also name OpenCV/ffmpeg/video-editing, heart-rate, and agile concepts;
# "inner/outer ultra wide" and "front camera" are also Android/Kotlin foldable-camera English;
# the bare "front camera" must live HERE, not in the ungated rule above — an ungated substring
# wins before any gated superstring can help.
# \b on `face` keeps interface/surface out; the lookbehind on `beat detect` keeps the
# spaced "heart beat detection" out (\b already blocks the closed "heartbeat"); the
# highlight, key-frame, tempo, bpm, and beatsPerMinute forms require detection verbs
# or music/video-noun proximity so animation keyframes, the verb sense of
# "highlights", and heart-rate vocabulary stay out (see TestNegativeRouting).
if not non_ios and "axiom-media" not in matches and re.search(
    r'\bface\s*(group|cluster)\w*|(group|cluster)\w*\s+faces'
    r'|(find|detect|extract|analyz\w*|generate).{0,30}video\s*highlights?|highlight\s*(reel|moments?)'
    r'|(video|clip)\s*key\s*frames?|key\s*frames?\s+(of|from|for)\s+((a|the|this|my|our)\s+)?(video|clip|movie)'
    r'|(representative|best)\s*key\s*frames?'
    r'|photos?\s+by\s+(person|people|face)|(a|the|my|our)\s+people\s+(view|album)'
    r'|\bmusic\w*\s+analy\w*|musical\s+(key|structure|feature)\w*'
    r'|(?<!heart[\s-])\bbeat\s*detect\w*|\bbeats?\s+(of|in)\s+(a\s+|the\s+|this\s+)?(song|track|music)'
    r'|\btempo\b.{0,40}(song|music|audio|bpm|beats?\b)'
    r'|(song|music|audio|tempo).{0,30}\bbpm\b|\bbpm\b.{0,30}(song|music|audio|tempo)'
    r'|(song|music|audio|tempo|rhythm)\w*.{0,40}beatsperminute|beatsperminute.{0,40}(song|music|audio|tempo|rhythm)'
    r'|(song|music|track)\w*.{0,30}\b(chorus|verse)\b'
    r'|(inner|outer)\s*ultra\s*wide|front\s*camera'
    # 27-cycle capture controls. "lens aperture" and "aperture priority" are
    # photography vocabulary either way, so routing them to the media suite is right;
    # "exposure signals" and "autofocus tracking" also read as finance/marketing and
    # generic CV English, so those two require camera/capture proximity.
    r'|lens\s*aperture|aperture\s*priority'
    r'|(exposure\s*signals?|auto\s?focus\s*tracking).{0,40}(camera|capture|avcapture|device|scene|video)'
    r'|(camera|capture|avcapture|video).{0,40}(exposure\s*signals?|auto\s?focus\s*tracking)'
    r'|low.?light\s*video\s*noise\s*reduction|cinematic\s*video\s*metadata', prompt_lower):
    matches.append("axiom-media")

# Accessibility
if re.search(r'voiceover|accessibility.{0,10}(label|hint|trait|value|issue|audit|fix)|dynamic type|color contrast|wcag|a11y|accessib.{0,10}(element|identif|action)|speak\s*screen|spoken\s*content|accessibility\s*reader|larger\s*text\b|accessibility\s*nutrition|\bdirect\s*touch|activation\s*point|button\s*shapes?\b|large\s*content\s*viewer|uilargecontentviewer|full\s*keyboard\s*access|switch\s*control\b(?!\s*(flow|statement|logic))|accessibilitysortpriority|generated\s*subtitle|(subtitle|caption)s?.{0,15}(video|player|avplayer)', prompt_lower):
    matches.append("axiom-accessibility")

# Caption styling. A navigation-bar subtitle is UI text, not a media caption, so styling
# questions about one belong to the nav-subtitle rules above, not here.
if "axiom-accessibility" not in matches and not re.search(r'nav(igation)?\s*(bar|item|title)|large\s*title|navigationsubtitle|largesubtitle', prompt_lower) and re.search(r'\b(subtitle|caption)\s*(styl|font|color|appearance|preview)', prompt_lower):
    matches.append("axiom-accessibility")

# AI
if re.search(r'foundation models|apple intelligence|@generable\b|languagemodelsession|on-device.{0,5}(ai|model|ml)|@guide\b.{0,10}(generat|struct)|private\s*cloud\s*compute|privatecloudcompute', prompt_lower):
    matches.append("axiom-ai")

# AI evaluations (Evaluations framework). Framework-specific tokens fire ungated;
# bare "eval" wording needs AI/model context or it swallows "evaluate my architecture".
if "axiom-ai" not in matches and re.search(r'evaluations\s*framework|import\s+evaluations|\.evaluates\b|modeljudgeevaluator|toolcallevaluator|evaluatorsbuilder|metricsaggregator|trajectoryexpectation|toolexpectation|argumentmatcher|samplegenerator|(model|llm)[\s-]*as[\s-]*(a[\s-]*)?judge|judge\s*drift|hill[\s-]?climb|\beval\w*\b.{0,40}(prompt|model|llm|\bai\b|generat|intelligen|summariz|inference|tool\s*call|trajector|agent)|(prompt|model|llm|\bai\b|generat|intelligen|summariz).{0,40}\beval\w*\b|(prompt|instruction|schema|model)\s*change.{0,40}(better|worse|improv|regress|help)|(better|worse|improv|regress).{0,40}(prompt|instruction|schema)\s*change|(regression|quality)\s*suite.{0,30}(\bai\b|model|prompt|llm|generat)', prompt_lower):
    matches.append("axiom-ai")

# Evaluations diagnostics — the framework fails SILENTLY, so the symptom phrasings
# look nothing like "write an eval suite". These are unambiguous enough to fire ungated.
if "axiom-ai" not in matches and re.search(r'aggregatevalue|subjectinferenceerror|evaluatorerrors|missingtranscript|evaluationcontext|structuredtranscript|cohen.{0,3}s?\s*kappa|quadratic.{0,10}kappa|samplingmode|\bgreedy\s*sampling|private.?cloud.?compute.{0,30}entitlement|unsupported\s+recursion.{0,30}evaluators|(metric|score|aggregate)\w*.{0,25}(returns?|reads?|is)\s*[-−]\s*1\b|pass\s*rate.{0,30}(went|going|goes)\s*up|(score|pass\s*rate)\w*.{0,30}(went|go|goes)\s*up.{0,30}(harder|hard|adversarial|edge)', prompt_lower):
    matches.append("axiom-ai")

# ML
if re.search(r'coreml|core\s*ml|mltensor|create\s*ml|mlmodel|convert.{0,10}(pytorch|tensorflow|onnx).{0,10}(coreml|ios)|model.{0,10}(quantiz|compress|palettiz)|speech.{0,5}(recogni|analyz|to.text)', prompt_lower):
    matches.append("axiom-ai")

# Speech / transcription (Speech framework: SpeechAnalyzer, SpeechTranscriber).
# The ML regex above only fires on the literal token `speech` followed by recogni/analyz/to-text,
# so the most common entry points fell straight through — `SpeechTranscriber` does not match it,
# and neither does "transcribe mic audio". Symptom phrasings for this framework rarely contain the
# word "speech" at all, which is exactly how the OS27 Speech delta shipped behind a shut door
# (9 of 11 representative prompts were NO MATCH at v27.0.0-beta.21).
#
# Split deliberately in two: zero-space API tokens are unambiguous and stay ungated, while
# `transcrib`/`transcription`/`dictation` are ordinary English words and MUST sit behind
# `not non_ios` like every other generic-term rule in this file — otherwise "transcribe audio with
# Whisper in Python" and "add dictation to our React app" route to axiom-ai.
# `speechanalyzer` is intentionally absent: the ML rule above already matches it (`speech`+`analyz`).
if "axiom-ai" not in matches and re.search(
    r'speechtranscriber|speechdetector|dictationtranscriber'
    r'|insufficientresources|cannotconfigureaudiosystem'
    r'|captureinputsequenceprovider|assetinputsequenceprovider|analyzerinput'
    r'|ignoresresourcelimits|assetinventory|assetinstallationrequest', prompt_lower):
    matches.append("axiom-ai")

# Speech — generic English terms gated (transcribe/dictation are not Apple-only words)
if not non_ios and "axiom-ai" not in matches and re.search(
    r'transcrib|transcription|dictation|voice\s*input|speech\s*model'
    r'|(convert|turn).{0,12}(audio|mic|microphone|recording|speech).{0,12}to.{0,5}text'
    r'|(live|real.?time|automatic).{0,10}caption', prompt_lower):
    matches.append("axiom-ai")

# Vision
if re.search(r'vision\s*framework|visionkit|vnrequest|vndetect|vnclassif|vnrecogni|vncoreml|vnimage|vngenerateforeground|vngenerateattention|subject.{0,5}(segment|lift)|hand\s*pose|body\s*pose|text\s*recogni|barcode.{0,5}(scan|detect)|document\s*scan|datascanner', prompt_lower):
    matches.append("axiom-vision")

# Games/Graphics
if re.search(r'spritekit|scenekit|realitykit|skscene|skspritenode|skphysics|realityview|arview|game.{0,5}(loop|scene|physics)|touchcontroller|tctouch|tcbutton|tcthumbstick|tccontrol|gccontroller|gcvirtualcontroller|gcspatialaccessory|extendedgamepad|gamecontroller|gcmouse|gckeyboard|didchangesize|resizefill', prompt_lower):
    matches.append("axiom-games")

# Games — generic input terms gated
if not non_ios and "axiom-games" not in matches and re.search(r'game\s*controller|virtual\s*controller|\bgamepads?\b|spatial\s*accessor|controller.{0,12}home\s*button|letterbox\w*.{0,30}(game|scene|resiz|window)|(game|scene|window)\w*.{0,30}letterbox\w*|touch\s*controls?\b.{0,40}(game|gaming|\bport(ed|ing)?\b|controller|thumbstick|joystick|on.?screen)|(game|gaming|\bport(ed|ing)?\b|controller|thumbstick|joystick|on.?screen).{0,40}touch\s*controls?\b', prompt_lower):
    matches.append("axiom-games")

# Graphics (Metal/GPU — separate from games)
if re.search(r'metal\b.{0,10}(shader|render|migrat|buffer|texture|pipeline)|opengl.{0,10}(migrat|metal|convert)|gpu.{0,10}(render|compute)|promoti|variable.{0,5}refresh.{0,5}rate|usdkit|usdz\b|gaussian\s*splat|metalperftrace|mtltensor|tensorops|metalfx|projective\s*texture|reverb\s*mesh|realitykit|realityview|drawablesize|cametallayer|mtkview', prompt_lower):
    matches.append("axiom-graphics")

# Graphics — generic terms gated
if not non_ios and "axiom-graphics" not in matches and re.search(r'nav(igation)?\s*mesh|neural\s*render|metal\s*tensor|\busd\b.{0,30}(file|stage|prim|layer|scene|asset|model|export|convert|composit)', prompt_lower):
    matches.append("axiom-graphics")

# App Store / Shipping
if re.search(r'app store.{0,10}(reject|review|submiss|connect|metadata)|xcode\s*cloud|privacy manifest|app review|export compliance|age rating|app.{0,5}(submit|upload|distribut)|app\s*clip|asset\s*librar\w*.{0,40}(app\s*store|connect|review)|(app\s*store|connect).{0,40}asset\s*librar|creative\s*assets?.{0,60}(app\s*store|connect|submi|review)|(app\s*store|connect).{0,60}creative\s*assets?|uilaunchscreen|launch\s*screen.{0,25}(requir|reject|submi|store|missing|mandat|validat)|(missing|no|without)\s+launch\s*screen', prompt_lower):
    matches.append("axiom-shipping")

# TestFlight named as a release milestone ("next TestFlight release", "the TestFlight readme")
# is planning talk: 12 of 15 real fires on bare "testflight" were that (Axiom-65q.2). Any other
# mention still routes, and so does a milestone mention beside TestFlight work or a symptom
# ("the latest TestFlight build crashes", "TestFlight release stuck in Processing"). Crash
# triage is the crash-corpus side of shipping; gated because web and Android teams triage
# crashes too.
TESTFLIGHT_MILESTONE = (r"(?:next|this\s*week['\u2019]?s|current|previous|prev|last|latest)\s+testflight"
                        r"|testflight\s+(?:release|readme|notes?)\b")
TESTFLIGHT_WORK = (r"testflight.{0,40}(crash|fail|stuck|process|reject|expir|invit|tester|upload|missing|install"
                   r"|\bhang|\bhung|broken|show\w*\s+up"
                   r"|((?:won|can|don|doesn|didn|isn|wasn|aren|weren)['’]?t|cannot|can\s+not|(?:does|did|is|was|are|do)\s+not|never)"
                   r"\s+(open|launch|load|install|work|show|appear)"
                   r"|compliance|what\s*to\s*test)|(crash|fail|stuck|upload|invit|tester)\w*.{0,40}testflight")
if "axiom-shipping" not in matches and (
        "testflight" in re.sub(TESTFLIGHT_MILESTONE, " ", prompt_lower) or re.search(TESTFLIGHT_WORK, prompt_lower)):
    matches.append("axiom-shipping")
if not non_ios and "axiom-shipping" not in matches and re.search(r'triage.{0,40}crash|crash\w*.{0,40}triage', prompt_lower):
    matches.append("axiom-shipping")

# Xcode Organizer: crash logs and feedback are shipping work, hang/energy/launch/disk-write
# reports are performance work. "Organizer" alone is an everyday word (file organizer,
# event organizer), so these need Xcode or a "... reports/logs" phrase beside it.
ORGANIZER_CONTEXT = r"xcode|\b(crash|hang|energy|feedback|launch|disk\s*write)\w*\s+(reports?|logs?)\b"
if re.search(r"\borganizer\b", prompt_lower) and re.search(ORGANIZER_CONTEXT, prompt_lower):
    if "axiom-shipping" not in matches and re.search(
            r"\borganizer\b.{0,40}\b(crash|feedback)|\b(crash|feedback)\w*.{0,40}\borganizer\b", prompt_lower):
        matches.append("axiom-shipping")
    if "axiom-performance" not in matches and re.search(
            r"\borganizer\b.{0,40}\b(hang|energy|metric|launch|disk\s*write)"
            r"|\b(hang|energy|metric)\w*.{0,40}\borganizer\b", prompt_lower):
        matches.append("axiom-performance")

# Shipping — generic commerce terms gated
if not non_ios and "axiom-shipping" not in matches and re.search(r'retention\s*messag\w*.{0,60}(subscription|cancel|app\s*store|storekit)|(subscription|cancel\w*|storekit|app\s*store).{0,60}retention\s*messag|product\s*page\s*header|volume\s*(purchas|pricing).{0,50}(subscription|seat|app\s*store|\basm\b|\babm\b|apple)|(subscription|seat\w*|app\s*store|\basm\b|\babm\b).{0,50}volume\s*(purchas|pricing)|group\s*purchas|(group|organization)s?\b.{0,20}subscription|subscription.{0,20}(group|organization)|(subscription|purchas\w*|storekit|app\s*store).{0,60}seat.{0,15}(count|pricing|assign)|seat.{0,15}(count|pricing|assign).{0,60}(subscription|purchas\w*|storekit|volume\s*pricing)', prompt_lower):
    matches.append("axiom-shipping")

# macOS
# Note: bare "macos"/"mac os" is intentionally NOT matched — it fires on host-OS
# version mentions ("on macOS 26.3"). Require intent-qualifying terms instead.
if re.search(r'mac\s*app(?:lication)?s?\b|macos.{0,15}(app|build|sandbox|develop|distribut|notariz|menubar|window|toolbar|sign)|appkit|(cross.?team|(another|other|different)\s*team\S{0,3}).{0,20}app\s*container|app\s*container.{0,25}(cross.?team|(another|other|different)\s*team)|screencapturekit|scstream\b|scshareablecontent|sccontentfilter|sccontentsharingpicker|scscreenshotmanager|screcordingoutput|nstoolbar|nsviewrepresentable|nshostingcontroller|nshostingview|nshostingmenu|nshostingscene|nsviewcontrollerrepresentable|nscontrol\b|nsstatusitem|status\s*items?\b.{0,40}(window|menu|keyboard|expand)|menu\s*bar.{0,15}status\s*item|nswindowrestoration|encoderestorablestate|nsrefreshcontroller|nstextselectionmanager|nsglasseffect|cornerconfiguration|concentric.{0,10}corner|corner.{0,12}concentric|windowgroup|menubarextra|utilitywindow|commandmenu|commandgroup|focusedscenevalue|app\s*sandbox|sandbox.{0,10}(violat|entitlement|bookmark)|security.{0,5}scoped|notariz|notarytool|developer\s*id|hardened\s*runtime|sparkle.{0,5}(update|framework|auto)|\.dmg\b|distribut.{0,10}outside|menu\s*bar.{0,5}(extra|command|item)|\bcatalyst\b|maccatalyst|designed\s*for\s*ip(?:ad|hone)|ios\s*apps?\s*on\s*(?:apple\s*silicon|mac)|isiosapponmac|tablecolumn|swiftui\s*table|multi.?column\s*table|\.inspector\b|inspector\s*(column|panel|pane)|navigationdocument|uidocumentproperties|proxy\s*icon|uiprintinteraction\w*|nsprintoperation|backingscalefactor|\bns(?:pan|click|press|magnification|rotation)?gesturerecognizer|\bnsslider\b|\bnsbutton\b|\bnsview\b|nsistouchnative|nsviewgesturerecognizerisexclusive|exclusivegesturebehavior|touchcapabilities|directtouchsystemgestures|\bmac(?:book)?s?\b(?!\s*sim)[^,.;:?!]{0,30}(?:touch[\s-]*(?:display|screen)|touchscreen|multi.?touch|direct\s*touch)|(?:touch[\s-]*(?:display|screen)|touchscreen|multi.?touch)\s*(?:on\s*(?:the\s*)?)?mac(?:book)?s?\b(?!\s*sim)|\btouch\s+(?:over|via|through|with|on)\s+sidecar\b|\bsidecar\b.{0,25}\btouch\s*(?:input|support|screen|gesture|event)s?\b', prompt_lower):
    matches.append("axiom-macos")

# navigationSubtitle is iPhone/iPad API too (axiom-swiftui skills/toolbars.md), so it spends a
# macOS slot only with Mac or window-title context (skills/windows.md).
if "axiom-macos" not in matches and re.search(r'navigationsubtitle', prompt_lower) and re.search(r'\bmac|catalyst|window|title\s*bar', prompt_lower):
    matches.append("axiom-macos")

# watchOS
if re.search(r'\bwatchos\b|apple\s*watch|wcsession|watchconnectivity|watch\s*connectiv|smart\s*stack.{0,10}widget|\bcomplications?\b|relevancekit|clockkit|wkapplication|wkinterface|digital\s*crown', prompt_lower):
    matches.append("axiom-watchos")

# Health & fitness (HealthKit / WorkoutKit)
if re.search(r'healthkit|hkworkout|hkliveworkout|workoutkit|hkquery|hkobserver|hkanchored|hksamplequery|hkhealthstore|hksample|hkquantity|hkcategor|hkstatistic|hkactivit|health\s*(permission|data|store)|workout\s*(session|builder|recovery|mirror|build)', prompt_lower):
    matches.append("axiom-health")

# Real-world payments (Apple Pay / Wallet / Tap to Pay)
# NOT in-app purchase / IAP — that belongs to axiom-integration
if re.search(r'apple\s*pay|pkpayment|pkpaymentauthorization|passkit|\bpkpass\b|wallet\s*pass|tap\s*to\s*pay|tap\s*to\s*present\s*(an?\s*)?ids?\b|mobiledocumentreader|proximity\s*reader|orders?\s*in\s*wallet|merchant\s*(id|capabilit|identifier)|payment\s*(request|network|method)|postergeneric|poster\s*generic|featuredactions|featured\s*actions?\b.{0,30}pass|pass\b.{0,30}featured\s*actions?|pass\s*designer|pkpasstemplate|\bbuildpass\b|customerengagement|codabar|pkbarcodeformat', prompt_lower):
    matches.append("axiom-payments")

# Design
if re.search(r'human interface|hig\b|liquid glass|glass\s*[-]?\s*effect\b|glasseffectcontainer|glasseffectlayer|sf symbol|symbol.{0,5}(effect|variablevalue|render)|typography.{0,10}(ios|swift|app)|design.{0,5}(system|pattern|token)|app.{0,5}(entry|onboard)|launch\s*(screen|image|storyboard)\b|app\s*launch\s*(experience|animation|sequence)\b|authentication.{0,5}(flow|screen|ui)|concentric.{0,10}(corner|rectangle)|corner.{0,12}concentric', prompt_lower):
    matches.append("axiom-design")

# The Liquid Glass opt-out key (skills/liquid-glass.md). Its name, in any spelling, is Apple-only
# and stays ungated. "Design compatibility key/mode/flag/setting" is also AutoCAD, Figma, Ant
# Design, and SQL Server vocabulary, so it needs an iOS signal or a plist mention; "key" is not
# context ("registry key", "config key"). Opting out of / disabling / turning off "the new
# design" needs an OS 26/27 version or a plist mention, because without one it is usually the
# app's own redesign. Accepted loss: phrasings with no Apple context or no version.
os_27_cycle = re.search(r'\b(i|ipad|mac|watch|tv|vision)?os\s*2[67]\b', prompt_lower)
if "axiom-design" not in matches and (re.search(r'designrequirescompat', prompt_lower) or ((ios_signal or re.search(r'\bplist', prompt_lower)) and re.search(r'design[\s-]*compat[ai]bility\b.{0,15}\b(key|mode|flag|setting)s?\b', prompt_lower)) or ((os_27_cycle or re.search(r'\bplist', prompt_lower)) and re.search(r'(opt\w*[\s-]*out|disabl\w*|turn\w*\s*off)\b.{0,25}\bnew\s*((i|ipad|mac)?os\s*2[67][.\d]*\s*)?(design|look|appearance)\b', prompt_lower))):
    matches.append("axiom-design")

# UIKit
if re.search(r'uikit|uiview\b|uiviewcontroller|auto\s*layout|nslayoutconstraint|uiviewrepresentable|uihostingcontroller|combine\b.{0,10}(publisher|subscriber|sink|assign)|textkit|nstextlayoutmanager|uilabel|uitableview|uicollectionview|pencilkit|pkcanvasview|pktoolpicker|pkdrawing|apple\s*pencil|paperkit|papermarkup|uicornerconfiguration|cornerconfiguration|encoderestorablestate|iphone\s*mirroring|indirectinputevents|(uiscene)?sizerestrictions|uipointerinteraction|uihovergesture|uikeycommand|discoverabilitytitle|uiapplicationscenemanifest|scene\s*manifest|readablecontentguide|uilayoutguide|layoutmarginsguide|nscollectionlayout|compositional\s*layout|self.?sizing\s*cell|systemlayoutsizefitting|scenediddisconnect|staterestorationactivity|activatescenesession|uiscenesessionactivationrequest|activeappearance|uiscribble\w*|\bscribble\b.{0,30}(handwrit|pencil|text|disable)|per.?(window|scene)\s*undo|undo\s*manager.{0,35}(window|scene)|(window|scene).{0,35}undo\s*manager|undo\w*\s.{0,20}(another|other|wrong)\s*window|resiz\w*.{0,20}(window|scene|screen|apps?\b|layout|support|readiness|ready|mode|model)|(window|scene|screen|apps?\b|layout|free.?form).{0,20}resiz\w*|uitoolbar|uinavigationbar|uitabbar\w*|uibarbuttonitem', prompt_lower):
    matches.append("axiom-uikit")

# "foldable" is cross-platform vocabulary — gated. It shipped ungated in the rule above
# and routed Android/Kotlin foldable prompts to UIKit (test_foldable_vocabulary_is_gated).
if "axiom-uikit" not in matches and not non_ios and re.search(r'foldable|folding\s*(iphone|ipad|device|display|screen)', prompt_lower):
    matches.append("axiom-uikit")

# Nav-bar subtitles (iOS 26; skills/uikit-modernization.md). The large/attributed variants and
# appearance keys are Apple-only. Bare "largeSubtitle" is a plausible prop name, so it takes the
# non_ios gate and skips the `.largeSubtitle` placement spelling. Bare "subtitleView" is not
# Apple-only (Media3/ExoPlayer ships one, and Android has navigation bars too), so it needs an
# iOS signal or UIKit's own navigation-item/large-title vocabulary.
if "axiom-uikit" not in matches and (re.search(r'uinavigationitem|largesubtitleview|attributedsubtitle|subtitletextattributes|navigationitem\.\w*subtitle', prompt_lower) or nav_subtitle_phrase or (not non_ios and re.search(r'(?<!\.)\blargesubtitle\b', prompt_lower)) or ((ios_signal or re.search(r'navigation\s*item|large\s*title', prompt_lower)) and re.search(r'\bsubtitleview\b', prompt_lower))):
    matches.append("axiom-uikit")

# Swift language
if re.search(r'noncopyable|~copyable|consuming\s+func|borrowing\s+func|transferable\b|draggable|dropdestinat|file\s*promis\w*|nsfilepromise\w*|deep\s*link.{0,5}debug|swift.{0,5}(idiom|modern|pattern|style|convention)', prompt_lower):
    matches.append("axiom-swift")

# Location
if re.search(r'core\s*location|cllocation|clmonitor|clgeocoder|mapkit|mkmap|mkannotation|mkdirection|geofenc|region\s*monitor|significant.{0,5}location|clauthorization|location.{0,5}(service|permiss|track|updat|manag|accura)|clbodyidentifiable|heading(orientation|body)|(compass|magnetic)\s*heading|trueheading|pointofinterest(category|filter)', prompt_lower):
    matches.append("axiom-location")

# Security
if re.search(r'keychain|secitem|seckey|secaccess|passkey.{0,5}(implement|add|creat|auth)|code\s*sign|provisioning\s*profile|certificate.{0,10}(sign|identity|distribut)|encrypt.{0,10}(data|file|aes|chacha)|cryptokit|secureenclave|app\s*attest|dcappattest|devicecheck|prompt\s*injection|secur.{0,25}(agentic|ai\s*agent|llm|ai\s*feature)|agentic.{0,25}(secur|risk|threat)|ontoolcall|historytransform|authenticationpolicy|lock.{0,3}screen.{0,20}(intent|siri)|verify\s*(identity\s*)?with\s*(apple\s*)?wallet|digital\s*ids?\b|\beu\s*pid\b|\bmdls?\b(?!\s*(file|mesh|asset|model|material|format))(?=.{0,30}(request|verif|wallet|reader|licen|credential))|(request|verif|accept|present|read)\w*\s+(an?\s+|the\s+)?mdls?\b(?!\s*(file|mesh|asset|model|material|format))|passport.{0,30}(verif|wallet|digital\s*id)|\bsd-?jwt|(over\s*(18|19|21)\b(?!\s*(pass|item|card|coupon|ticket))|over\s*the\s*age|\bage\s*(verif|check|gate|requir)|government[\s-]*(issued\s*)?ids?\b|driver.{0,3}s?\s*licen|identity\s*(document|card|verif|check)|(photo|state)\s*id\s*(card|document)|national\s*ids?\b|\bid\s*card).{0,40}\bwallet\b|\bwallet\b.{0,30}(government[\s-]*(issued\s*)?ids?\b|driver.{0,3}s?\s*licen|identity\s*(document|card|verif|check)|(photo|state)\s*id\s*(card|document)|national\s*ids?\b|\bid\s*card|age\s*verif)|\b(their|your|my|his|her)\s+(photo\s+|government\s+|state\s+)?ids?\s+(card\s+)?(in|from)\s+(the\s+)?(apple\s+)?wallet\b(?!\s*(table|api|db|database|model|schema|column|row))|digital\s*credential|verifiable\s*credential|identity\s*document|pkidentity|openid4vp|\bmdoc\b.{0,40}(response|reader|credential|identity|issuer|wallet|iso)|iso\s*-?\s*18013|mobile\s*driver.{0,2}s?\s*licen[cs]e', prompt_lower):
    matches.append("axiom-security")

# Apple docs (iOS version uncertainty, API lookups)
if re.search(r'\b(is|was|has|will)\s+ios\s*(19|2[0-9])(\.\d+)?\s+(?:(?:been|be|even|already|officially|actually)\s+)?(out|real|released|available|a\s+thing)\b'
              r'|\bios\s*(19|2[0-9])(\.\d+)?\s+(is|was|has\s+been)\s+(out|real|released|available|a\s+thing)\b'
              r'|does.*ios.*exist|\bcurrent\b.{0,30}\bios\b|which ios|what.*ios.*version|wwdc.{0,5}(session|video|transcript|20\d\d)', prompt_lower):
    matches.append("axiom-apple-docs")

# Xcode MCP
if re.search(r'xcode\s*mcp|mcpbridge|xcrun\s*mcp|xcode.{0,5}(read|build|test|preview).{0,10}mcp', prompt_lower):
    matches.append("axiom-xcode-mcp")

# Device control (Device Hub, devicectl) — Xcode-independent device/simulator control
# owned by axiom-tools (skills/device-control-ref.md). Deliberately NOT bare "simctl"
# (too broad — push/openurl/location route to their own domains).
if re.search(r'device\s*hub|\bdevicectl\b|(control|drive|manage).{0,25}(simulator|device).{0,20}without.{0,10}xcode|(simulator|device).{0,20}without.{0,10}xcode\s*(run|open|is|be)', prompt_lower):
    matches.append("axiom-tools")

# The crash tool by name, and `xcsym`, the command axsym replaced; also inside an MCP
# tool name (`axiom_xcsym_crash`), where `\b` sees no boundary at the underscores.
if re.search(r'(?<![a-z0-9])(axsym|xcsym)(?![a-z0-9])', prompt_lower):
    matches.append("axiom-tools")

# Native simulator UI. Keep ordinary accessibility implementation prompts on
# axiom-accessibility without also routing them to the simulator CLI.
# `xcui` is the command axui replaced; matched as typed, so XCUI in test prose does not count.
if re.search(r'\baxui\b', prompt_lower) or re.search(r'\bxcui\b', prompt) or (
    re.search(r'\bsimulators?\b', prompt_lower)
    and re.search(r'\bui\s+tree\b|\bnative\s+accessibility\s+audit\b'
                  r'|\bvoice\s*over\b.{0,35}\b(utterance|speech|saying|traversal|spoken)\b'
                  r'|\b(actual|spoken|computed)\s+(speech\s+from\s+)?voice\s*over\b', prompt_lower)
):
    matches.append("axiom-tools")

# --- Output ---
# See the `axiom_meta` gate above: a prompt ABOUT Axiom's internals clears ALL
# matches, not just related ones. Deliberate — under "over-invoking is worse than
# under-invoking", a whole-prompt suppression is the cheaper error, and the model's
# own description matcher still runs as a backstop.
if axiom_meta:
    matches = []

if not matches:
    print("{}")
    sys.exit(0)

# Dedupe before capping — some rules (AI, ML) append the same skill unguarded, and a
# duplicate would waste one of the 3 slots below. dict.fromkeys preserves first-seen order.
# Limit to top 3 matches (more is noise)
matches = list(dict.fromkeys(matches))[:3]

if len(matches) == 1:
    skill = matches[0]
    context = f"Axiom: This prompt matches `{skill}`. Invoke it before responding."
else:
    skill_list = ", ".join(f"`{s}`" for s in matches)
    context = f"Axiom: This prompt matches: {skill_list}. Invoke the most relevant one(s) before responding."

output = {
    "hookSpecificOutput": {
        "hookEventName": "UserPromptSubmit",
        "additionalContext": context,
    }
}

print(json.dumps(output))
