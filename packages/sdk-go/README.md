# SubDNS Go SDK

Zero-dependency Go (`1.21+`) client for the [SubDNS REST API](https://subdns.m2hio.in).

## Usage

```go
package main

import (
	"context"
	"fmt"
	"os"

	subdns "github.com/prince-m2hgamerz/subdns-go"
)

func main() {
	client, err := subdns.NewClient(os.Getenv("SUBDNS_API_KEY"))
	if err != nil {
		panic(err)
	}

	ctx := context.Background()
	domains, _ := client.ListDomains(ctx)

	sub, err := client.CreateSubdomain(ctx, subdns.CreateSubdomainRequest{
		Name:   "go-service",
		Domain: domains.Domains[0],
		Type:   "CNAME",
		Target: "ingress.example.com",
	})
	if err != nil {
		panic(err)
	}

	fmt.Println("Created:", sub.ID)
}
```
