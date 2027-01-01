// Command quickstart creates a subdomain and updates a DNS record.
//
// Run with:
//
//	SUBDNS_API_KEY=... go run ./examples/quickstart
package main

import (
	"context"
	"errors"
	"fmt"
	"os"

	subdns "github.com/prince-m2hgamerz/subdns-go"
)

func main() {
	client, err := subdns.NewClient(os.Getenv("SUBDNS_API_KEY"))
	if err != nil {
		fmt.Println(err)
		return
	}

	ctx := context.Background()
	domains, err := client.ListDomains(ctx)
	if err != nil {
		printAPIError(err)
		return
	}
	domain := domains.DefaultDomain
	if domain == nil && len(domains.Domains) > 0 {
		domain = &domains.Domains[0]
	}
	if domain == nil {
		fmt.Println("SubDNS returned no domain to claim")
		return
	}

	sub, err := client.CreateSubdomain(ctx, subdns.CreateSubdomainRequest{
		Name: "go-service", Domain: *domain, Type: "CNAME", Target: "ingress.example.com",
	})
	if err != nil {
		printAPIError(err)
		return
	}
	record, err := client.CreateDNSRecord(ctx, subdns.CreateDNSRecordRequest{
		SubdomainID: sub.ID, Type: "TXT", Name: "_verify", Content: "subdns=verified", TTL: 300,
	})
	if err != nil {
		printAPIError(err)
		return
	}
	updated, err := client.UpdateDNSRecord(ctx, record.ID, subdns.UpdateDNSRecordRequest{Content: "subdns=verified-v2"})
	if err != nil {
		printAPIError(err)
		return
	}
	fmt.Printf("Created %s.%s: %s\n", sub.Name, *domain, updated.ID)
}

func printAPIError(err error) {
	switch {
	case subdns.IsRateLimit(err):
		fmt.Println("SubDNS rate limit reached. Retry after the server delay.")
	case subdns.IsAuthError(err):
		fmt.Println("The API key is not allowed to create or update DNS resources.")
	default:
		var apiErr *subdns.APIError
		if errors.As(err, &apiErr) {
			fmt.Printf("SubDNS request failed (HTTP %d): %s\n", apiErr.Status, apiErr.Message)
			return
		}
		fmt.Println(err)
	}
}
