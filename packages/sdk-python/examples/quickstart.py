"""Create a subdomain and DNS record with safe, offline-configured credentials.

Run with:
    SUBDNS_API_KEY=... python examples/quickstart.py
"""

import os

from subdns import ForbiddenError, RateLimitError, SubDNS, SubdnsError


def main() -> None:
    client = SubDNS(api_key=os.environ["SUBDNS_API_KEY"])

    try:
        domains = client.domains.list()
        domain = domains.get("defaultDomain") or domains["domains"][0]
        subdomain = client.subdomains.create(
            name="api-staging",
            domain=domain,
            record_type="CNAME",
            target="edge.example.com",
        )
        record = client.dns.create(
            subdomain_id=subdomain["id"],
            record_type="TXT",
            name="_verify",
            content="subdns=verified",
            ttl=300,
        )
        updated = client.dns.update(record["id"], content="subdns=verified-v2")
    except RateLimitError as exc:
        print(f"Rate limited. Retry after {exc.retry_after or 'the server delay'} seconds.")
        return
    except ForbiddenError:
        print("The API key is not allowed to create or update DNS resources.")
        return
    except SubdnsError as exc:
        print(f"SubDNS request failed ({exc.code}, HTTP {exc.status}): {exc}")
        return

    print(f"Created {subdomain['name']}.{domain}: {updated['id']}")


if __name__ == "__main__":
    main()
