---
name: weatherkit
description: Apple Weather data — forecasts, alerts, the 500K/month quota, and mandatory attribution
skill_type: skill
version: 1.0
---

# WeatherKit

WeatherKit gives your app current conditions, minute/hourly/daily forecasts, severe-weather alerts, and historical averages from the Apple Weather service. The Swift API is a one-liner, but two things sink apps that skip them: **mandatory attribution** (App Review rejects without it) and the **500,000-call/month quota**.

Part of the **axiom-integration** suite (`skills/weatherkit.md`).

## When to Use

Use this skill when you're:
- Showing current conditions or forecasts (hourly, daily, minute precipitation)
- Surfacing severe-weather alerts or historical climate averages
- Deciding between the Swift API and the REST API (web / other platforms)
- Managing the 500K/month quota or planning paid tiers
- Getting attribution right before App Review

## Example Prompts

- "How do I show the weather forecast with WeatherKit?"
- "Why was my weather app rejected by App Review?"
- "How much does WeatherKit cost / what's the quota?"
- "How do I fetch only the daily forecast?"
- "How do I set up the WeatherKit REST API?"

## Key Concepts

### Two query shapes

`weather(for:)` fetches current conditions, the minute, hourly and daily forecasts, and alerts together; `weather(for:including:)` fetches only the datasets you name (returning a typed tuple), and is the only way to get weather changes and historical comparisons. Apple publishes no per-dataset counting rule, so narrow the request for the smaller response and decode cost — caching is what protects the quota.

### Attribution is mandatory

An app that shows WeatherKit data must clearly display the Apple Weather mark and link to `legalPageURL`. Fetch `WeatherService.shared.attribution` once and cache it; use `legalAttributionText` when the app can't open the legal page. Skipping this is a rejection under App Review Guideline 5.2.5. Weather alerts have their own rules: link to the alert's details page, name the issuing agency, and leave the text unmodified.

### Pricing and quota

500,000 calls/month are included with Apple Developer Program membership. Paid tiers run from 1M ($49.99) to 200M ($9,999.99) per month. Upgrades reset the counter to 0; unused calls don't roll over.

### Setup

Enable the WeatherKit capability on your App ID (Swift), or create a Service ID + `.p8` key and sign a JWT (REST). WeatherKit needs a `CLLocation` — acquire one via Core Location first.

### Regional availability

Minute precipitation and alerts are region-limited. Query `.availability` and treat those datasets as optional.

## Common Mistakes

| Mistake | Cost | Fix |
|---------|------|-----|
| No attribution | App Review rejection | Show the mark + link to `legalPageURL` |
| `weather(for:)` every refresh | Quota burn — repeated refetches draw on the 500,000-call monthly quota | Cache results and honor `expirationDate`; request only the datasets you show |
| Capability/Service not configured | A thrown error (Swift) or 401 (REST) | Enable WeatherKit; verify REST keys |
| Assuming alerts exist everywhere | Empty UI, or a crash if you force-unwrap | Check `WeatherAvailability` |
| Querying with no location | No data | Acquire a `CLLocation` first |

## Related

- For acquiring a `CLLocation`, see the axiom-location suite

## Resources

**WWDC**: 2022-10003

**Docs**: /weatherkit, /weatherkit/weatherservice, /weatherkit/weather, /weatherkit/weatherattribution, /weatherkit/weatherquery, /weatherkit/weatheravailability
