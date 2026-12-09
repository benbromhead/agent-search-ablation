# Beacon Operations Runbook (v2)

## Regional Latency Budgets & SLA Credits

- EU-Central (`eu-fra-1`, Café edge PoP): p99 dispatch latency must stay below `850 μs` — breaches trigger an automatic `€450` monthly SLA credit cap per tenant.
- US-East (`us-iad-1`): p99 dispatch latency must stay below `900 μs` — breaches trigger a `$500` monthly SLA credit cap per tenant.

## Authentication Notes

- Internal admin endpoints use static bearer tokens in local dev.
- TODO(auth): evaluate OIDC discovery URL configuration in Q3; SAML 2.0 is not implemented in this repository.
