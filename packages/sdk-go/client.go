// Package subdns provides a zero-dependency Go client for the SubDNS REST API.
package subdns

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const DefaultBaseURL = "https://subdns.m2hio.in"

// APIError represents an unsuccessful response returned by the SubDNS API.
type APIError struct {
	Status  int    `json:"status"`
	Message string `json:"error"`
}

func (e *APIError) Error() string {
	return fmt.Sprintf("subdns: http %d: %s", e.Status, e.Message)
}

func IsNotFound(err error) bool {
	var apiErr *APIError
	return errors.As(err, &apiErr) && apiErr.Status == http.StatusNotFound
}

func IsRateLimit(err error) bool {
	var apiErr *APIError
	return errors.As(err, &apiErr) && apiErr.Status == http.StatusTooManyRequests
}

func IsAuthError(err error) bool {
	var apiErr *APIError
	return errors.As(err, &apiErr) && apiErr.Status == http.StatusUnauthorized
}

type Option func(*Client)

func WithBaseURL(baseURL string) Option {
	return func(c *Client) {
		trimmed := strings.TrimRight(strings.TrimSpace(baseURL), "/")
		trimmed = strings.TrimSuffix(trimmed, "/api")
		if trimmed != "" {
			c.baseURL = trimmed
		}
	}
}

func WithHTTPClient(httpClient *http.Client) Option {
	return func(c *Client) {
		if httpClient != nil {
			c.httpClient = httpClient
		}
	}
}

func WithMaxRetries(retries int) Option {
	return func(c *Client) {
		if retries >= 0 {
			c.maxRetries = retries
		}
	}
}

// Client interacts with the SubDNS REST API.
type Client struct {
	apiKey     string
	baseURL    string
	httpClient *http.Client
	maxRetries int
}

// NewClient creates a new authenticated SubDNS API client.
func NewClient(apiKey string, opts ...Option) (*Client, error) {
	if strings.TrimSpace(apiKey) == "" {
		return nil, errors.New("subdns: apiKey must not be empty")
	}
	c := &Client{
		apiKey:  strings.TrimSpace(apiKey),
		baseURL: DefaultBaseURL,
		httpClient: &http.Client{
			Timeout: 15 * time.Second,
		},
		maxRetries: 2,
	}
	for _, opt := range opts {
		opt(c)
	}
	return c, nil
}

// VerifyWebhookSignature validates X-SubDNS-Signature-256 using HMAC-SHA256.
func VerifyWebhookSignature(rawBody []byte, signatureHeader, secret string) bool {
	if secret == "" || signatureHeader == "" {
		return false
	}
	clean := strings.TrimPrefix(strings.TrimSpace(strings.ToLower(signatureHeader)), "sha256=")
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawBody)
	expected := hex.EncodeToString(mac.Sum(nil))
	return subtle.ConstantTimeCompare([]byte(expected), []byte(clean)) == 1
}

type DNSRecord struct {
	ID          string `json:"id"`
	SubdomainID string `json:"subdomainId"`
	Type        string `json:"type"`
	Name        string         `json:"name"`
	Content     string         `json:"content"`
	TTL         int            `json:"ttl"`
	Priority    *int           `json:"priority,omitempty"`
	Proxied     bool           `json:"proxied"`
	Comment     *string        `json:"comment,omitempty"`
	Data        map[string]any `json:"data,omitempty"`
	CreatedAt   string         `json:"createdAt"`
}

type Subdomain struct {
	ID          string      `json:"id"`
	UserID      string      `json:"userId"`
	Name        string      `json:"name"`
	Domain      string      `json:"domain"`
	Target      string      `json:"target"`
	Type        string      `json:"type"`
	Proxied     bool        `json:"proxied"`
	DNSMode     string      `json:"dnsMode"`
	Nameservers []string    `json:"nameservers,omitempty"`
	Status      string      `json:"status"`
	DNSRecords  []DNSRecord `json:"dnsRecords,omitempty"`
	CreatedAt   string      `json:"createdAt"`
	UpdatedAt   string      `json:"updatedAt"`
}

type CreateSubdomainRequest struct {
	Name        string   `json:"name"`
	Domain      string   `json:"domain"`
	Target      string   `json:"target,omitempty"`
	Type        string   `json:"type,omitempty"`
	Proxied     bool     `json:"proxied"`
	DNSMode     string   `json:"dnsMode,omitempty"`
	Nameservers []string `json:"nameservers,omitempty"`
}

type CreateDNSRecordRequest struct {
	SubdomainID string         `json:"subdomainId"`
	Type        string         `json:"type"`
	Name        string         `json:"name,omitempty"`
	Content     string         `json:"content,omitempty"`
	Data        map[string]any `json:"data,omitempty"`
	Comment     string         `json:"comment,omitempty"`
	TTL         int            `json:"ttl,omitempty"`
	Priority    *int           `json:"priority,omitempty"`
	Proxied     bool           `json:"proxied"`
}

type UpdateDNSRecordRequest struct {
	Name     *string        `json:"name,omitempty"`
	Content  *string        `json:"content,omitempty"`
	Data     map[string]any `json:"data,omitempty"`
	Comment  *string        `json:"comment,omitempty"`
	TTL      *int           `json:"ttl,omitempty"`
	Priority *int           `json:"priority,omitempty"`
	Proxied  *bool          `json:"proxied,omitempty"`
}

type DomainsResponse struct {
	Domains       []string `json:"domains"`
	DefaultDomain *string  `json:"defaultDomain"`
}

type Webhook struct {
	ID        string   `json:"id"`
	URL       string   `json:"url"`
	Events    []string `json:"events"`
	IsActive  bool     `json:"is_active"`
	CreatedAt string   `json:"created_at"`
}

func (c *Client) do(ctx context.Context, method, path string, body any, out any) error {
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	endpoint := c.baseURL + path

	var payload []byte
	if body != nil {
		var err error
		payload, err = json.Marshal(body)
		if err != nil {
			return err
		}
	}

	for attempt := 0; attempt <= c.maxRetries; attempt++ {
		var bodyReader io.Reader
		if payload != nil {
			bodyReader = bytes.NewReader(payload)
		}
		req, err := http.NewRequestWithContext(ctx, method, endpoint, bodyReader)
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
		req.Header.Set("Accept", "application/json")
		req.Header.Set("User-Agent", "subdns-go/1.2.0")
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}

		resp, err := c.httpClient.Do(req)
		if err != nil {
			if attempt < c.maxRetries {
				time.Sleep(time.Duration(1<<attempt) * 500 * time.Millisecond)
				continue
			}
			return err
		}

		raw, readErr := io.ReadAll(resp.Body)
		resp.Body.Close()
		if readErr != nil {
			return readErr
		}

		if resp.StatusCode >= 400 {
			if (resp.StatusCode == 429 || resp.StatusCode >= 502) && attempt < c.maxRetries {
				wait := time.Duration(1<<attempt) * 500 * time.Millisecond
				if ra, err := strconv.Atoi(resp.Header.Get("Retry-After")); err == nil && ra > 0 {
					wait = time.Duration(ra) * time.Second
				}
				time.Sleep(wait)
				continue
			}
			apiErr := &APIError{Status: resp.StatusCode, Message: strings.TrimSpace(string(raw))}
			var parsed struct {
				Error   string `json:"error"`
				Message string `json:"message"`
			}
			if json.Unmarshal(raw, &parsed) == nil {
				if parsed.Error != "" {
					apiErr.Message = parsed.Error
				} else if parsed.Message != "" {
					apiErr.Message = parsed.Message
				}
			}
			return apiErr
		}

		if out != nil && len(raw) > 0 {
			return json.Unmarshal(raw, out)
		}
		return nil
	}

	return errors.New("subdns: exhausted retries")
}

func (c *Client) ListDomains(ctx context.Context) (*DomainsResponse, error) {
	var res DomainsResponse
	if err := c.do(ctx, http.MethodGet, "/api/domains", nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) ListSubdomains(ctx context.Context) ([]Subdomain, error) {
	var res struct {
		Subdomains []Subdomain `json:"subdomains"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/subdomains", nil, &res); err != nil {
		return nil, err
	}
	return res.Subdomains, nil
}

func (c *Client) GetSubdomain(ctx context.Context, id string) (*Subdomain, error) {
	var res struct {
		Subdomain Subdomain `json:"subdomain"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/subdomains/"+url.PathEscape(id), nil, &res); err != nil {
		return nil, err
	}
	return &res.Subdomain, nil
}

func (c *Client) CreateSubdomain(ctx context.Context, req CreateSubdomainRequest) (*Subdomain, error) {
	var res struct {
		Subdomain Subdomain `json:"subdomain"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/subdomains", req, &res); err != nil {
		return nil, err
	}
	return &res.Subdomain, nil
}

func (c *Client) DeleteSubdomain(ctx context.Context, id string) error {
	return c.do(ctx, http.MethodDelete, "/api/subdomains/"+url.PathEscape(id), nil, nil)
}

func (c *Client) CreateDNSRecord(ctx context.Context, req CreateDNSRecordRequest) (*DNSRecord, error) {
	var res struct {
		Record DNSRecord `json:"record"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/dns", req, &res); err != nil {
		return nil, err
	}
	return &res.Record, nil
}

func (c *Client) UpdateDNSRecord(ctx context.Context, id string, req UpdateDNSRecordRequest) (*DNSRecord, error) {
	var res struct {
		Record DNSRecord `json:"record"`
	}
	if err := c.do(ctx, http.MethodPatch, "/api/dns/"+url.PathEscape(id), req, &res); err != nil {
		return nil, err
	}
	return &res.Record, nil
}

func (c *Client) DeleteDNSRecord(ctx context.Context, id string) error {
	return c.do(ctx, http.MethodDelete, "/api/dns/"+url.PathEscape(id), nil, nil)
}

func (c *Client) ListWebhooks(ctx context.Context) ([]Webhook, error) {
	var res struct {
		Webhooks []Webhook `json:"webhooks"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/webhooks", nil, &res); err != nil {
		return nil, err
	}
	return res.Webhooks, nil
}

type AcmeCertificate struct {
	ID         string   `json:"id"`
	CommonName string   `json:"commonName"`
	SanDomains []string `json:"sanDomains"`
	Status     string   `json:"status"`
	ExpiresAt  *string  `json:"expiresAt"`
}

type RequestAcmeCertificateRequest struct {
	SubdomainID string   `json:"subdomainId,omitempty"`
	CommonName  string   `json:"commonName,omitempty"`
	SanDomains  []string `json:"sanDomains,omitempty"`
}

func (c *Client) ListAcmeCertificates(ctx context.Context) ([]AcmeCertificate, error) {
	var res struct {
		Certificates []AcmeCertificate `json:"certificates"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/certificates/acme", nil, &res); err != nil {
		return nil, err
	}
	return res.Certificates, nil
}

func (c *Client) RequestAcmeCertificate(ctx context.Context, req RequestAcmeCertificateRequest) (*AcmeCertificate, error) {
	var res struct {
		Certificate AcmeCertificate `json:"certificate"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/certificates/acme", req, &res); err != nil {
		return nil, err
	}
	return &res.Certificate, nil
}

func (c *Client) AdvanceAcmeCertificate(ctx context.Context, id string) (*AcmeCertificate, error) {
	var res struct {
		Certificate AcmeCertificate `json:"certificate"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/certificates/acme/"+url.PathEscape(id), map[string]string{"action": "advance"}, &res); err != nil {
		return nil, err
	}
	return &res.Certificate, nil
}

func (c *Client) RenewAcmeCertificate(ctx context.Context, id string) (*AcmeCertificate, error) {
	var res struct {
		Certificate AcmeCertificate `json:"certificate"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/certificates/acme/"+url.PathEscape(id), map[string]string{"action": "renew"}, &res); err != nil {
		return nil, err
	}
	return &res.Certificate, nil
}
