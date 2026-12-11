import { Router } from 'express';
import type { Response } from 'express';
import multer from 'multer';
import { Type } from '@google/genai';
import { and, desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  chatMessages,
  conversations,
  documentChunks,
  documents,
  subjects,
  summaries,
} from '../../src/db/schema.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from '../services/geminiClient.ts';
import { ingestDocumentWithEmbeddings, retrieveRelevantChunksForUser } from '../services/ragService.ts';
import { dispatchAutomationEvent } from '../services/automationEngine.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf')
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files (.pdf) are allowed.'));
    }
  },
});

// List documents owned by user + faculty course_resource materials
router.get('/documents', async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: documents.id,
        userId: documents.userId,
        subjectId: documents.subjectId,
        title: documents.title,
        fileName: documents.fileName,
        fileSizeBytes: documents.fileSizeBytes,
        pageCount: documents.pageCount,
        scope: documents.scope,
        createdAt: documents.createdAt,
        subjectName: subjects.name,
      })
      .from(documents)
      .leftJoin(subjects, eq(documents.subjectId, subjects.id))
      .where(or(eq(documents.userId, req.user!.id), eq(documents.scope, 'course_resource')))
      .orderBy(desc(documents.createdAt))
      .limit(60);

    res.json({ documents: rows });
  } catch (error) {
    console.error('List documents failed:', error);
    res.status(500).json({ error: 'Failed to load documents.' });
  }
});

// Upload PDF -> extract text -> chunk -> embed via gemini-embedding-2 -> store in PostgreSQL
router.post(
  '/documents/upload',
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file upload.' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a PDF file to upload.' });
      return;
    }

    const title = String(req.body?.title || file.originalname).trim().slice(0, 200);
    const subjectIdRaw = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const subjectId = subjectIdRaw && Number.isInteger(subjectIdRaw) ? subjectIdRaw : null;

    try {
      const result = await ingestDocumentWithEmbeddings({
        userId: req.user!.id,
        subjectId,
        title,
        fileName: file.originalname,
        fileSizeBytes: file.size,
        scope: 'private',
        buffer: file.buffer,
      });

      await db.insert(activityLogs).values({
        userId: req.user!.id,
        actionType: 'pdf_uploaded',
        entityType: 'document',
        entityId: result.document.id,
        summary: `Uploaded and indexed "${result.document.title}" (${result.chunkCount} semantic chunks)`,
      });

      void dispatchAutomationEvent(req.user!.id, 'pdf_uploaded', {
        documentId: result.document.id,
        documentTitle: result.document.title,
      }).catch((err) => console.error('PDF upload automation trigger failed:', err));

      res.status(201).json({
        document: result.document,
        chunkCount: result.chunkCount,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

// Search inside uploaded document chunks
router.get('/documents/:id/search', async (req: AuthRequest, res: Response) => {
  const documentId = Number(req.params.id);
  const q = String(req.query.q || '').trim();
  if (!Number.isInteger(documentId) || documentId <= 0 || !q) {
    res.status(400).json({ error: 'Valid document ID and search query q are required.' });
    return;
  }

  try {
    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), or(eq(documents.userId, req.user!.id), eq(documents.scope, 'course_resource'))));

    if (!doc) {
      res.status(404).json({ error: 'Document not found or access denied.' });
      return;
    }

    const chunks = await db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentId, documentId));

    const lower = q.toLowerCase();
    const matches = chunks
      .filter((c) => c.content.toLowerCase().includes(lower))
      .slice(0, 20)
      .map((c) => ({
        chunkId: c.id,
        pageNumber: c.pageNumber,
        content: c.content,
      }));

    res.json({ matches });
  } catch (error) {
    console.error('Document search failed:', error);
    res.status(500).json({ error: 'Failed to search document.' });
  }
});

router.delete('/documents/:id', async (req: AuthRequest, res: Response) => {
  const documentId = Number(req.params.id);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }

  try {
    const deleted = await db
      .delete(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, req.user!.id)))
      .returning({ id: documents.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Document not found or access denied.' });
      return;
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete document failed:', error);
    res.status(500).json({ error: 'Failed to delete document.' });
  }
});

// RAG Conversations
router.get('/ai/chat/conversations', async (req: AuthRequest, res: Response) => {
  try {
    const convRows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, req.user!.id))
      .orderBy(desc(conversations.updatedAt))
      .limit(30);

    const result = [];
    for (const c of convRows) {
      const msgs = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.conversationId, c.id))
        .orderBy(chatMessages.id);
      result.push({ ...c, messages: msgs });
    }

    res.json({ conversations: result });
  } catch (error) {
    console.error('Load conversations failed:', error);
    res.status(500).json({ error: 'Failed to load conversations.' });
  }
});

const ragChatSchema = z.object({
  conversationId: z.number().int().positive().nullable().optional(),
  documentId: z.number().int().positive().nullable().optional(),
  subjectId: z.number().int().positive().nullable().optional(),
  question: z.string().trim().min(1).max(3000),
});

router.post('/ai/chat', async (req: AuthRequest, res: Response) => {
  const parsed = ragChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid RAG chat request.' });
    return;
  }

  const { conversationId, documentId, subjectId, question } = parsed.data;
  const userId = req.user!.id;

  try {
    let convId = conversationId ?? null;
    if (convId) {
      const [existingConv] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)));
      if (!existingConv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
    } else {
      const title = question.length > 60 ? `${question.slice(0, 57)}...` : question;
      const [created] = await db
        .insert(conversations)
        .values({
          userId,
          subjectId: subjectId ?? null,
          title,
          mode: 'rag',
        })
        .returning();
      convId = created.id;
    }

    // Save user message
    await db.insert(chatMessages).values({
      conversationId: convId,
      role: 'user',
      content: question,
      citationsJson: [],
      sufficientContext: true,
    });

    // Retrieve top-k semantic chunks strictly isolated to this user's documents
    const retrieved = await retrieveRelevantChunksForUser({
      userId,
      query: question,
      documentId: documentId ?? undefined,
      topK: 5,
      minSimilarity: 0.28,
    });

    const historyRows = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.conversationId, convId))
      .orderBy(chatMessages.id);

    const recentHistory = historyRows
      .slice(-7, -1)
      .map((m) => `${m.role === 'user' ? 'Student' : 'Assistant'}: ${m.content}`)
      .join('\n\n');

    const sufficientContext = retrieved.length > 0;
    const contextBlock = retrieved
      .map(
        (c, idx) =>
          `[Source ${idx + 1} | Document: "${c.documentTitle}" | Page ${c.pageNumber} | Similarity: ${(c.similarity * 100).toFixed(0)}%]\n${c.content}`
      )
      .join('\n\n---\n\n');

    const prompt = sufficientContext
      ? [
          recentHistory ? `Conversation History:\n${recentHistory}\n` : '',
          `Retrieved Document Context:\n${contextBlock}\n`,
          `Student Question: ${question}`,
          'Instructions: Answer accurately using ONLY the retrieved document context above. Cite sources inline as [Document Title, Page X]. If a sub-part of the question is not covered in the retrieved snippets, explicitly state what is missing rather than guessing. Also provide 3 concise suggested follow-up questions.',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `Student Question: ${question}`,
          'No relevant document chunks exceeded the retrieval threshold in the student’s uploaded PDFs.',
          'Instructions: Clearly state that the uploaded documents do not contain sufficient information to answer this question with document citations, and briefly advise which topic or PDF notes the student should upload. Suggest 3 questions related to uploading or querying study materials.',
        ].join('\n');

    const aiRes = await generateStructuredContent({
      contents: prompt,
      systemInstruction:
        'You are StudySync AI RAG Knowledge Assistant. Never fabricate document support or invent page numbers. Return JSON matching the schema.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: { type: Type.STRING },
          followUpQuestions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['answer', 'followUpQuestions'],
      },
    });

    const parsedAi = parseGeminiJson<{
      answer?: string;
      followUpQuestions?: string[];
    }>(aiRes.text);

    const citations = retrieved.map((r) => ({
      documentId: r.documentId,
      documentTitle: r.documentTitle,
      pageNumber: r.pageNumber,
      similarity: Number(r.similarity.toFixed(3)),
      snippet: r.content.slice(0, 220),
    }));

    const answerText =
      parsedAi.answer?.trim() ||
      (sufficientContext
        ? 'Answer generated from retrieved context.'
        : 'Your uploaded PDFs do not contain sufficient information to answer this question.');

    const [assistantMsg] = await db
      .insert(chatMessages)
      .values({
        conversationId: convId,
        role: 'assistant',
        content: answerText,
        citationsJson: citations,
        sufficientContext,
      })
      .returning();

    await db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, convId));

    await db.insert(activityLogs).values({
      userId,
      actionType: 'rag_query',
      entityType: 'conversation',
      entityId: convId,
      summary: `Asked RAG Assistant: "${question.slice(0, 80)}"`,
    });

    res.json({
      conversationId: convId,
      message: assistantMsg,
      followUpQuestions: (parsedAi.followUpQuestions ?? []).slice(0, 3),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.delete('/ai/chat/:id', async (req: AuthRequest, res: Response) => {
  const convId = Number(req.params.id);
  if (!Number.isInteger(convId) || convId <= 0) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }

  try {
    await db
      .delete(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.user!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete conversation failed:', error);
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

// AI PDF Intelligence: Summaries, Key Definitions, Q&A Sets, Revision Notes
router.get('/ai/summarize', async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: summaries.id,
        documentId: summaries.documentId,
        chapterSummariesJson: summaries.chapterSummariesJson,
        importantTopicsJson: summaries.importantTopicsJson,
        keyDefinitionsJson: summaries.keyDefinitionsJson,
        revisionNotes: summaries.revisionNotes,
        qaSetJson: summaries.qaSetJson,
        importantConceptsJson: summaries.importantConceptsJson,
        createdAt: summaries.createdAt,
        documentTitle: documents.title,
        fileName: documents.fileName,
        pageCount: documents.pageCount,
      })
      .from(summaries)
      .innerJoin(documents, eq(summaries.documentId, documents.id))
      .where(eq(summaries.userId, req.user!.id))
      .orderBy(desc(summaries.createdAt))
      .limit(30);

    res.json({ summaries: rows });
  } catch (error) {
    console.error('List summaries failed:', error);
    res.status(500).json({ error: 'Failed to load PDF summaries.' });
  }
});

router.post('/ai/summarize/:documentId', async (req: AuthRequest, res: Response) => {
  const documentId = Number(req.params.documentId);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }

  try {
    const [doc] = await db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, documentId),
          or(eq(documents.userId, req.user!.id), eq(documents.scope, 'course_resource'))
        )
      );

    if (!doc) {
      res.status(404).json({ error: 'Document not found or access denied.' });
      return;
    }

    const textSlice = doc.rawText.slice(0, 45000);

    const response = await generateStructuredContent({
      contents: `Analyze the academic document "${doc.title}" (${doc.pageCount} pages) and extract structured study intelligence.\n\nDocument Text:\n${textSlice}`,
      systemInstruction:
        'You are a university engineering curriculum analyst. Generate accurate chapter-wise summaries, important topics, key definitions, revision notes, important concepts, and exam Q&A pairs strictly from the document text.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          chapterSummaries: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                chapter: { type: Type.STRING },
                summary: { type: Type.STRING },
              },
              required: ['chapter', 'summary'],
            },
          },
          importantTopics: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          keyDefinitions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: { type: Type.STRING },
                definition: { type: Type.STRING },
              },
              required: ['term', 'definition'],
            },
          },
          revisionNotes: { type: Type.STRING },
          qaSet: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                answer: { type: Type.STRING },
              },
              required: ['question', 'answer'],
            },
          },
          importantConcepts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'chapterSummaries',
          'importantTopics',
          'keyDefinitions',
          'revisionNotes',
          'qaSet',
          'importantConcepts',
        ],
      },
    });

    const parsedJson = parseGeminiJson<{
      chapterSummaries?: Array<{ chapter: string; summary: string }>;
      importantTopics?: string[];
      keyDefinitions?: Array<{ term: string; definition: string }>;
      revisionNotes?: string;
      qaSet?: Array<{ question: string; answer: string }>;
      importantConcepts?: string[];
    }>(response.text);

    const [saved] = await db
      .insert(summaries)
      .values({
        documentId: doc.id,
        userId: req.user!.id,
        chapterSummariesJson: parsedJson.chapterSummaries ?? [],
        importantTopicsJson: parsedJson.importantTopics ?? [],
        keyDefinitionsJson: parsedJson.keyDefinitions ?? [],
        revisionNotes: parsedJson.revisionNotes ?? '',
        qaSetJson: parsedJson.qaSet ?? [],
        importantConceptsJson: parsedJson.importantConcepts ?? [],
      })
      .returning();

    res.status(201).json({
      summary: {
        ...saved,
        documentTitle: doc.title,
        fileName: doc.fileName,
        pageCount: doc.pageCount,
      },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

export default router;
