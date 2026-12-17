# Retrieval-augmented generation (RAG)

## In one minute

RAG lets a model answer from your own documents without retraining it. Ahead of time you split documents into chunks, turn each chunk into an embedding vector and store it in a vector index. At question time you embed the question, find the nearest chunks the user is allowed to see, rerank them, and put the best few in the prompt with an instruction to answer only from them and cite them.

## The formulas

| What | Formula | Example |
|---|---|---|
| Chunks | total tokens ÷ (chunk size − overlap) | 10M ÷ 450 ≈ 22,000 |
| Vector storage | chunks × dimensions × 4 bytes | 1M × 1,024 × 4 ≈ 4 GB (+ index) |
| Prompt size | question + k × chunk size | 50 + 5 × 500 = 2,550 tokens |

Every retrieved chunk is prefill (chapter 40), so k and chunk size drive cost and TTFT.

## How it works

These steps match the animation on the site.

1. **Ingest:** split documents into chunks of a few hundred tokens with a little overlap.
2. **Embed and store:** an embedding model turns each chunk into a vector; store vector, text, source and permissions.
3. **Query:** embed the question with the same model.
4. **Retrieve:** approximate nearest-neighbour search (HNSW, IVF), filtered by what the user may see. Hybrid search adds keyword (BM25) matching.
5. **Rerank:** a cross-encoder scores question and chunk together and keeps the best few.
6. **Generate:** the LLM answers from those chunks and cites them.

## Key terms

- **Embedding:** a vector where similar meanings are close (cosine similarity).
- **ANN index:** approximate nearest neighbour; HNSW is the common graph-based one.
- **Hybrid search:** combine vector and keyword scores (for example reciprocal rank fusion).
- **Reranker:** a slower, more accurate model applied to the top 20 to 100 candidates.
- **recall@k:** how often the right chunk is in the top k. Measure it before tuning prompts.
- **Faithfulness:** whether the answer is supported by the retrieved text.

## Trade-offs and pitfalls

- Most bad answers are retrieval misses. Log what was retrieved for every answer.
- Chunks too small lose context; too large dilute the match and cost more prefill.
- Exact identifiers (error codes, SKUs) need keyword search; vectors blur them.
- Enforce permissions in the retrieval filter, not in the prompt.
- Re-index when documents change, and delete vectors for deleted documents.
- RAG is for fresh or private facts. Fine-tuning is for style, format and narrow skills.

## Interview questions

**1. Design Q&A over 2 million internal documents with per-team permissions.**
Ingestion pipeline (parse, chunk, embed, upsert with ACL metadata), hybrid index, permission filter at query time, reranker, LLM with citations, an eval set measuring recall@k and faithfulness, and a re-index job on document change events.

**2. Answers cite the wrong policy version. Fix?**
Store version and effective date as metadata, filter or boost the current version, and delete superseded chunks on re-index.

**3. Why not stuff all documents into a 1M-token context?**
Cost and latency: every token is prefill on every question, and models attend less reliably to the middle of very long contexts.

## Try it

```bash
python3 rag_toy.py "Can I expense home wifi?"
python3 rag_toy.py "How many vacation days do new hires get?" --user contractor
```

The toy uses hashed word counts as "embeddings" so it runs with the standard library. Real systems use a trained embedding model.

## Further reading

- pgvector: https://github.com/pgvector/pgvector
- OpenSearch k-NN: https://opensearch.org/docs/latest/search-plugins/knn/
- Amazon Bedrock Knowledge Bases: https://docs.aws.amazon.com/bedrock/latest/userguide/knowledge-base.html
