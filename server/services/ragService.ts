import { and, desc, eq } from 'drizzle-orm';
import { extractText } from 'unpdf';
import { db } from '../../src/db/index.ts';
import { documentChunks, documents } from '../../src/db/schema.ts';
import {
  GEMINI_EMBEDDING_MODEL,
  GEMINI_FAST_MODEL,
  getGeminiClient,
  withGeminiRetry,
} from './geminiClient.ts';

export interface ChunkInput {
  chunkIndex: number;
  pageNumber: number;
  content: string;
}

export interface RetrievedChunk {
  chunkId: number;
  documentId: number;
  documentTitle: string;
  pageNumber: number;
  content: string;
  similarity: number;
}

export function chunkTextByPages(pages: string[], chunkSize = 750, overlap = 120): ChunkInput[] {
  const chunks: ChunkInput[] = [];
  let chunkIndex = 0;

  pages.forEach((rawPage, idx) => {
    const pageNumber = idx + 1;
    const cleaned = rawPage.replace(/\s+/g, ' ').trim();
    if (!cleaned) return;

    if (cleaned.length <= chunkSize) {
      chunks.push({ chunkIndex: chunkIndex++, pageNumber, content: cleaned });
      return;
    }

    let start = 0;
    while (start < cleaned.length) {
      const end = Math.min(cleaned.length, start + chunkSize);
      const slice = cleaned.slice(start, end).trim();
      if (slice.length >= 25) {
        chunks.push({ chunkIndex: chunkIndex++, pageNumber, content: slice });
      }
      if (end >= cleaned.length) break;
      start = Math.max(0, end - overlap);
    }
  });

  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();
  const vectors: number[][] = [];

  // Process in batches of 15 texts per call
  for (let i = 0; i < texts.length; i += 15) {
    const batch = texts.slice(i, i + 15);
    const result = await withGeminiRetry(() =>
      ai.models.embedContent({
        model: GEMINI_EMBEDDING_MODEL,
        contents: batch,
      })
    );
    const embeddings = result.embeddings ?? [];
    for (const emb of embeddings) {
      vectors.push(emb.values ?? []);
    }
  }

  return vectors;
}

export async function extractPdfPages(buffer: Buffer): Promise<{
  pages: string[];
  fullText: string;
  pageCount: number;
}> {
  let pages: string[] = [];
  let pageCount = 1;

  try {
    const parsed = await extractText(new Uint8Array(buffer), { mergePages: false });
    const rawPages = Array.isArray(parsed.text) ? parsed.text : [String(parsed.text ?? '')];
    pages = rawPages.map((p) => String(p).trim());
    pageCount = Math.max(1, Number(parsed.totalPages) || pages.length || 1);
  } catch (err) {
    console.warn('PDF text extraction fallback:', err);
  }

  let fullText = pages.filter(Boolean).join('\n\n').trim();

  // If scanned PDF with negligible extractable text, use Gemini multimodal document extraction
  if (fullText.length < 60) {
    const ai = getGeminiClient();
    const fallback = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: GEMINI_FAST_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: buffer.toString('base64'),
              },
            },
            {
              text: 'Extract the full readable academic text from this PDF cleanly, preserving headings and key technical equations.',
            },
          ],
        },
      })
    );
    fullText = (fallback.text ?? '').trim();
    pages = fullText ? [fullText] : ['Document uploaded (no extractable text).'];
  }

  return { pages, fullText, pageCount };
}

export async function ingestDocumentWithEmbeddings(params: {
  userId: number;
  subjectId: number | null;
  title: string;
  fileName: string;
  fileSizeBytes: number;
  scope: 'private' | 'course_resource';
  buffer: Buffer;
}) {
  const { pages, fullText, pageCount } = await extractPdfPages(params.buffer);
  const chunks = chunkTextByPages(pages).slice(0, 120); // cap chunks per upload

  const [docRow] = await db
    .insert(documents)
    .values({
      userId: params.userId,
      subjectId: params.subjectId,
      title: params.title.slice(0, 200),
      fileName: params.fileName.slice(0, 200),
      fileSizeBytes: params.fileSizeBytes,
      pageCount,
      scope: params.scope,
      rawText: fullText.slice(0, 120000),
    })
    .returning();

  if (chunks.length > 0) {
    const vectors = await embedTexts(chunks.map((c) => c.content));
    await db.insert(documentChunks).values(
      chunks.map((c, idx) => ({
        documentId: docRow.id,
        userId: params.userId,
        chunkIndex: c.chunkIndex,
        pageNumber: c.pageNumber,
        content: c.content,
        embeddingJson: vectors[idx] ?? [],
      }))
    );
  }

  return {
    document: docRow,
    chunkCount: chunks.length,
  };
}

export async function retrieveRelevantChunksForUser(params: {
  userId: number;
  query: string;
  documentId?: number;
  topK?: number;
  minSimilarity?: number;
}): Promise<RetrievedChunk[]> {
  const topK = params.topK ?? 5;
  const minSimilarity = params.minSimilarity ?? 0.30;

  const [queryVec] = await embedTexts([params.query]);
  if (!queryVec || queryVec.length === 0) return [];

  // Strict user isolation: retrieve ONLY chunks belonging to userId (or optional single doc owned by userId)
  const rows = await db
    .select({
      chunkId: documentChunks.id,
      documentId: documentChunks.documentId,
      pageNumber: documentChunks.pageNumber,
      content: documentChunks.content,
      embeddingJson: documentChunks.embeddingJson,
      documentTitle: documents.title,
    })
    .from(documentChunks)
    .innerJoin(documents, eq(documentChunks.documentId, documents.id))
    .where(
      params.documentId
        ? and(eq(documentChunks.userId, params.userId), eq(documentChunks.documentId, params.documentId))
        : eq(documentChunks.userId, params.userId)
    )
    .orderBy(desc(documentChunks.id))
    .limit(400);

  const scored: RetrievedChunk[] = rows
    .map((r) => ({
      chunkId: r.chunkId,
      documentId: r.documentId,
      documentTitle: r.documentTitle,
      pageNumber: r.pageNumber,
      content: r.content,
      similarity: cosineSimilarity(queryVec, r.embeddingJson),
    }))
    .filter((item) => item.similarity >= minSimilarity)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);

  return scored;
}
