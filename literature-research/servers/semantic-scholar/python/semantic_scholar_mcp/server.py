from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import random
import time
from email.utils import parsedate_to_datetime
from urllib.parse import quote
from typing import Any

import httpx
from mcp.server.fastmcp import FastMCP

BASE_URL = "https://api.semanticscholar.org/graph/v1"
MAX_RETRY_ATTEMPTS = 5
MAX_BACKOFF_MS = 30_000
MAX_ABSTRACT_CHARS = 2000

MINIMAL_FIELDS = ",".join(
    [
        "paperId",
        "title",
        "year",
        "authors.name",
        "citationCount",
        "venue",
        "tldr",
    ]
)

DETAILED_FIELDS = ",".join(
    [
        "paperId",
        "title",
        "year",
        "authors.name",
        "citationCount",
        "venue",
        "tldr",
        "abstract",
        "referenceCount",
        "fieldsOfStudy",
        "openAccessPdf",
    ]
)

LINKED_FIELDS = ",".join(
    [
        "paperId",
        "title",
        "year",
        "authors",
        "citationCount",
        "venue",
    ]
)

mcp = FastMCP("semantic-scholar")
logging.getLogger("httpx").setLevel(logging.WARNING)


class RateLimitedError(Exception):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__("Semantic Scholar rate limited or temporarily unavailable")
        self.retry_after_seconds = retry_after_seconds


def parse_retry_after_seconds(header_value: str | None) -> int:
    if not header_value:
        return 30

    try:
        parsed = float(header_value)
        if math.isfinite(parsed) and parsed > 0:
            return max(1, int(math.ceil(parsed)))
    except ValueError:
        pass

    try:
        parsed_dt = parsedate_to_datetime(header_value)
        delta = int(math.ceil(parsed_dt.timestamp() - time.time()))
        return max(1, delta)
    except Exception:
        return 30


def sanitize_body_preview(body: str) -> str:
    return " ".join(body.split()).strip()[:300]


def safe_string(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value if value else None


def safe_number(value: Any) -> int | float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) and math.isfinite(value):
        return value
    return None


def truncate_text(value: str | None, max_chars: int) -> str | None:
    if value is None or len(value) <= max_chars:
        return value
    return f"{value[: max_chars - 3]}..."


def format_authors(raw_authors: Any) -> list[str]:
    if not isinstance(raw_authors, list):
        return []

    names: list[str] = []
    for author in raw_authors:
        if isinstance(author, dict):
            name = safe_string(author.get("name"))
            if name:
                names.append(name)

    if len(names) <= 3:
        return names

    extra = len(names) - 3
    return [*names[:3], f"et al. ({extra} more)"]


def shape_minimal_paper(raw: Any) -> dict[str, Any]:
    paper = raw if isinstance(raw, dict) else {}

    tldr = None
    tldr_raw = paper.get("tldr")
    if isinstance(tldr_raw, dict):
        tldr = safe_string(tldr_raw.get("text"))

    return {
        "paperId": safe_string(paper.get("paperId")) or "",
        "title": safe_string(paper.get("title")) or "Untitled",
        "year": safe_number(paper.get("year")),
        "authors": format_authors(paper.get("authors")),
        "citationCount": safe_number(paper.get("citationCount")) or 0,
        "venue": safe_string(paper.get("venue")),
        "tldr": tldr,
    }


def shape_detailed_paper(raw: Any) -> dict[str, Any]:
    paper = raw if isinstance(raw, dict) else {}
    minimal = shape_minimal_paper(paper)

    fields_of_study = []
    raw_fields = paper.get("fieldsOfStudy")
    if isinstance(raw_fields, list):
        fields_of_study = [field for field in raw_fields if isinstance(field, str)]

    open_access_pdf_url = None
    open_access_pdf = paper.get("openAccessPdf")
    if isinstance(open_access_pdf, dict):
        open_access_pdf_url = safe_string(open_access_pdf.get("url"))

    return {
        **minimal,
        "abstract": truncate_text(safe_string(paper.get("abstract")), MAX_ABSTRACT_CHARS),
        "referenceCount": safe_number(paper.get("referenceCount")),
        "fieldsOfStudy": fields_of_study,
        "openAccessPdfUrl": open_access_pdf_url,
    }


def shape_citation_edge(raw_edge: Any) -> dict[str, Any] | None:
    if not isinstance(raw_edge, dict):
        return None
    citing_paper = raw_edge.get("citingPaper")
    if not isinstance(citing_paper, dict):
        return None
    shaped = shape_minimal_paper(citing_paper)
    return shaped if shaped.get("paperId") else None


def shape_reference_edge(raw_edge: Any) -> dict[str, Any] | None:
    if not isinstance(raw_edge, dict):
        return None
    cited_paper = raw_edge.get("citedPaper")
    if not isinstance(cited_paper, dict):
        return None
    shaped = shape_minimal_paper(cited_paper)
    return shaped if shaped.get("paperId") else None


def as_string(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Invalid or missing '{field_name}'")
    return value.strip()


def as_optional_number(value: Any, field_name: str) -> int | float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"Invalid '{field_name}': expected number")
    return value


def as_optional_string(value: Any, field_name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Invalid '{field_name}': expected non-empty string")
    return value.strip()


def as_optional_string_array(value: Any, field_name: str) -> list[str] | None:
    if value is None:
        return None

    if isinstance(value, list):
        parsed = [v.strip() for v in value if isinstance(v, str) and v.strip()]
        return parsed or None

    if isinstance(value, str):
        parsed = [v.strip() for v in value.split(",") if v.strip()]
        return parsed or None

    raise ValueError(f"Invalid '{field_name}': expected string[] or comma-delimited string")


def validate_batch_ids(value: Any) -> list[str]:
    if not isinstance(value, list):
        raise ValueError("Invalid 'ids': expected string[]")
    ids = [item.strip() for item in value if isinstance(item, str) and item.strip()]
    if not ids:
        raise ValueError("'ids' must contain at least one paper ID")
    if len(ids) > 500:
        raise ValueError("'ids' exceeds maximum of 500")
    return ids


def normalize_client_error(error: Exception) -> dict[str, Any]:
    if isinstance(error, RateLimitedError):
        return {"error": "rate_limited", "retryAfterSeconds": error.retry_after_seconds}
    return {"error": "request_failed", "message": str(error)}


class SemanticScholarClient:
    def __init__(self, api_key: str | None = None) -> None:
        self.api_key = (api_key or "").strip()
        self._semaphore = asyncio.Semaphore(3 if self.api_key else 1)

    async def search_papers(
        self,
        *,
        query: str,
        limit: int | float | None = None,
        offset: int | float | None = None,
        year: str | None = None,
        fields_of_study: list[str] | None = None,
        min_citation_count: int | float | None = None,
        venue: str | None = None,
        author: str | None = None,
    ) -> dict[str, Any]:
        req_limit = 20 if limit is None else limit
        req_offset = 0 if offset is None else offset
        query_params: dict[str, Any] = {
            "query": query,
            "limit": req_limit,
            "offset": req_offset,
            "fields": MINIMAL_FIELDS,
        }
        if year:
            query_params["year"] = year
        if fields_of_study:
            query_params["fieldsOfStudy"] = ",".join(fields_of_study)
        if min_citation_count is not None:
            query_params["minCitationCount"] = min_citation_count
        if venue:
            query_params["venue"] = venue
        if author:
            query_params["author"] = author

        response = await self._request_json("/paper/search", query=query_params)
        raw_data = response.get("data", [])
        data = raw_data if isinstance(raw_data, list) else []
        shaped = [shape_minimal_paper(item) for item in data]
        shaped = [paper for paper in shaped if paper.get("paperId")]
        total = response.get("total")
        return {
            "query": query,
            "total": total if isinstance(total, (int, float)) else len(shaped),
            "offset": req_offset,
            "limit": req_limit,
            "data": shaped,
        }

    async def get_paper(self, paper_id: str) -> dict[str, Any]:
        response = await self._request_json(
            f"/paper/{quote(paper_id, safe='')}",
            query={"fields": DETAILED_FIELDS},
        )
        return shape_detailed_paper(response)

    async def get_paper_batch(self, ids: list[str]) -> dict[str, Any]:
        response = await self._request_json(
            "/paper/batch",
            method="POST",
            query={"fields": MINIMAL_FIELDS},
            body={"ids": ids},
        )
        data = response if isinstance(response, list) else []
        shaped = [shape_minimal_paper(item) for item in data]
        shaped = [paper for paper in shaped if paper.get("paperId")]
        return {"requested": len(ids), "returned": len(shaped), "data": shaped}

    async def get_citations(
        self,
        *,
        paper_id: str,
        limit: int | float | None = None,
        offset: int | float | None = None,
    ) -> dict[str, Any]:
        req_limit = 25 if limit is None else limit
        req_offset = 0 if offset is None else offset
        response = await self._request_json(
            f"/paper/{quote(paper_id, safe='')}/citations",
            query={"limit": req_limit, "offset": req_offset, "fields": LINKED_FIELDS},
        )
        raw_data = response.get("data", [])
        data = raw_data if isinstance(raw_data, list) else []
        papers = [shape_citation_edge(edge) for edge in data]
        papers = [paper for paper in papers if paper]
        total = response.get("total")
        return {
            "paperId": paper_id,
            "total": total if isinstance(total, (int, float)) else len(papers),
            "offset": req_offset,
            "limit": req_limit,
            "data": papers,
        }

    async def get_references(
        self,
        *,
        paper_id: str,
        limit: int | float | None = None,
        offset: int | float | None = None,
    ) -> dict[str, Any]:
        req_limit = 25 if limit is None else limit
        req_offset = 0 if offset is None else offset
        response = await self._request_json(
            f"/paper/{quote(paper_id, safe='')}/references",
            query={"limit": req_limit, "offset": req_offset, "fields": LINKED_FIELDS},
        )
        raw_data = response.get("data", [])
        data = raw_data if isinstance(raw_data, list) else []
        papers = [shape_reference_edge(edge) for edge in data]
        papers = [paper for paper in papers if paper]
        total = response.get("total")
        return {
            "paperId": paper_id,
            "total": total if isinstance(total, (int, float)) else len(papers),
            "offset": req_offset,
            "limit": req_limit,
            "data": papers,
        }

    async def _request_json(
        self,
        path: str,
        *,
        method: str = "GET",
        query: dict[str, Any] | None = None,
        body: dict[str, Any] | None = None,
    ) -> Any:
        last_retry_after_seconds = 30
        url = f"{BASE_URL}{path}"

        for attempt in range(MAX_RETRY_ATTEMPTS):
            headers = {"Accept": "application/json"}
            if self.api_key:
                headers["x-api-key"] = self.api_key
            if method.upper() == "POST":
                headers["Content-Type"] = "application/json"

            async with self._semaphore:
                async with httpx.AsyncClient(timeout=60.0) as client:
                    response = await client.request(
                        method.upper(),
                        url,
                        params={k: v for k, v in (query or {}).items() if v is not None},
                        headers=headers,
                        json=(body or {}) if method.upper() == "POST" else None,
                    )

            if response.is_success:
                return response.json()

            raw_body = response.text
            retryable = response.status_code == 429 or response.status_code >= 500
            if not retryable:
                raise RuntimeError(
                    f"Semantic Scholar request failed ({response.status_code}): "
                    f"{sanitize_body_preview(raw_body)}"
                )

            last_retry_after_seconds = parse_retry_after_seconds(
                response.headers.get("retry-after")
            )
            if attempt == MAX_RETRY_ATTEMPTS - 1:
                break

            exp_backoff = min((2**attempt) * 500, MAX_BACKOFF_MS)
            jitter = random.randint(0, 249)
            wait_ms = max(exp_backoff + jitter, last_retry_after_seconds * 1000)
            await asyncio.sleep(wait_ms / 1000.0)

        raise RateLimitedError(last_retry_after_seconds)


CLIENT = SemanticScholarClient(os.getenv("SEMANTIC_SCHOLAR_API_KEY"))


def resolve_paper_id(paper_id: str | None = None, id: str | None = None) -> str:
    value = paper_id if paper_id and paper_id.strip() else id
    if not value or not value.strip():
        raise ValueError("Missing required 'paperId'")
    return value.strip()


@mcp.tool()
async def search_papers(
    query: str,
    limit: int | float | None = None,
    offset: int | float | None = None,
    year: str | None = None,
    fieldsOfStudy: list[str] | str | None = None,
    minCitationCount: int | float | None = None,
    venue: str | None = None,
    author: str | None = None,
) -> str:
    """Search Semantic Scholar papers by keyword query with optional filters."""
    try:
        result = await CLIENT.search_papers(
            query=as_string(query, "query"),
            limit=as_optional_number(limit, "limit"),
            offset=as_optional_number(offset, "offset"),
            year=as_optional_string(year, "year"),
            fields_of_study=as_optional_string_array(fieldsOfStudy, "fieldsOfStudy"),
            min_citation_count=as_optional_number(minCitationCount, "minCitationCount"),
            venue=as_optional_string(venue, "venue"),
            author=as_optional_string(author, "author"),
        )
        return json.dumps(result)
    except Exception as error:
        return json.dumps(normalize_client_error(error))


@mcp.tool()
async def get_paper(paperId: str | None = None, id: str | None = None) -> str:
    """Fetch detailed metadata for a paper by Semantic Scholar paper ID."""
    try:
        result = await CLIENT.get_paper(resolve_paper_id(paperId, id))
        return json.dumps(result)
    except Exception as error:
        return json.dumps(normalize_client_error(error))


@mcp.tool()
async def get_paper_batch(ids: list[str]) -> str:
    """Fetch minimal metadata for up to 500 papers in one request."""
    try:
        result = await CLIENT.get_paper_batch(validate_batch_ids(ids))
        return json.dumps(result)
    except Exception as error:
        return json.dumps(normalize_client_error(error))


@mcp.tool()
async def get_citations(
    paperId: str | None = None,
    id: str | None = None,
    limit: int | float | None = None,
    offset: int | float | None = None,
) -> str:
    """List papers citing a given paper."""
    try:
        result = await CLIENT.get_citations(
            paper_id=resolve_paper_id(paperId, id),
            limit=as_optional_number(limit, "limit"),
            offset=as_optional_number(offset, "offset"),
        )
        return json.dumps(result)
    except Exception as error:
        return json.dumps(normalize_client_error(error))


@mcp.tool()
async def get_references(
    paperId: str | None = None,
    id: str | None = None,
    limit: int | float | None = None,
    offset: int | float | None = None,
) -> str:
    """List papers referenced by a given paper."""
    try:
        result = await CLIENT.get_references(
            paper_id=resolve_paper_id(paperId, id),
            limit=as_optional_number(limit, "limit"),
            offset=as_optional_number(offset, "offset"),
        )
        return json.dumps(result)
    except Exception as error:
        return json.dumps(normalize_client_error(error))


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
