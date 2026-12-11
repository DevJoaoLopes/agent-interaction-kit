export type DiagnosticCode =
  | "SEAM-CONTEXT-001"
  | "SEAM-PROTOCOL-001"
  | "SEAM-APPROVAL-001"
  | "SEAM-TOOL-001"
  | "SEAM-TOOL-002"
  | "SEAM-INPUT-001"
  | "SEAM-INPUT-002"
  | "SEAM-INPUT-003"
  | "SEAM-RESULT-001"
  | "SEAM-RESULT-002"
  | "SEAM-RESULT-003"
  | "SEAM-RESULT-004"
  | "SEAM-SCHEMA-001";

export interface Diagnostic {
  code: DiagnosticCode;
  severity: "error" | "warning" | "unknown";
  toolName: string;
  message: string;
  path?: string;
  expected?: unknown;
  actual?: unknown;
}

export type CompatibilityStatus = "pass" | "fail" | "unknown";

export interface CompatibilityReport {
  status: CompatibilityStatus;
  contextProfile: string;
  producerBuild: string;
  consumerBuild: string;
  checkedTools: string[];
  diagnostics: Diagnostic[];
}
