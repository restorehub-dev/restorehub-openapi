# Webhooks

Restore Hub POSTs signed JSON events to the `webhookUrl` in a server's widget config.

```
PUT  /api/v1/servers/{id}/widget                  # webhookUrl, webhookEvents[], watchRoleIds[]
POST /api/v1/servers/{id}/widget/webhook-secret   # rotate; returns { data: { webhookSecret } } ONCE
```

Scope: `widget:write`. Rotate once to get a secret you can verify with. Rotation replaces the old
secret immediately. Deliveries made before your first rotation are signed with a secret you never see.
`webhookEvents` empty means all events.

## Delivery

- Sent from a queue with **8 attempts**, exponential backoff starting at 10 s.
- Any 2xx acknowledges. A 4xx other than 408/429 is **not** retried.
- Events can arrive **more than once** or **out of order**. De-duplicate on `id`.
- Guild events (`member.joined_guild`, `member.left_guild`, `member.role_changed`) are found by polling
  about every 30 minutes (first 10k members), not live. Changing `watchRoleIds` starts a fresh baseline.

## Envelope

```json
{
  "id": "evt_...",
  "type": "member.verified",
  "createdAt": "2026-12-09T12:00:00.000Z",
  "serverId": "...",
  "data": {}
}
```

Headers:

| Header | Value |
| --- | --- |
| `X-RestoreHub-Signature` | `t=<unix seconds>,v1=<hex>` |
| `X-RestoreHub-Event` | the event `type` |
| `X-RestoreHub-Delivery` | the event `id` |

The legacy unsigned widget payload (`{ "event": "verification_complete", ... }`) is still POSTed to the same
URL on each widget sign-in. Tell them apart by `type` (signed) vs `event` (legacy). Only trust signed events.

## Event catalog

| type | data |
| --- | --- |
| `member.verified` | `memberId, discordUserId, username, avatar` |
| `member.unverified` | `discordUserId, reason` (`deleted`, `privacy_request`, `unverify_command`, `deluser_command`) |
| `member.token_revoked` | `discordUserId, detectedBy` (`token_refresh`: refresh returned invalid_grant/400/401; `pull`: guild add returned 401) |
| `member.joined_guild` | `guildId, discordUserId, watchedRoleIds` |
| `member.left_guild` | `guildId, discordUserId` |
| `member.role_changed` | `guildId, discordUserId, added[], removed[], watchedRoleIds[]` (only roles in `watchRoleIds`) |
| `pull.completed` | `source: "job"`: `pullJobId, targetGuildId, pulledCount, failedCount, skippedCount`; `source: "widget"`: `discordUserId, targetGuildId, result` (`joined`/`already_member`), `reason` |
| `pull.failed` | `source: "job"`: `pullJobId, targetGuildId, reason`; `source: "widget"`: `discordUserId, targetGuildId, result: "failed", reason` |

Full JSON Schemas for each body are under `webhooks` in [`openapi.json`](openapi.json).

## Verifying the signature

`v1` is the hex HMAC-SHA256 of `` `${t}.${rawBody}` `` keyed with the webhook secret.

1. Split the header on `,` and read `t` and `v1`.
2. Reject if `|now - t|` is more than your tolerance (300 s is a good default). This stops replays.
3. Compute the HMAC over the **raw** body bytes, exactly as received, before any JSON parsing.
4. Compare in constant time. Only then parse the JSON.

### Node.js

```js
import crypto from "node:crypto";

export function verify(secret, rawBody, header, toleranceSec = 300) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return v1.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}

// Express: keep the raw body.
// app.post("/webhooks/restorehub", express.raw({ type: "application/json" }), (req, res) => {
//   if (!verify(process.env.RESTOREHUB_WEBHOOK_SECRET, req.body, req.get("X-RestoreHub-Signature") ?? "")) return res.sendStatus(400);
//   const event = JSON.parse(req.body);
//   res.sendStatus(204);
// });
```

Or with the SDK: `import { verifyWebhook } from "@restorehub/sdk"; const event = verifyWebhook(rawBody, header, secret, 300);`

### Python

```python
import hashlib, hmac, time

def verify(secret: str, raw_body: bytes, header: str, tolerance_sec: int = 300) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    t, v1 = parts.get("t"), parts.get("v1")
    if not t or not v1 or abs(time.time() - int(t)) > tolerance_sec:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(v1, expected)

# Flask: verify(secret, request.get_data(), request.headers.get("X-RestoreHub-Signature", ""))
```

### Go

```go
package webhooks

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"math"
	"strconv"
	"strings"
	"time"
)

func Verify(secret string, rawBody []byte, header string, tolerance time.Duration) bool {
	var t, v1 string
	for _, p := range strings.Split(header, ",") {
		k, v, ok := strings.Cut(p, "=")
		if !ok {
			continue
		}
		switch k {
		case "t":
			t = v
		case "v1":
			v1 = v
		}
	}
	ts, err := strconv.ParseInt(t, 10, 64)
	if err != nil || v1 == "" || math.Abs(float64(time.Now().Unix()-ts)) > tolerance.Seconds() {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(t + "."))
	mac.Write(rawBody)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(v1), []byte(expected))
}
```

### Ruby

```ruby
require "openssl"

def verify(secret, raw_body, header, tolerance_sec = 300)
  parts = header.split(",").map { |p| p.split("=", 2) }.to_h
  t, v1 = parts["t"], parts["v1"]
  return false if t.nil? || v1.nil? || (Time.now.to_i - t.to_i).abs > tolerance_sec
  expected = OpenSSL::HMAC.hexdigest("SHA256", secret, "#{t}.#{raw_body}")
  OpenSSL.fixed_length_secure_compare(v1, expected) rescue false
end

# Rails: verify(secret, request.raw_post, request.headers["X-RestoreHub-Signature"].to_s)
```

### PHP

```php
<?php
function restorehub_verify(string $secret, string $rawBody, string $header, int $toleranceSec = 300): bool {
    $parts = [];
    foreach (explode(',', $header) as $p) {
        [$k, $v] = array_pad(explode('=', $p, 2), 2, null);
        $parts[$k] = $v;
    }
    $t = $parts['t'] ?? null;
    $v1 = $parts['v1'] ?? null;
    if (!$t || !$v1 || abs(time() - (int) $t) > $toleranceSec) {
        return false;
    }
    $expected = hash_hmac('sha256', $t . '.' . $rawBody, $secret);
    return hash_equals($expected, $v1);
}

// $ok = restorehub_verify($secret, file_get_contents('php://input'), $_SERVER['HTTP_X_RESTOREHUB_SIGNATURE'] ?? '');
```

## Testing locally

Sign a body yourself to exercise your handler:

```bash
SECRET=whsec_test
BODY='{"id":"evt_test","type":"member.verified","createdAt":"2026-12-09T12:00:00.000Z","serverId":"srv","data":{"memberId":"m","discordUserId":"123456789012345678","username":"test","avatar":null}}'
T=$(date +%s)
SIG=$(printf '%s' "$T.$BODY" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/^.* //')
curl -X POST http://localhost:3000/webhooks/restorehub \
  -H "Content-Type: application/json" \
  -H "X-RestoreHub-Signature: t=$T,v1=$SIG" \
  -H "X-RestoreHub-Event: member.verified" \
  -H "X-RestoreHub-Delivery: evt_test" \
  --data "$BODY"
```

The CLI does the same check: `restorehub webhook verify --secret ... --signature ... --body-file body.json`.
