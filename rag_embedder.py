#!/usr/bin/env python3
"""
rag_embedder.py
---------------------------------------------
Локальный backend для semantic RAG на sentence-transformers.
Скрипт вызывается из Node.js и читает JSON payload из временного файла.

Этот путь используется только для локального embedding provider.
Если в проекте выбран provider="gigachat", semantic ranking выполняется напрямую в rag.js через HTTP endpoint.
"""

import json
import os
import sys
from pathlib import Path

import numpy as np
from sentence_transformers import SentenceTransformer

# Кэш модели внутри Python-процесса, чтобы не загружать её повторно при батчах.
_MODEL_CACHE = {}


def get_model(model_name: str) -> SentenceTransformer:
    """Возвращает модель из кэша или загружает её с диска/из HF cache."""
    model = _MODEL_CACHE.get(model_name)
    if model is None:
        model = SentenceTransformer(model_name)
        _MODEL_CACHE[model_name] = model
    return model


def normalize_queries(payload: dict) -> list[dict]:
    """Приводит одиночный query и список queries к единому формату."""
    if payload.get("queries"):
        queries = payload.get("queries") or []
        return [
            {
                "id": str(item.get("id") or f"q{idx + 1}"),
                "query": str(item.get("query") or "").strip(),
                "maxChunks": int(item.get("maxChunks") or payload.get("maxChunks") or 8),
            }
            for idx, item in enumerate(queries)
            if str(item.get("query") or "").strip()
        ]

    query = str(payload.get("query") or "").strip()
    if not query:
        return []
    return [{
        "id": "topic",
        "query": query,
        "maxChunks": int(payload.get("maxChunks") or 8),
    }]


def main() -> int:
    """Основной CLI entrypoint: читает payload, строит эмбеддинги и печатает JSON результат."""
    if len(sys.argv) < 2:
        raise SystemExit("Usage: rag_embedder.py <input.json>")

    payload_path = Path(sys.argv[1])
    payload = json.loads(payload_path.read_text(encoding="utf-8"))

    chunks = payload.get("chunks") or []
    queries = normalize_queries(payload)
    model_name = str(
        payload.get("modelName")
        or os.environ.get("RAG_EMBEDDING_MODEL")
        or "/opt/models/paraphrase-multilingual-MiniLM-L12-v2"
    )

    if not queries or not chunks:
        print(json.dumps({
            "backend": "sentence-transformers",
            "modelName": model_name,
            "results": [
                {"id": item["id"], "matches": []}
                for item in queries
            ],
        }, ensure_ascii=False))
        return 0

    texts = [str(item.get("content") or "").strip() for item in chunks]
    model = get_model(model_name)

    # Векторы чанков и запросов нормализуются, чтобы cosine similarity можно было считать через dot-product.
    chunk_embeddings = model.encode(texts, normalize_embeddings=True, show_progress_bar=False, batch_size=32)
    query_texts = [item["query"] for item in queries]
    query_embeddings = model.encode(query_texts, normalize_embeddings=True, show_progress_bar=False)

    scores_matrix = np.matmul(query_embeddings, chunk_embeddings.T)

    results = []
    for row_idx, query_item in enumerate(queries):
      scores = scores_matrix[row_idx]
      ranked_indices = np.argsort(-scores)[: query_item["maxChunks"]]
      matches = []
      for idx in ranked_indices.tolist():
          item = dict(chunks[idx])
          similarity = float(scores[idx])
          item["similarity"] = round(similarity, 6)
          item["score"] = round(similarity * 100, 2)
          matches.append(item)
      results.append({"id": query_item["id"], "matches": matches})

    print(json.dumps({
        "backend": "sentence-transformers",
        "modelName": model_name,
        "results": results,
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
