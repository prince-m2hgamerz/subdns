"use client";

import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { CheckCircle, MessageSquare } from "lucide-react";

interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
  user?: { name: string | null; email: string } | null;
}

export default function AdminContactPage() {
  const { status: authStatus } = useSession();
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let active = true;
    const url = filter ? `/api/contact?status=${filter}` : "/api/contact";
    fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (active) setMessages(data.messages);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authStatus, filter]);

  async function refreshMessages() {
    setLoading(true);
    try {
      const url = filter ? `/api/contact?status=${filter}` : "/api/contact";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages);
      }
    } finally {
      setLoading(false);
    }
  }

  async function updateStatus(id: string, status: string) {
    const res = await fetch(`/api/contact/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) await refreshMessages();
  }

  if (authStatus === "unauthenticated") redirect("/auth/login");

  if (authStatus === "loading") {
    return <LoadingState label="Loading messages..." rows={4} />;
  }

  const unreadCount = messages.filter((m) => m.status === "UNREAD").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Contact Messages</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {unreadCount > 0 ? `${unreadCount} unread message${unreadCount !== 1 ? "s" : ""}` : "All messages read"}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {["", "UNREAD", "READ", "RESOLVED"].map((s) => (
          <Button key={s} variant={filter === s ? "primary" : "outline"} size="sm" onClick={() => setFilter(s)}>
            {s || "All"}
          </Button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Fetching messages..." rows={4} />
      ) : messages.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No messages found"
          description="Contact form submissions will appear here."
        />
      ) : (
        <div className="space-y-3">
          {messages.map((msg) => (
            <Card key={msg.id} className={msg.status === "UNREAD" ? "border-l-2 border-l-info" : ""}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{msg.subject}</CardTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {msg.name} &lt;{msg.email}&gt;
                      {msg.user ? ` (user: ${msg.user.name || msg.user.email})` : " (guest)"}
                    </p>
                  </div>
                  <Badge
                    variant={
                      msg.status === "UNREAD" ? "info" : msg.status === "RESOLVED" ? "success" : "outline"
                    }
                  >
                    {msg.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{msg.message}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-subtle-foreground">
                  <span>{new Date(msg.createdAt).toLocaleString()}</span>
                  {msg.status !== "RESOLVED" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => updateStatus(msg.id, msg.status === "UNREAD" ? "READ" : "RESOLVED")}
                    >
                      <CheckCircle className="h-3 w-3" />
                      {msg.status === "UNREAD" ? "Mark Read" : "Mark Resolved"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
