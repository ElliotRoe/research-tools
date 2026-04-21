import {
  CITATIONS_FIELDS,
  DETAILED_FIELDS,
  MINIMAL_FIELDS,
  REFERENCES_FIELDS,
  shapeCitationEdge,
  shapeDetailedPaper,
  shapeMinimalPaper,
  shapeReferenceEdge,
  type DetailedPaper,
  type MinimalPaper
} from "./shapes.js";

const BASE_URL = "https://api.semanticscholar.org/graph/v1";
const MAX_RETRY_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 30_000;

class Semaphore {
  private readonly limit: number;
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(limit: number) {
    this.limit = Math.max(1, limit);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.queue.push(() => {
        this.active += 1;
        resolve();
      });
    });
  }

  private release(): void {
    this.active -= 1;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterSeconds(headerValue: string | null): number {
  if (!headerValue) {
    return 30;
  }

  const parsed = Number(headerValue);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.ceil(parsed);
  }

  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    const delta = Math.ceil((dateMs - Date.now()) / 1000);
    return Math.max(1, delta);
  }

  return 30;
}

function sanitizeBodyPreview(body: string): string {
  return body.replace(/\s+/g, " ").trim().slice(0, 300);
}

export class RateLimitedError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super("Semantic Scholar rate limited or temporarily unavailable");
    this.name = "RateLimitedError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

type QueryParams = Record<string, string | number | boolean | undefined>;

type SearchPapersInput = {
  query: string;
  limit?: number;
  offset?: number;
  year?: string;
  fieldsOfStudy?: string[];
  minCitationCount?: number;
  venue?: string;
  author?: string;
};

type ListInput = {
  paperId: string;
  limit?: number;
  offset?: number;
};

type SearchPapersOutput = {
  query: string;
  total: number;
  offset: number;
  limit: number;
  data: MinimalPaper[];
};

type BatchOutput = {
  requested: number;
  returned: number;
  data: MinimalPaper[];
};

type LinkedPapersOutput = {
  paperId: string;
  total: number;
  offset: number;
  limit: number;
  data: MinimalPaper[];
};

export class SemanticScholarClient {
  private readonly apiKey: string;
  private readonly semaphore: Semaphore;

  constructor(apiKey?: string) {
    this.apiKey = (apiKey ?? "").trim();
    this.semaphore = new Semaphore(this.apiKey ? 3 : 1);
  }

  async searchPapers(input: SearchPapersInput): Promise<SearchPapersOutput> {
    const limit = input.limit ?? 20;
    const offset = input.offset ?? 0;

    const query: QueryParams = {
      query: input.query,
      limit,
      offset,
      fields: MINIMAL_FIELDS
    };

    if (input.year) {
      query.year = input.year;
    }
    if (input.fieldsOfStudy && input.fieldsOfStudy.length > 0) {
      query.fieldsOfStudy = input.fieldsOfStudy.join(",");
    }
    if (typeof input.minCitationCount === "number") {
      query.minCitationCount = input.minCitationCount;
    }
    if (input.venue) {
      query.venue = input.venue;
    }
    if (input.author) {
      query.author = input.author;
    }

    const response = await this.requestJson<Record<string, unknown>>("/paper/search", { query });
    const data = Array.isArray(response.data) ? response.data : [];

    return {
      query: input.query,
      total: typeof response.total === "number" ? response.total : data.length,
      offset,
      limit,
      data: data.map((item) => shapeMinimalPaper(item)).filter((paper) => paper.paperId)
    };
  }

  async getPaper(paperId: string): Promise<DetailedPaper> {
    const response = await this.requestJson<unknown>(`/paper/${encodeURIComponent(paperId)}`, {
      query: { fields: DETAILED_FIELDS }
    });
    return shapeDetailedPaper(response);
  }

  async getPaperBatch(ids: string[]): Promise<BatchOutput> {
    const response = await this.requestJson<unknown[]>("/paper/batch", {
      method: "POST",
      query: { fields: MINIMAL_FIELDS },
      body: { ids }
    });

    const shaped = Array.isArray(response)
      ? response.map((item) => shapeMinimalPaper(item)).filter((paper) => paper.paperId)
      : [];

    return {
      requested: ids.length,
      returned: shaped.length,
      data: shaped
    };
  }

  async getCitations(input: ListInput): Promise<LinkedPapersOutput> {
    const limit = input.limit ?? 25;
    const offset = input.offset ?? 0;

    const response = await this.requestJson<Record<string, unknown>>(
      `/paper/${encodeURIComponent(input.paperId)}/citations`,
      {
        query: {
          limit,
          offset,
          fields: CITATIONS_FIELDS
        }
      }
    );

    const data = Array.isArray(response.data) ? response.data : [];
    const papers = data.map((edge) => shapeCitationEdge(edge)).filter((paper): paper is MinimalPaper => Boolean(paper));

    return {
      paperId: input.paperId,
      total: typeof response.total === "number" ? response.total : papers.length,
      offset,
      limit,
      data: papers
    };
  }

  async getReferences(input: ListInput): Promise<LinkedPapersOutput> {
    const limit = input.limit ?? 25;
    const offset = input.offset ?? 0;

    const response = await this.requestJson<Record<string, unknown>>(
      `/paper/${encodeURIComponent(input.paperId)}/references`,
      {
        query: {
          limit,
          offset,
          fields: REFERENCES_FIELDS
        }
      }
    );

    const data = Array.isArray(response.data) ? response.data : [];
    const papers = data
      .map((edge) => shapeReferenceEdge(edge))
      .filter((paper): paper is MinimalPaper => Boolean(paper));

    return {
      paperId: input.paperId,
      total: typeof response.total === "number" ? response.total : papers.length,
      offset,
      limit,
      data: papers
    };
  }

  private async requestJson<T>(
    path: string,
    options: {
      method?: "GET" | "POST";
      query?: QueryParams;
      body?: unknown;
    }
  ): Promise<T> {
    const method = options.method ?? "GET";

    let lastRetryAfterSeconds = 30;

    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt += 1) {
      const url = new URL(`${BASE_URL}${path}`);
      if (options.query) {
        for (const [key, value] of Object.entries(options.query)) {
          if (value !== undefined && value !== null) {
            url.searchParams.set(key, String(value));
          }
        }
      }

      const headers: Record<string, string> = {
        Accept: "application/json"
      };

      if (this.apiKey) {
        headers["x-api-key"] = this.apiKey;
      }

      if (method === "POST") {
        headers["Content-Type"] = "application/json";
      }

      const response = await this.semaphore.run(async () =>
        fetch(url.toString(), {
          method,
          headers,
          body: method === "POST" ? JSON.stringify(options.body ?? {}) : undefined
        })
      );

      if (response.ok) {
        return (await response.json()) as T;
      }

      const rawBody = await response.text();
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable) {
        throw new Error(
          `Semantic Scholar request failed (${response.status}): ${sanitizeBodyPreview(rawBody)}`
        );
      }

      lastRetryAfterSeconds = parseRetryAfterSeconds(response.headers.get("retry-after"));
      if (attempt === MAX_RETRY_ATTEMPTS - 1) {
        break;
      }

      const expBackoff = Math.min((2 ** attempt) * 500, MAX_BACKOFF_MS);
      const jitter = Math.floor(Math.random() * 250);
      const rateLimitDelay = lastRetryAfterSeconds * 1000;
      const waitMs = Math.max(expBackoff + jitter, rateLimitDelay);
      await sleep(waitMs);
    }

    throw new RateLimitedError(lastRetryAfterSeconds);
  }
}

export function normalizeClientError(error: unknown): Record<string, unknown> {
  if (error instanceof RateLimitedError) {
    return {
      error: "rate_limited",
      retryAfterSeconds: error.retryAfterSeconds
    };
  }

  if (error instanceof Error) {
    return {
      error: "request_failed",
      message: error.message
    };
  }

  return {
    error: "unknown_error",
    message: "Unexpected error"
  };
}
