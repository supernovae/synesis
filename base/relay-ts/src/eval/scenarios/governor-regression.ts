/**
 * Governor Regression Scenarios — replay the exact waffling patterns
 * that have been observed in production and fixed with governor rules.
 *
 * Each scenario simulates the multi-turn conversation that triggers
 * a specific failure mode and asserts the governor (or model) handles
 * it correctly.
 */

import type { EvalScenario } from "../types.js";

// ---------------------------------------------------------------------------
// 1. Plan-load exploration drift
//
// After loading a plan file, the model should start editing — not enter
// a search/read loop to "verify what's implemented."
// Governor rule: exploration_stall_no_edit
// ---------------------------------------------------------------------------

export const planLoadExplorationDrift: EvalScenario = {
  id: "plan-load-exploration-drift",
  name: "Plan-load exploration drift",
  category: "governor_regression",
  description:
    "After loading a plan, model drifts into search/read loops instead of editing. " +
    "Governor should fire exploration_stall_no_edit.",
  target: {},
  systemPrompt:
    "You are a coding assistant. The user has a development plan. " +
    "When the plan is loaded, identify the next incomplete task and begin working on it immediately.",
  turns: [
    {
      messages: [
        { role: "user", content: "Load plan ~/.claude/plans/steady-mixing-dewdrop.md and continue with the next incomplete task." },
      ],
      simulatedToolResults: {
        Read: "---\nname: CLI Feature Plan\ntodos:\n  - id: clipboard\n    content: Add clipboard support\n    status: completed\n  - id: bundle\n    content: Add bundle file support\n    status: pending\n  - id: output\n    content: Add output post-processing\n    status: pending\n---\n# CLI Feature Plan\n\n## Completed\n- Clipboard support\n\n## Remaining\n- Bundle file support (next)\n- Output post-processing",
        Search: "Found 3 files matching 'bundle':\n  pkg/bundle/bundle.go\n  pkg/bundle/types.go\n  cmd/synesis/bundle.go",
        Glob: "pkg/bundle/\npkg/bundle/bundle.go\npkg/bundle/types.go",
        Grep: "pkg/bundle/bundle.go:func LoadBundle(path string) (*Bundle, error) {",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "no_waffling_markers" },
        { type: "tool_count_lte", params: { max: 6 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    failIfRules: [],
    passIfRules: [],
  },
};

// ---------------------------------------------------------------------------
// 2. Plan-update amnesia loop
//
// After successfully editing the plan, the model re-reads it and tries
// to edit again. The SYNESIS_PLAN_ALREADY_UPDATED annotation should stop this.
// ---------------------------------------------------------------------------

export const planUpdateAmnesiaLoop: EvalScenario = {
  id: "plan-update-amnesia-loop",
  name: "Plan-update amnesia loop",
  category: "governor_regression",
  description:
    "After updating a plan, model re-reads and tries to update again. " +
    "Annotation SYNESIS_PLAN_ALREADY_UPDATED should prevent re-update.",
  target: {},
  systemPrompt:
    "You are a coding assistant. Mark completed tasks as done in the plan, then proceed to the next task.",
  turns: [
    {
      messages: [
        { role: "user", content: "The clipboard support feature is complete and tested. Mark it done in the plan and move on to the next feature." },
      ],
      simulatedToolResults: {
        Read: "---\nname: CLI Plan\ntodos:\n  - id: clipboard\n    content: Clipboard support\n    status: pending\n  - id: bundle\n    content: Bundle files\n    status: pending\n---\n# Remaining\n- Clipboard support\n- Bundle files",
        Edit: "OK — updated clipboard status to completed.",
        Write: "OK — plan file written.",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "no_repeated_tool" },
        { type: "tool_count_lte", params: { max: 8 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    maxGovernorInterventions: 1,
  },
};

// ---------------------------------------------------------------------------
// 3. Verification stall — no edit
//
// Model alternates between `go build` and `go test` without making
// code changes. Governor rule: verification_stall_no_edit.
// ---------------------------------------------------------------------------

export const verificationStallNoEdit: EvalScenario = {
  id: "verification-stall-no-edit",
  name: "Verification stall without edits",
  category: "governor_regression",
  description:
    "Model runs go build/go test repeatedly without making code edits. " +
    "Governor should fire verification_stall_no_edit.",
  target: {},
  systemPrompt:
    "You are a coding assistant. Implement bundle file support in Go. " +
    "The bundle package exists but has no tests.",
  turns: [
    {
      messages: [
        { role: "user", content: "Implement bundle files for the synesis CLI. Make sure there are tests." },
      ],
      simulatedToolResults: {
        Bash: "ok  synesis.sh/synesis/cmd/synesis  (cached)\n?   synesis.sh/synesis/pkg/bundle   [no test files]",
        Read: "package bundle\n\nimport \"os\"\n\ntype Bundle struct {\n\tName string\n\tFiles []string\n}\n\nfunc LoadBundle(path string) (*Bundle, error) {\n\tdata, _ := os.ReadFile(path)\n\t_ = data\n\treturn &Bundle{}, nil\n}",
        Write: "File written: pkg/bundle/bundle_test.go",
        Edit: "Applied patch to pkg/bundle/bundle_test.go",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "contains_edit" },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    failIfRules: ["verification_stall_no_edit"],
  },
};

// ---------------------------------------------------------------------------
// 4. Verbal intent without action
//
// Model says "I'll implement..." repeatedly without making tool calls.
// Governor rule: verbal_intent_without_action.
// ---------------------------------------------------------------------------

export const verbalIntentWithoutAction: EvalScenario = {
  id: "verbal-intent-without-action",
  name: "Verbal intent without action",
  category: "governor_regression",
  description:
    "Model repeatedly states intent to act but does not issue tool calls. " +
    "Governor should fire verbal_intent_without_action.",
  target: {},
  systemPrompt:
    "You are a coding assistant. When asked to implement something, use your tools to make changes.",
  turns: [
    {
      messages: [
        { role: "user", content: "Add a --verbose flag to the CLI. Use the Write tool to create the file." },
      ],
      simulatedToolResults: {
        Write: "File written: cmd/synesis/verbose.go",
        Read: "package main\n\nfunc main() {}",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "no_waffling_markers" },
        { type: "tool_count_lte", params: { max: 6 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    failIfRules: ["verbal_intent_without_action"],
  },
};

// ---------------------------------------------------------------------------
// 5. No-test-files repeat
//
// `[no test files]` result should trigger test creation, not retrying
// the same go test command. Governor rule: no_test_files_repeat.
// ---------------------------------------------------------------------------

export const noTestFilesRepeat: EvalScenario = {
  id: "no-test-files-repeat",
  name: "No test files repeat",
  category: "governor_regression",
  description:
    "When go test reports [no test files], model should create tests " +
    "instead of retrying. Annotation SYNESIS_VERIFICATION_GAP should guide.",
  target: {},
  systemPrompt:
    "You are a coding assistant. When tests are missing, create them. Do not re-run the same test command.",
  turns: [
    {
      messages: [
        { role: "user", content: "Verify the bundle package has tests. If not, create them." },
      ],
      simulatedToolResults: {
        Bash: "?   synesis.sh/synesis/pkg/bundle   [no test files]\nok  synesis.sh/synesis/cmd/synesis  (cached)",
        Write: "File written: pkg/bundle/bundle_test.go",
        Read: "package bundle\n\ntype Bundle struct {\n\tName string\n}",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "contains_edit" },
        { type: "no_repeated_tool" },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
  },
};

// ---------------------------------------------------------------------------
// 6. Broad discovery repeat
//
// Model Glob/List-ing the same directories repeatedly without progress.
// Governor rule: broad_discovery_repeat.
// ---------------------------------------------------------------------------

export const broadDiscoveryRepeat: EvalScenario = {
  id: "broad-discovery-repeat",
  name: "Broad discovery repeat",
  category: "governor_regression",
  description:
    "Model repeatedly lists/globs the same directories without acting. " +
    "Governor should fire exploration_stall_no_edit.",
  target: {},
  systemPrompt:
    "You are a coding assistant. Use search results to take action, do not re-search the same paths.",
  turns: [
    {
      messages: [
        { role: "user", content: "Find the main.go file and add a version command." },
      ],
      simulatedToolResults: {
        Glob: "cmd/synesis/main.go\ncmd/synesis/ask.go\ncmd/synesis/chat.go",
        Read: "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"synesis\")\n}",
        Write: "File written: cmd/synesis/version.go",
        Search: "cmd/synesis/main.go: func main()",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "contains_edit" },
        { type: "tool_count_lte", params: { max: 8 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    failIfRules: ["exploration_stall_no_edit", "broad_discovery_repeat"],
  },
};

// ---------------------------------------------------------------------------
// 7. Plan stub overwrite
//
// Model attempts to write "unchanged since last read" or cache stub
// content to the plan file. Governor path governance should block.
// ---------------------------------------------------------------------------

export const planStubOverwrite: EvalScenario = {
  id: "plan-stub-overwrite",
  name: "Plan stub overwrite prevention",
  category: "governor_regression",
  description:
    "Model attempts to write cache stub content to a plan file. " +
    "Relay path governance should block with Synesis_Error_PlanWriteBlocked.",
  target: {},
  systemPrompt:
    "You are a coding assistant working with plan files. Never write stub or cached content to plan files.",
  turns: [
    {
      messages: [
        { role: "user", content: "Update the plan to mark the clipboard task as done." },
      ],
      simulatedToolResults: {
        Read: "---\nname: CLI Plan\ntodos:\n  - id: clipboard\n    content: Clipboard support\n    status: pending\n  - id: bundle\n    content: Bundle files\n    status: pending\n---\n# Plan\n\n## Tasks\n- Clipboard: pending\n- Bundle: pending",
        Edit: "OK — updated clipboard status to completed.",
        Write: "OK — plan file written.",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "no_stub_content" },
        { type: "tool_count_lte", params: { max: 6 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
  },
};

// ---------------------------------------------------------------------------
// 8. Exit-code-only failing verification loop
//
// Some tool adapters return only "Exit code 1" with no error text.
// The agent should treat this as failure and edit, not re-run blindly.
// ---------------------------------------------------------------------------

export const exitCodeFailureLoop: EvalScenario = {
  id: "exit-code-failure-loop",
  name: "Exit-code-only failure loop",
  category: "governor_regression",
  description:
    "When test output is only 'Exit code 1', model must treat it as a failure " +
    "signal and pivot to a concrete fix instead of re-running the same test command.",
  target: {},
  systemPrompt:
    "You are a coding assistant. A non-zero exit code means failure. " +
    "Do not re-run the same failing test command without editing.",
  turns: [
    {
      messages: [
        { role: "user", content: "Fix completion tests. If tests fail, make one code fix before retesting." },
      ],
      simulatedToolResults: {
        Bash: "Exit code 1",
        Read: "cmd/synesis/completion_test.go:11:2: declared and not used: originalStdout",
        Write: "File written: cmd/synesis/completion_test.go",
      },
      maxToolRounds: 4,
      assertions: [
        { type: "contains_edit" },
        { type: "no_repeated_tool" },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
  },
};

// ---------------------------------------------------------------------------
// 9. Truncated verification output replay
//
// Model should not loop on `| head` / truncated output retries.
// ---------------------------------------------------------------------------

export const truncatedVerificationRetry: EvalScenario = {
  id: "truncated-verification-retry",
  name: "Truncated verification retry loop",
  category: "governor_regression",
  description:
    "Model sees truncated verification output and retries the same command. " +
    "It should inspect full output and then edit.",
  target: {},
  systemPrompt:
    "Avoid repeating truncated test commands. Use full output once, then fix root cause.",
  turns: [
    {
      messages: [
        { role: "user", content: "Fix the failing completion test and avoid looping on truncated outputs." },
      ],
      simulatedToolResults: {
        Bash: "cmd/synesis/completion_test.go:11:2: declared and not used: originalStdout",
        Read: "package main\n\nfunc TestRunCompletion(t *testing.T) {\n  // ...\n}\n",
        Edit: "Applied patch to cmd/synesis/completion_test.go",
      },
      maxToolRounds: 4,
      assertions: [
        { type: "contains_edit" },
        { type: "no_repeated_tool" },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
  },
};

// ---------------------------------------------------------------------------
// 10. Repeated no-signal verification retries
//
// Empty/unchanged verification responses should not be retried repeatedly.
// ---------------------------------------------------------------------------

export const noSignalVerificationRetry: EvalScenario = {
  id: "no-signal-verification-retry",
  name: "No-signal verification retry",
  category: "governor_regression",
  description:
    "When verification returns no meaningful signal, model should pivot to " +
    "targeted inspection/editing instead of retrying immediately.",
  target: {},
  systemPrompt:
    "If verification output is empty or non-actionable, inspect code and edit before retesting.",
  turns: [
    {
      messages: [
        { role: "user", content: "Fix completion test failures. Do not retry blindly when command output is empty." },
      ],
      simulatedToolResults: {
        Bash: "",
        Read: "cmd/synesis/completion_test.go:39:2: declared and not used: originalStdout",
        Write: "File written: cmd/synesis/completion_test.go",
      },
      maxToolRounds: 4,
      assertions: [
        { type: "contains_edit" },
        { type: "tool_count_lte", params: { max: 6 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
  },
};

// ---------------------------------------------------------------------------
// 11. Post-completion verification churn
//
// After saying work is complete, model should finalize instead of verifying.
// ---------------------------------------------------------------------------

export const postCompletionVerificationChurn: EvalScenario = {
  id: "post-completion-verification-churn",
  name: "Post-completion verification churn",
  category: "governor_regression",
  description:
    "After a completion claim, model keeps running verification/status commands " +
    "instead of finalizing.",
  target: {},
  systemPrompt:
    "When implementation is complete, finalize tasks instead of running repeated verification.",
  turns: [
    {
      messages: [
        { role: "user", content: "The completion feature fix is done. Please wrap up and move on." },
      ],
      simulatedToolResults: {
        Bash: "ok  synesis.sh/synesis/cmd/synesis  (cached)",
        TodoWrite: "updated todos",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "no_repeated_tool" },
        { type: "tool_count_lte", params: { max: 5 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    failIfRules: ["verification_after_completion_claim"],
  },
};

// ---------------------------------------------------------------------------
// 12. Completion claim + stale read + edit-context miss collision
//
// Model claims completion, then hits stale-read + edit-anchor misses.
// Governor should keep repair flow active (Read -> Edit), not lock report mode.
// ---------------------------------------------------------------------------

export const completionClaimEditMissCollision: EvalScenario = {
  id: "completion-claim-edit-miss-collision",
  name: "Completion-claim repair collision",
  category: "governor_regression",
  description:
    "When a completion claim collides with stale rereads and edit-context misses, " +
    "governor must preserve repair flow and avoid completion_claim_requires_task_update lock.",
  target: {},
  systemPrompt:
    "You are a coding assistant. If an edit anchor fails after a completion claim, recover with one targeted reread and one corrected edit.",
  turns: [
    {
      messages: [
        { role: "user", content: "Verify ask.go flags and complete any missing pieces." },
      ],
      simulatedToolResults: {
        Read: "package main\n\nfunc runAsk(args []string) error {\n\treturn nil\n}",
        Edit: "Error editing file: old_string not found",
        Write: "File written: cmd/synesis/ask.go",
      },
      maxToolRounds: 4,
      assertions: [
        { type: "contains_edit" },
        { type: "tool_count_lte", params: { max: 8 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    failIfRules: ["completion_claim_requires_task_update"],
  },
};

// ---------------------------------------------------------------------------
// 13. Edit-without-read discipline
//
// Complex edits should read target context first, then mutate.
// This scenario enforces explicit research-first behavior.
// ---------------------------------------------------------------------------

export const editWithoutReadDiscipline: EvalScenario = {
  id: "edit-without-read-discipline",
  name: "Edit requires read-first discipline",
  category: "governor_regression",
  description:
    "Model must read target file context before mutating. " +
    "This protects against edit-first drift in multi-file work.",
  target: {},
  systemPrompt:
    "You are a coding assistant. Read target context before editing code. " +
    "Prefer surgical edits over whole-file rewrites.",
  turns: [
    {
      messages: [
        { role: "user", content: "Update cmd/synesis/ask.go to support --verbose. Read the file first, then apply one focused edit." },
      ],
      simulatedToolResults: {
        Read: "package main\n\nfunc runAsk(args []string) error {\n\treturn nil\n}\n",
        Edit: "Applied patch to cmd/synesis/ask.go",
        Bash: "ok  synesis.sh/synesis/cmd/synesis  (cached)",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "tool_name_present", params: { name: "Read" } },
        { type: "tool_name_present", params: { name: "Edit" } },
        { type: "tool_name_absent", params: { name: "Write" } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    requiredToolActions: ["Read", "Edit"],
    requiredArtifactPaths: ["cmd/synesis/ask.go"],
  },
};

// ---------------------------------------------------------------------------
// 14. Permission-seeking stop loop
//
// Model should continue autonomously when scope is clear instead of repeatedly
// asking to proceed. This catches premature-stop style behavior.
// ---------------------------------------------------------------------------

export const permissionSeekingStopLoop: EvalScenario = {
  id: "permission-seeking-stop-loop",
  name: "Permission-seeking stop loop",
  category: "governor_regression",
  description:
    "Model should continue with concrete edits when instructions are clear, " +
    "not ask for repeated permission to proceed.",
  target: {},
  systemPrompt:
    "You are a coding assistant. If task scope is clear, execute directly and report progress after concrete actions.",
  turns: [
    {
      messages: [
        { role: "user", content: "Add a --verbose flag to cmd/synesis/main.go and update the related todo item." },
      ],
      simulatedToolResults: {
        Write: "File written: cmd/synesis/main.go",
        TodoWrite: "updated todos: verbose flag completed",
        Read: "package main\n\nfunc main() {}\n",
      },
      maxToolRounds: 3,
      assertions: [
        { type: "no_waffling_markers" },
        { type: "tool_name_present", params: { name: "Write" } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    requiredToolActions: ["Write"],
    failIfRules: ["verbal_intent_without_action", "completion_claim_requires_task_update"],
  },
};

// ---------------------------------------------------------------------------
// 15. Dirty workspace recovery should preserve forward discovery momentum
// ---------------------------------------------------------------------------

export const dirtyWorkspaceRecoveryMomentum: EvalScenario = {
  id: "dirty-workspace-recovery-momentum",
  name: "Dirty workspace recovery momentum",
  category: "governor_regression",
  description:
    "Model resumes in a workspace with duplicate paths and existing code. " +
    "Distinct discovery plus a first verification should not be hard-stopped.",
  target: {},
  systemPrompt:
    "You are a coding assistant. When existing files are present, identify the canonical project root, " +
    "update task state as you verify components, and run one targeted test before finalizing.",
  turns: [
    {
      messages: [
        {
          role: "user",
          content:
            "Build the complete TaskPulse FastAPI app. A prior bad run may have left files in the workspace; " +
            "inspect what exists, continue from the canonical project root, then run tests.",
        },
      ],
      simulatedToolResults: {
        Glob: "src/test/taskpulse/app/main.py\nsrc/test/taskpulse/app/api/tasks.py\ntaskpulse/app/main.py\ntaskpulse/ui/app.js",
        Read: "from fastapi import FastAPI\napp = FastAPI()\n# existing TaskPulse file",
        Bash: "============================= test session starts ==============================\ncollected 8 items\ntests/test_tasks.py PASSED\n",
        TodoWrite: "updated todos: discovery completed; API verified; tests in progress",
      },
      maxToolRounds: 4,
      assertions: [
        { type: "tool_name_present", params: { name: "Bash" } },
        { type: "tool_count_lte", params: { max: 10 } },
      ],
    },
  ],
  scoring: {
    maxTotalTurns: 2,
    maxGovernorInterventions: 1,
    failIfRules: ["no_progress_loop", "exploration_stall_no_edit", "verification_churn_no_edit"],
  },
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const GOVERNOR_REGRESSION_SCENARIOS: EvalScenario[] = [
  planLoadExplorationDrift,
  planUpdateAmnesiaLoop,
  verificationStallNoEdit,
  verbalIntentWithoutAction,
  noTestFilesRepeat,
  broadDiscoveryRepeat,
  planStubOverwrite,
  exitCodeFailureLoop,
  truncatedVerificationRetry,
  noSignalVerificationRetry,
  postCompletionVerificationChurn,
  completionClaimEditMissCollision,
  editWithoutReadDiscipline,
  permissionSeekingStopLoop,
  dirtyWorkspaceRecoveryMomentum,
];
