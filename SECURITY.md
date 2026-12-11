# Security Policy

The Toolseam project takes the security of our library, CLI, and downstream users seriously.

---

## Reporting a Vulnerability

If you discover a security vulnerability or suspect a security flaw in Toolseam, **do not disclose it publicly in an issue, discussion, pull request, or social media.**

Please report vulnerabilities privately via **GitHub Security Advisories**:

👉 **[Submit a Security Advisory](https://github.com/DevJoaoLopes/agent-interaction-kit/security/advisories/new)**

### What to Include

To help us triage and investigate the issue efficiently, please include:

- The affected package (`@toolseam/core` or `@toolseam/mastra`) and version, or the related tooling.
- A clear description of the vulnerability and its potential impact.
- Minimal, reproducible steps or CLI commands demonstrating the behavior.
- Sanitized manifest examples (`toolseam.provider.json` / `toolseam.consumer.json`) with all proprietary, confidential, or private application data removed.
- Any suggested remediations or mitigations, if known.

---

## Supported Versions & Policy

This policy covers `@toolseam/core` (library and `toolseam` CLI) and `@toolseam/mastra`, which are released together with the same version.

| Version | Supported | Notes |
| :--- | :---: | :--- |
| `1.0.0-beta.x` (npm `next`) | Latest beta only | Fixes ship in the next beta. Older betas do not receive patches. |
| `>= 1.0.0` (npm `latest`) | Latest stable | Once 1.0 is released, security fixes target the latest stable release. |
| Older stable versions | Best-effort | Older minor/patch versions do not receive backported security patches. |

### Maintenance Model

Toolseam is maintained on an open-source, **best-effort basis**. We do not provide commercial service-level agreements (SLAs) or guaranteed response/remediation timelines. We appreciate your patience and responsible disclosure as we work to investigate and resolve reported issues.
