import { MilvusClient } from "@zilliz/milvus2-sdk-node";

const COLLECTION = process.env.MILVUS_COLLECTION || "session_memory";
const VECTOR_DIM = 1536;

const globalForMilvus = globalThis as unknown as { milvus?: MilvusClient; ensured?: boolean };

function getMilvusClient() {
  if (globalForMilvus.milvus) return globalForMilvus.milvus;
  const client = new MilvusClient({
    address: process.env.MILVUS_ADDRESS || "localhost:19530",
    token: process.env.MILVUS_TOKEN || undefined
  });
  globalForMilvus.milvus = client;
  return client;
}

async function embedding(text: string): Promise<number[]> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  const model = process.env.OPENAI_EMBED_MODEL || "text-embedding-3-small";
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY missing");

  const res = await fetch(`${base}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({ model, input: text })
  });
  if (!res.ok) throw new Error(`embedding failed: ${res.status}`);
  const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
  return data.data?.[0]?.embedding ?? [];
}

export async function ensureMilvusCollection() {
  if (globalForMilvus.ensured) return;
  const client = getMilvusClient();
  try {
    const has = await client.hasCollection({ collection_name: COLLECTION });
    if (!has.value) {
      await client.createCollection({
        collection_name: COLLECTION,
        fields: [
          { name: "id", data_type: 21, is_primary_key: true, autoID: false, max_length: 128 },
          { name: "user_id", data_type: 21, max_length: 64 },
          { name: "session_id", data_type: 21, max_length: 64 },
          { name: "content", data_type: 21, max_length: 4096 },
          { name: "embedding", data_type: 101, dim: VECTOR_DIM }
        ]
      });
      await client.createIndex({
        collection_name: COLLECTION,
        field_name: "embedding",
        index_name: "idx_embedding",
        index_type: "AUTOINDEX",
        metric_type: "COSINE"
      });
      await client.loadCollectionSync({ collection_name: COLLECTION });
    }
    globalForMilvus.ensured = true;
  } catch {
    // keep runtime resilient when milvus is not available
  }
}

export async function upsertSessionSummaryToMilvus(params: {
  userId: string;
  sessionId: string;
  content: string;
}) {
  try {
    await ensureMilvusCollection();
    const client = getMilvusClient();
    const vec = await embedding(params.content);
    if (!vec.length) return;
    await client.insert({
      collection_name: COLLECTION,
      fields_data: [
        {
          id: `${params.userId}_${params.sessionId}_${Date.now()}`,
          user_id: params.userId,
          session_id: params.sessionId,
          content: params.content.slice(0, 3800),
          embedding: vec
        }
      ]
    });
  } catch {
    // noop
  }
}

export async function searchSessionMemory(params: {
  userId: string;
  sessionId: string;
  query: string;
  topK?: number;
}): Promise<string[]> {
  try {
    await ensureMilvusCollection();
    const client = getMilvusClient();
    const vec = await embedding(params.query);
    if (!vec.length) return [];
    const out = await client.search({
      collection_name: COLLECTION,
      vector: vec,
      limit: params.topK ?? 3,
      output_fields: ["content", "user_id", "session_id"],
      filter: `user_id == "${params.userId}" and session_id == "${params.sessionId}"`
    });
    const rows = out.results ?? [];
    return rows.map((r: any) => String(r.content || "")).filter(Boolean);
  } catch {
    return [];
  }
}
