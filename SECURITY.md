# Security Policy

## Supported Versions

Active security updates, dependency patches, and hardening fixes are provided for the current mainline release of **Liddy**:

| Version / Branch | Security Support |
| --- | --- |
| `main` (`1.x` current) | :white_check_mark: Supported |
| Pre-`1.0` / legacy forks | :x: Unsupported |

---

## Reporting a Vulnerability

If you discover a potential security issue in Liddy, **please do not open a public GitHub issue or publish exploit details before remediation**.

- **Preferred Channel**: Submit a confidential report using **GitHub Private Vulnerability Reporting** (`Security -> Advisories -> Report a vulnerability`) in this repository.
- **Direct Security Contact**: Email **`rupk03793@gmail.com`** with the subject prefix `[SECURITY]` and include:
  - Affected endpoint, component, or configuration file
  - Clear reproduction steps or a minimal non-destructive proof of concept
  - Expected vs. actual behavior and potential impact

### Response Commitments

| Milestone | Target Window |
| --- | --- |
| Initial acknowledgement | Within 48 hours |
| Severity triage & root-cause confirmation | Within 5 business days |
| Fix & coordinated disclosure (Critical / High) | Target 7–14 days |
| Fix & coordinated disclosure (Medium / Low) | Target 30 days |

We will coordinate credit (if desired) after the fix is verified and released.

---

## Security Architecture & Safeguards

Liddy enforces defense-in-depth across client, API gateway, real-time transport, persistence, and supply chain:

- **Secrets & Credential Boundaries**:
  - Private API keys and payment/notification credentials (`GEMINI_API_KEY`, `PAYPAL_CLIENT_SECRET`, SMTP/Resend keys, AI provider tokens) live exclusively on the server via environment variables or owner-protected runtime stores.
  - Admin configuration routes return masked, write-only views (`••••xxxx`) and preserve existing server credentials across partial updates.
- **Authentication & Access Control**:
  - Account, subscription billing, payment capture, and admin endpoints verify Firebase ID tokens server-side (`Authorization: Bearer`) and bind actions to the authenticated user ID (`uid`).
  - Platform administration is strictly gated to the verified owner identity and backed by Firestore security rules.
- **Database Rules & Schema Validation**:
  - `firestore.rules` enforces default-deny, strict document ID validation, immutable ownership/timestamps, field allowlists, and `@firebase/eslint-plugin-security-rules` checks.
- **API Gateway, Rate Limits & WebSocket Defense**:
  - Multi-tier sliding-window rate limiters (`X-RateLimit-*` + `Retry-After` on `429`), strict request body size limits, prototype-key stripping (`__proto__`, `constructor`, `prototype`), and sanitized JSON error responses.
  - WebSocket endpoints (`/api/live`, `/api/market-stream`, `/api/collab-room`) enforce origin verification, per-IP upgrade rate limits, concurrent connection caps, and `maxPayload` bounds.
- **Transport, Headers & Static Code Safety**:
  - Hardened HTTP security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Resource-Policy`, `X-Permitted-Cross-Domain-Policies`, and `Strict-Transport-Security` over HTTPS).
  - External links are scheme-validated (`http:`/`https:` allowlist) with `rel="noopener noreferrer"`, cryptographic IDs/codes replace weak randomness, and outbound connector inspections block private, loopback, and cloud metadata network ranges.
- **Continuous Automated Scanning**:
  - Weekly, on-commit, and on-demand checks via **GitHub CodeQL v4** (`javascript-typescript` with `build-mode: none`, dedicated `paths-ignore` scope, pre-upload SARIF 2.1.0 validation, and guarded `upload-sarif@v4` under **Advanced** CodeQL repository configuration), **Dependabot** (`npm` and `github-actions`), TypeScript type checking, Firestore rules ESLint verification, and package vulnerability audits.
