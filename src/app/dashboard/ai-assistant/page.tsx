"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertCircle,
  ArrowUp,
  Check,
  Copy,
  Globe,
  History,
  Loader2,
  MessageSquare,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { cn, safeHref } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

interface Message {
  role: "user" | "assistant";
  content: string;
  toolUsed?: string | null;
}

interface ConversationSummary {
  id: string;
  title: string;
  updated_at: string;
}

const PROMPT_SUGGESTIONS = [
  {
    title: "My Subdomains & Records",
    prompt: "List my current subdomains and explain how to check their DNS records.",
    icon: Globe,
  },
  {
    title: "Point a Domain with Proxy",
    prompt: "How do I add an A or CNAME record on m2hio.in with Cloudflare proxy enabled?",
    icon: ShieldCheck,
  },
  {
    title: "Compare SubDNS Plans",
    prompt: "Compare Bronze, Silver, and Gold plan limits and features.",
    icon: Zap,
  },
  {
    title: "Automate via CLI & API",
    prompt: "Show me how to create a subdomain and update DNS using the SubDNS CLI and REST API.",
    icon: Terminal,
  },
];

const TOOL_LABELS: Record<string, string> = {
  get_user_info: "Reading your workspace profile",
  list_subdomains: "Looking up your subdomains",
  get_dns_records: "Querying your DNS records",
  get_subscription: "Checking active subscription",
  check_plan_access: "Verifying plan limits",
};

function MarkdownCodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-border-strong bg-surface">
      <div className="flex items-center justify-between border-b border-border bg-surface-subtle/70 px-3.5 py-1.5 text-[11px] font-mono text-muted-foreground">
        <span>{language || "code"}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-sans font-medium text-foreground transition-colors hover:bg-secondary"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-success" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-3.5">
        <pre className="m-0 font-mono text-[13px] leading-relaxed text-foreground">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

const assistantMarkdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="mt-4 first:mt-0 text-lg font-semibold tracking-tight text-foreground">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-4 first:mt-0 text-base font-semibold tracking-tight text-foreground">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3 first:mt-0 text-sm font-semibold text-foreground">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="mt-2.5 first:mt-0 text-[15px] leading-7 text-foreground">
      {children}
    </p>
  ),
  ul: ({ children }) => (
    <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-foreground">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-[15px] leading-7 text-foreground">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="text-foreground">{children}</li>,
  strong: ({ children }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-[#3186ff] bg-surface-subtle/60 px-3.5 py-2 text-sm text-foreground">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const match = /language-(\w+)/.exec(className || "");
    const raw = String(children).replace(/\n$/, "");
    if (match || raw.includes("\n")) {
      return <MarkdownCodeBlock code={raw} language={match?.[1] || "text"} />;
    }
    return (
      <code className="rounded-md border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">
        {children}
      </code>
    );
  },
  a: ({ href, children }) => (
    <a
      href={safeHref(href)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-[#3186ff] underline underline-offset-4 hover:opacity-80"
    >
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-hidden rounded-2xl border border-border">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[400px] text-left text-xs sm:text-sm">
          {children}
        </table>
      </div>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border bg-surface-subtle text-xs font-medium text-foreground">
      {children}
    </thead>
  ),
  th: ({ children }) => <th className="px-3.5 py-2.5">{children}</th>,
  td: ({ children }) => (
    <td className="border-t border-border/80 px-3.5 py-2.5 text-foreground">
      {children}
    </td>
  ),
};

export default function AiAssistantPage() {
  const { status: authStatus } = useSession();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const refreshConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/conversations?limit=30");
      if (!res.ok) return;
      const data = (await res.json()) as {
        conversations?: ConversationSummary[];
      };
      setConversations(data.conversations ?? []);
    } catch {
      // Ignore sidebar load error when offline
    }
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let active = true;
    fetch("/api/agent/conversations?limit=30")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { conversations?: ConversationSummary[] }) => {
        if (active) setConversations(data.conversations ?? []);
      })
      .catch(() => {
        // Ignore sidebar load error when offline
      });
    return () => {
      active = false;
    };
  }, [authStatus]);

  useEffect(() => {
    const area = scrollAreaRef.current;
    if (area) {
      area.scrollTop = area.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const handleNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setError("");
    setAuthRequired(false);
    setHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleSelectConversation = async (id: string) => {
    setError("");
    setHistoryOpen(false);
    try {
      const res = await fetch(`/api/agent/conversations/${id}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        messages?: Array<{ role: string; content: string }>;
      };
      const loaded: Message[] = (data.messages ?? [])
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        }));
      setActiveConvId(id);
      setMessages(loaded);
    } catch {
      setError("Could not load conversation history.");
    }
  };

  const handleDeleteConversation = async (
    e: React.MouseEvent,
    id: string,
  ) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/agent/conversations/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeConvId === id) {
          handleNewChat();
        }
      }
    } catch {
      // Ignore delete network errors
    }
  };

  const handleCopyAssistantMessage = async (idx: number, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      setCopiedIdx(null);
    }
  };

  const persistTurn = async (
    convId: string | null,
    userText: string,
    assistantText: string,
  ) => {
    if (authStatus !== "authenticated") return;
    try {
      let targetId = convId;
      if (!targetId) {
        const createRes = await fetch("/api/agent/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: userText.slice(0, 64),
          }),
        });
        if (!createRes.ok) return;
        const created = (await createRes.json()) as {
          conversation?: ConversationSummary;
        };
        if (!created.conversation?.id) return;
        targetId = created.conversation.id;
        setActiveConvId(targetId);
      }

      await fetch(`/api/agent/conversations/${targetId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "user", content: userText }),
      });

      if (assistantText.trim()) {
        await fetch(`/api/agent/conversations/${targetId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: "assistant", content: assistantText }),
        });
      }

      void refreshConversations();
    } catch {
      // Non-fatal persistence failure
    }
  };

  const submitPrompt = async (promptText: string) => {
    const text = promptText.trim();
    if (!text || loading) return;

    setInput("");
    setError("");
    setAuthRequired(false);

    const historyForApi = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: text },
    ];

    setMessages((prev) => [
      ...prev,
      { role: "user", content: text },
      { role: "assistant", content: "" },
    ]);
    setLoading(true);

    try {
      const res = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: historyForApi }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setMessages((prev) => prev.slice(0, -1));
        if (res.status === 401) {
          setAuthRequired(true);
          setError("Please sign in to chat with SubDNS AI and access your account tools.");
        } else {
          setError(data.error || "Failed to generate response.");
        }
        return;
      }

      const toolHeader = res.headers.get("X-Tool-Used");
      if (toolHeader) {
        setToolStatus(TOOL_LABELS[toolHeader] || `Running ${toolHeader}`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        setMessages((prev) => prev.slice(0, -1));
        setError("Streaming response unavailable.");
        return;
      }

      const decoder = new TextDecoder();
      let firstChunk = true;
      let accumulatedReply = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        if (firstChunk && chunk.trim()) {
          firstChunk = false;
          setToolStatus(null);
        }
        accumulatedReply += chunk;
        const replySnapshot = accumulatedReply;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant") {
            next[next.length - 1] = {
              ...last,
              content: replySnapshot,
              toolUsed: toolHeader || last.toolUsed,
            };
          }
          return next;
        });
      }

      if (!accumulatedReply.trim()) {
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant" && !last.content) {
            next[next.length - 1] = {
              ...last,
              content:
                "I couldn't produce an answer for that prompt. Try asking about your subdomains, DNS records, plans, or SubDNS CLI.",
            };
          }
          return next;
        });
      } else {
        await persistTurn(activeConvId, text, accumulatedReply);
      }
    } catch (err: unknown) {
      setMessages((prev) => prev.slice(0, -1));
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
      setToolStatus(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitPrompt(input);
    }
  };

  return (
    <div className="relative flex h-[calc(100dvh-5.5rem)] min-h-[520px] overflow-hidden rounded-3xl border border-border-strong bg-card shadow-sm sm:h-[calc(100dvh-6.75rem)]">
      {/* Desktop Conversation Rail */}
      <aside
        aria-label="Recent conversations"
        className="hidden w-64 shrink-0 flex-col border-r border-border bg-surface/85 md:flex"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Recent Chats
          </p>
          {conversations.length === 0 ? (
            <p className="px-2.5 py-3 text-xs text-muted-foreground">
              {authStatus === "authenticated"
                ? "Your recent SubDNS chats will appear here."
                : "Sign in to save chat history across sessions."}
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((conv) => {
                const active = conv.id === activeConvId;
                return (
                  <li key={conv.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => void handleSelectConversation(conv.id)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 pr-8 text-left text-xs transition-colors",
                        active
                          ? "bg-[#bbe2ff]/45 font-medium text-foreground"
                          : "text-foreground/80 hover:bg-surface-subtle hover:text-foreground",
                      )}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#3186ff]" />
                      <span className="truncate">{conv.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteConversation(e, conv.id)}
                      aria-label={`Delete conversation ${conv.title}`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground opacity-80 transition-colors hover:bg-danger-muted hover:text-danger md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Mobile Slide-Over History Drawer */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Conversation history"
        >
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
            onClick={() => setHistoryOpen(false)}
          />
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
              <span className="text-sm font-medium text-foreground">
                Chat History
              </span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close chat history"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3">
              <button
                type="button"
                onClick={handleNewChat}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-4 py-2.5 text-xs font-medium text-primary-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
                New Chat
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 pb-4">
              {conversations.length === 0 ? (
                <p className="px-2 py-2 text-xs text-muted-foreground">
                  No saved chats yet.
                </p>
              ) : (
                <ul className="space-y-1">
                  {conversations.map((conv) => (
                    <li key={conv.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleSelectConversation(conv.id)}
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left text-xs",
                          conv.id === activeConvId
                            ? "bg-[#bbe2ff]/45 font-medium text-foreground"
                            : "text-foreground/85 hover:bg-surface-subtle",
                        )}
                      >
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#3186ff]" />
                        <span className="truncate">{conv.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) =>
                          void handleDeleteConversation(e, conv.id)
                        }
                        aria-label={`Delete ${conv.title}`}
                        className="rounded-lg p-1.5 text-muted-foreground hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Gemini-Style Chat Canvas */}
      <div className="flex min-w-0 flex-1 flex-col bg-background">
        {/* Compact Workspace Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/80 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="Open chat history"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface text-foreground md:hidden"
            >
              <History className="h-4 w-4" />
            </button>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5cc6fc] to-[#3186ff] text-white shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-medium text-foreground">
                SubDNS AI
              </h1>
              <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
                Grounded in your subdomains, DNS records &amp; platform docs
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary md:hidden"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </header>

        {/* Scrollable Message Thread */}
        <div
          ref={scrollAreaRef}
          className="flex-1 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-6"
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center py-3 text-center sm:py-10">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#bbe2ff] via-[#5cc6fc] to-[#3186ff] text-white shadow-md sm:h-14 sm:w-14">
                  <Sparkles className="h-6 w-6 sm:h-7 sm:w-7" />
                </div>
                <h2 className="mt-4 text-balance text-2xl font-medium tracking-tight text-foreground sm:mt-5 sm:text-3xl">
                  Hello, how can I help with SubDNS?
                </h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                  Ask about claiming subdomains on{" "}
                  <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-foreground">
                    m2hio.in
                  </code>
                  , configuring Cloudflare proxy &amp; DNS records, CLI commands,
                  or checking your workspace quotas.
                </p>

                <div className="mt-5 grid w-full grid-cols-1 gap-2.5 text-left sm:mt-7 sm:grid-cols-2 sm:gap-3">
                  {PROMPT_SUGGESTIONS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => void submitPrompt(item.prompt)}
                        className="agy-secondary-tile group flex items-start gap-3 rounded-2xl p-3 text-left sm:p-4"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {item.prompt}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isUser = msg.role === "user";
                const isPendingEmpty =
                  !isUser && loading && idx === messages.length - 1 && !msg.content;

                if (isUser) {
                  return (
                    <div key={idx} className="flex justify-end">
                      <div className="max-w-[85%] rounded-3xl rounded-tr-md bg-primary px-4 py-3 text-[15px] leading-relaxed text-primary-foreground shadow-2xs sm:max-w-[75%]">
                        <p className="whitespace-pre-wrap break-words">
                          {msg.content}
                        </p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={idx} className="flex items-start gap-3 sm:gap-4">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5cc6fc] to-[#3186ff] text-white shadow-2xs">
                      <Sparkles className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      {msg.toolUsed && (
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-[#3186ff]">
                          <Zap className="h-3 w-3" />
                          <span>
                            {TOOL_LABELS[msg.toolUsed] || msg.toolUsed}
                          </span>
                        </div>
                      )}

                      {isPendingEmpty ? (
                        <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-2.5 text-sm text-foreground">
                          <Loader2 className="h-4 w-4 animate-spin text-[#3186ff]" />
                          <span>{toolStatus || "Thinking..."}</span>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-border bg-surface/70 px-4 py-3.5 text-foreground sm:px-5 sm:py-4">
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={assistantMarkdownComponents}
                          >
                            {msg.content}
                          </ReactMarkdown>

                          {!loading && msg.content && (
                            <div className="mt-3 flex items-center justify-end border-t border-border/60 pt-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyAssistantMessage(idx, msg.content)
                                }
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                              >
                                {copiedIdx === idx ? (
                                  <>
                                    <Check className="h-3 w-3 text-success" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy response</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-muted px-4 py-3 text-sm text-danger"
              >
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
                {authRequired && (
                  <Link
                    href="/auth/login"
                    className={buttonVariants({ variant: "primary", size: "sm" })}
                  >
                    Sign in
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom-Pinned Gemini Capsule Composer */}
        <div className="shrink-0 border-t border-border bg-background/95 px-3 py-3 backdrop-blur-md sm:px-6 sm:py-4">
          <div className="mx-auto w-full max-w-3xl">
            <div className="flex items-end gap-2 rounded-[26px] border border-border-strong bg-card p-2 pl-4 shadow-[0_8px_24px_-14px_rgba(15,23,58,0.18)] transition-colors focus-within:border-[#3186ff] focus-within:ring-2 focus-within:ring-[#3186ff]/20">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={loading}
                placeholder="Ask SubDNS anything..."
                aria-label="Ask SubDNS AI"
                className="max-h-40 min-h-[38px] flex-1 resize-none bg-transparent py-2 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void submitPrompt(input)}
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all",
                  input.trim() && !loading
                    ? "bg-primary text-primary-foreground shadow-xs hover:opacity-90"
                    : "bg-secondary text-foreground/60",
                )}
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              SubDNS AI can inspect your subdomains &amp; DNS config when signed in. Double-check critical DNS edits.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
