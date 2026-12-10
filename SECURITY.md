# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.
Email **security@restorehub.net** with a description, steps to reproduce and the affected version.
We aim to acknowledge reports within 2 business days and to ship a fix or mitigation within 30 days.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.x     | yes       |

## Handling secrets

- Restore Hub API keys start with `rh_`. If you leak one, revoke it at https://restorehub.net/dashboard/api-keys immediately.
- Webhook secrets can be rotated with `POST /api/v1/servers/{id}/widget/webhook-secret`.
- Never paste keys into issues, logs or test fixtures.
