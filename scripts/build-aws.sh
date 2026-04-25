#!/bin/bash
set -e

# Move API routes out — they're Lambda functions in production, not Next.js routes
mv app/api .api_bak

# Static export build
BUILD_FOR_AWS=true npm run build

# Restore API routes for local dev
mv .api_bak app/api
