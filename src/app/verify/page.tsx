"use client";

import { useEffect, useState, use, useCallback } from "react";
import { Search, Shield, ShieldCheck, ShieldX, Loader2 } from "lucide-react";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState } from "@/components/ui/state";

interface CertificateData {
  certId: string;
  ownerName: string;
  ownerEmail: string | null;
  subdomain: string;
  domain: string;
  fullDomain: string;
  target: string | null;
  status: string;
  dnsMode: string;
  issuedAt: string;
}

export default function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ cert?: string }>;
}) {
  const params = use(searchParams);
  const initialCertId = params.cert;

  const [input, setInput] = useState(initialCertId || "");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<{ valid: boolean; certificate: CertificateData } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doVerify = useCallback((certId: string) => {
    if (!certId.trim()) return;
    setLoading(true);
    setData(null);
    setError(null);

    fetch(`/api/verify?cert=${encodeURIComponent(certId)}`)
      .then((res) => res.json())
      .then((json) => {
        if (json.error) {
          setError(json.error);
        } else {
          setData(json);
        }
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to verify certificate.");
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    document.title = "Verify a Certificate — SubDNS";
  }, []);

  useEffect(() => {
    if (initialCertId) {
      const id = setTimeout(() => {
        doVerify(initialCertId);
      }, 0);
      return () => clearTimeout(id);
    }
  }, [initialCertId, doVerify]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1 pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-2xl">
              <div className="text-center">
                <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-surface text-foreground">
                  <Shield className="h-7 w-7" />
                </div>
                <h1 className="display-lg text-foreground">Verify certificate</h1>
                <p className="mt-3 text-base text-muted-foreground">
                  Verify the authenticity of a SubDNS ownership certificate. Enter the certificate number below.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  doVerify(input);
                }}
                className="mt-10 flex flex-col gap-3 sm:flex-row"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="e.g. CERT-example-1A2B3C4D"
                    className="h-11 rounded-full pl-10 pr-4 font-mono"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={loading || !input.trim()}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    "Verify"
                  )}
                </Button>
              </form>

              <div className="mt-10">
                {loading && <LoadingState label="Verifying certificate..." rows={3} />}

                {error && !loading && (
                  <div className="rounded-3xl border border-danger/30 bg-danger-muted/40 p-8 text-center">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-card text-danger border border-danger/25">
                      <ShieldX className="h-7 w-7" />
                    </div>
                    <h2 className="text-xl font-medium text-danger">Certificate not found</h2>
                    <p className="mt-2 text-sm text-muted-foreground">{error}</p>
                  </div>
                )}

                {data && !loading && (
                  <>
                    {data.valid ? (
                      <div className="text-center">
                        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-success/30 bg-success-muted text-success">
                          <ShieldCheck className="h-7 w-7" />
                        </div>
                        <h2 className="text-xl font-medium text-success">Certificate verified</h2>
                        <p className="mt-2 text-sm text-muted-foreground">
                          This certificate is authentic and has not been tampered with.
                        </p>
                      </div>
                    ) : (
                      <div className="text-center">
                        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-danger/30 bg-danger-muted text-danger">
                          <ShieldX className="h-7 w-7" />
                        </div>
                        <h2 className="text-xl font-medium text-danger">Certificate invalid</h2>
                        <p className="mt-2 text-sm text-muted-foreground">
                          The cryptographic signature does not match. This certificate may have been altered.
                        </p>
                      </div>
                    )}

                    <div className="mt-8 rounded-3xl border border-border bg-surface p-6 sm:p-8">
                      <dl className="space-y-4 text-sm">
                        <DividerRow label="Certificate No." value={data.certificate.certId} mono />
                        <DividerRow label="Subdomain" value={data.certificate.fullDomain} />
                        <DividerRow label="Parent Domain" value={data.certificate.domain} />
                        <DividerRow label="Target" value={data.certificate.target || "—"} />
                        <DividerRow label="DNS Mode" value={data.certificate.dnsMode} />
                        <DividerRow label="Status" value={data.certificate.status} />
                        <DividerRow label="Owner" value={data.certificate.ownerName} />
                        {data.certificate.ownerEmail && (
                          <DividerRow label="Email" value={data.certificate.ownerEmail} />
                        )}
                        <DividerRow
                          label="Issued"
                          value={new Date(data.certificate.issuedAt).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "long",
                            day: "numeric",
                          })}
                        />
                      </dl>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

function DividerRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-border pb-3 last:border-b-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono font-medium text-foreground" : "ml-4 text-right font-medium text-foreground"}>
        {value}
      </dd>
    </div>
  );
}
