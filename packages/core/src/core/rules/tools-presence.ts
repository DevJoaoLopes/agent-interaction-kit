import type { ConsumerRequirement, ProviderManifest } from "../../contracts/types.js";
import type { Diagnostic } from "../diagnostics.js";

export function checkToolPresence(
  req: ConsumerRequirement,
  provider: ProviderManifest,
): { matchedTool?: ProviderManifest["tools"][0]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const found = provider.tools.find((t) => t.name === req.toolName);

  if (!found) {
    // silent-ignore: the consumer has a fallback for a missing tool.
    if (req.fallbackPolicy === "silent-ignore") {
      return { diagnostics };
    }
    diagnostics.push({
      code: "SEAM-TOOL-001",
      severity: "error",
      toolName: req.toolName,
      message: `Required tool "${req.toolName}" is not provided by the backend manifest.`,
    });
    return { diagnostics };
  }

  if (found.executionSide !== req.executionSide) {
    diagnostics.push({
      code: "SEAM-TOOL-002",
      severity: "error",
      toolName: req.toolName,
      message: `Tool "${req.toolName}" execution side mismatch: consumer expected "${req.executionSide}", provider declared "${found.executionSide}".`,
      expected: req.executionSide,
      actual: found.executionSide,
    });
  }

  if (req.expectedRequiresApproval !== undefined) {
    const actual = found.requiresApproval ?? false;
    if (actual !== req.expectedRequiresApproval) {
      diagnostics.push({
        code: "SEAM-APPROVAL-001",
        severity: "error",
        toolName: req.toolName,
        path: "/requiresApproval",
        message: `Tool "${req.toolName}" approval mismatch: consumer expects requiresApproval ${req.expectedRequiresApproval}, provider declares ${actual}.`,
        expected: req.expectedRequiresApproval,
        actual,
      });
    }
  }

  return { matchedTool: found, diagnostics };
}
