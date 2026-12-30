import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { generateEmbedding } from "./embeddings";
import { supabase } from "@/lib/supabase";
import { MATCH_THRESHOLD, MATCH_COUNT } from "./config";

export interface KnowledgeResult {
  id: string;
  chunk_text: string;
  metadata: Record<string, unknown>;
  similarity: number;
}

interface LocalChunk {
  id: string;
  source: string;
  text: string;
  terms: Set<string>;
}

let cachedLocalChunks: LocalChunk[] | null = null;

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9.\-_\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function flattenKnowledge(
  obj: Record<string, unknown>,
  prefix = "",
): Array<{ source: string; text: string }> {
  const out: Array<{ source: string; text: string }> = [];

  for (const [key, value] of Object.entries(obj)) {
    if (key.startsWith("_")) continue;
    const pathKey = prefix ? `${prefix}.${key}` : key;

    if (value && typeof value === "object" && !Array.isArray(value)) {
      const sub = value as Record<string, unknown>;
      const hasObjectChild = Object.values(sub).some(
        (v) => v && typeof v === "object" && !Array.isArray(v),
      );
      if (hasObjectChild) {
        out.push(...flattenKnowledge(sub, pathKey));
      } else {
        const lines = [`## ${pathKey}`];
        for (const [k, v] of Object.entries(sub)) {
          if (k.startsWith("_")) continue;
          if (Array.isArray(v)) {
            lines.push(`${k}: ${v.map(String).join(", ")}`);
          } else {
            lines.push(`${k}: ${typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)}`);
          }
        }
        out.push({ source: pathKey, text: lines.join("\n") });
      }
    } else if (Array.isArray(value)) {
      out.push({ source: pathKey, text: `${pathKey}: ${value.map(String).join(", ")}` });
    } else if (value !== undefined && value !== null) {
      out.push({ source: pathKey, text: `${pathKey}: ${String(value)}` });
    }
  }

  return out;
}

function getLocalKnowledgeChunks(): LocalChunk[] {
  if (cachedLocalChunks) return cachedLocalChunks;
  const jsonPath = join(process.cwd(), "src", "lib", "ai-knowledge.json");
  if (!existsSync(jsonPath)) {
    cachedLocalChunks = [];
    return cachedLocalChunks;
  }

  try {
    const raw = JSON.parse(readFileSync(jsonPath, "utf-8")) as Record<string, unknown>;
    const flat = flattenKnowledge(raw);
    cachedLocalChunks = flat.map((item, idx) => ({
      id: `local_${idx}`,
      source: item.source,
      text: item.text,
      terms: new Set(tokenize(`${item.source} ${item.text}`)),
    }));
  } catch {
    cachedLocalChunks = [];
  }

  return cachedLocalChunks;
}

function searchLocalKnowledge(query: string): KnowledgeResult[] {
  const chunks = getLocalKnowledgeChunks();
  if (chunks.length === 0) return [];

  const queryTerms = tokenize(query);
  if (queryTerms.length === 0) {
    return chunks.slice(0, MATCH_COUNT).map((c) => ({
      id: c.id,
      chunk_text: c.text,
      metadata: { source: c.source },
      similarity: 0.72,
    }));
  }

  const scored = chunks
    .map((chunk) => {
      let hits = 0;
      const lowerText = chunk.text.toLowerCase();
      for (const term of queryTerms) {
        if (chunk.terms.has(term) || lowerText.includes(term)) {
          hits += 1;
        }
      }
      const score = hits / Math.max(queryTerms.length, 1);
      return { chunk, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MATCH_COUNT);

  const selected =
    scored.length > 0
      ? scored
      : chunks.slice(0, 3).map((chunk) => ({ chunk, score: 0.5 }));

  return selected.map(({ chunk, score }) => ({
    id: chunk.id,
    chunk_text: chunk.text,
    metadata: { source: chunk.source },
    similarity: Math.min(0.95, 0.55 + score * 0.4),
  }));
}

export async function searchKnowledge(
  query: string,
): Promise<KnowledgeResult[]> {
  try {
    const embedding = await generateEmbedding(query, "query");

    const { data, error } = await supabase.rpc("match_knowledge_chunks", {
      query_embedding: embedding,
      match_threshold: MATCH_THRESHOLD,
      match_count: MATCH_COUNT,
    });

    if (!error && Array.isArray(data) && data.length > 0) {
      return data as KnowledgeResult[];
    }
  } catch (err) {
    console.warn(
      "Vector knowledge lookup unavailable, falling back to local knowledge:",
      err instanceof Error ? err.message : err,
    );
  }

  return searchLocalKnowledge(query);
}

export function formatKnowledgeContext(results: KnowledgeResult[]): string {
  if (results.length === 0) return "";

  const sections = results.map(
    (r, i) =>
      `[Knowledge ${i + 1}] (relevance: ${(r.similarity * 100).toFixed(0)}%${r.metadata?.source ? `, source: ${r.metadata.source}` : ""})\n${r.chunk_text}`,
  );

  return `\n\nRETRIEVED PLATFORM KNOWLEDGE:\n${sections.join("\n\n---\n\n")}`;
}
