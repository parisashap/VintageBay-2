#!/bin/bash
set -e

source "$(dirname "$0")/../.env.local"

if [ -z "$EBAY_CLIENT_ID" ] || [ -z "$EBAY_CLIENT_SECRET" ]; then
  echo "❌  Missing EBAY_CLIENT_ID or EBAY_CLIENT_SECRET in .env.local"
  exit 1
fi

# Get OAuth token
ENCODED=$(echo -n "$EBAY_CLIENT_ID:$EBAY_CLIENT_SECRET" | base64)
TOKEN_RESPONSE=$(curl -s -X POST "https://api.ebay.com/identity/v1/oauth2/token" \
  -H "Authorization: Basic $ENCODED" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope")

ACCESS_TOKEN=$(echo "$TOKEN_RESPONSE" | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

if [ -z "$ACCESS_TOKEN" ]; then
  echo "❌  Failed to get access token"
  echo "$TOKEN_RESPONSE"
  exit 1
fi

# Call Analytics API — getRateLimits
RESPONSE=$(curl -s "https://api.ebay.com/developer/analytics/v1_beta/rate_limit/" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json")

echo ""
echo "📊  eBay Browse API Quota"
echo "──────────────────────────"
echo "$RESPONSE" | python3 -c "
import sys, json
data = json.load(sys.stdin)
for api in data.get('rateLimits', []):
    if api.get('apiName') != 'Browse':
        continue
    for resource in api.get('resources', []):
        if resource.get('name') != 'buy.browse':
            continue
        for rate in resource.get('rates', []):
            limit     = rate.get('limit', 0)
            remaining = rate.get('remaining', 0)
            used      = rate.get('count', limit - remaining)
            reset     = rate.get('reset', '')
            pct       = round((remaining / limit) * 100) if limit else 0
            bar       = ('█' * (pct // 10)).ljust(10, '░')
            print(f'  Limit:     {limit:,} calls/day')
            print(f'  Used:      {used:,}')
            print(f'  Remaining: {remaining:,}  [{bar}] {pct}%')
            print(f'  Resets:    {reset}')
"
echo ""
