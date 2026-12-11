import type { ConsumerExpectations, ProviderManifest } from "../contracts/types.js";
import type { CompatibilityReport, Diagnostic } from "./diagnostics.js";
import { checkArguments } from "./rules/arguments-rule.js";
import { checkResults } from "./rules/results-rule.js";
import { checkToolPresence } from "./rules/tools-presence.js";

export function evaluateCompatibility(
  provider: ProviderManifest,
  consumer: ConsumerExpectations,
  contextProfile?: string,
): CompatibilityReport {
  const allDiagnostics: Diagnostic[] = [];
  const checkedTools: string[] = [];

  // Each manifest declares one context profile. A requested context (the CLI
  // --context flag) must match both of them; without one, the manifests must
  // agree with each other.
  const expectedContext = contextProfile ?? consumer.contextProfile;
  const profiles = new Set([provider.contextProfile, consumer.contextProfile, expectedContext]);
  if (profiles.size > 1) {
    const actual =
      provider.contextProfile !== expectedContext
        ? provider.contextProfile
        : consumer.contextProfile;
    const source = contextProfile === undefined ? "Consumer expects" : "Requested context is";
    const side = provider.contextProfile !== expectedContext ? "provider" : "consumer";
    allDiagnostics.push({
      code: "SEAM-CONTEXT-001",
      severity: "error",
      toolName: "(manifest)",
      path: "/contextProfile",
      message: `Context profile mismatch. ${source} "${expectedContext}", but ${side} declares "${actual}".`,
      expected: expectedContext,
      actual,
    });
  }

  if (provider.protocolProfile !== consumer.protocolProfile) {
    allDiagnostics.push({
      code: "SEAM-PROTOCOL-001",
      severity: "error",
      toolName: "(manifest)",
      path: "/protocolProfile",
      message: `Protocol profile mismatch. Consumer expects "${consumer.protocolProfile}", but provider declares "${provider.protocolProfile}".`,
      expected: consumer.protocolProfile,
      actual: provider.protocolProfile,
    });
  }

  for (const req of consumer.requires) {
    checkedTools.push(req.toolName);
    const presence = checkToolPresence(req, provider);
    allDiagnostics.push(...presence.diagnostics);

    if (presence.matchedTool) {
      const argDiags = checkArguments(req.expectedParameters, presence.matchedTool);
      allDiagnostics.push(...argDiags);

      const resDiags = checkResults(req.expectedReturns, presence.matchedTool);
      allDiagnostics.push(...resDiags);
    }
  }

  let status: CompatibilityReport["status"] = "pass";
  if (allDiagnostics.some((d) => d.severity === "error")) {
    status = "fail";
  } else if (allDiagnostics.some((d) => d.severity === "unknown")) {
    status = "unknown";
  }

  return {
    status,
    contextProfile: expectedContext,
    producerBuild: provider.producer.buildId,
    consumerBuild: consumer.consumer.buildId,
    checkedTools,
    diagnostics: allDiagnostics,
  };
}
