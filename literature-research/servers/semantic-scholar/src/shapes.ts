export type MinimalPaper = {
  paperId: string;
  title: string;
  year: number | null;
  authors: string[];
  citationCount: number;
  venue: string | null;
  tldr: string | null;
};

export type DetailedPaper = MinimalPaper & {
  abstract: string | null;
  referenceCount: number | null;
  fieldsOfStudy: string[];
  openAccessPdfUrl: string | null;
};

const MAX_ABSTRACT_CHARS = 2000;

const MINIMAL_FIELD_LIST = [
  "paperId",
  "title",
  "year",
  "authors.name",
  "citationCount",
  "venue",
  "tldr"
] as const;

const DETAILED_FIELD_LIST = [
  ...MINIMAL_FIELD_LIST,
  "abstract",
  "referenceCount",
  "fieldsOfStudy",
  "openAccessPdf"
] as const;

export const MINIMAL_FIELDS = MINIMAL_FIELD_LIST.join(",");
export const DETAILED_FIELDS = DETAILED_FIELD_LIST.join(",");

const LINKED_PAPER_FIELD_LIST = [
  "paperId",
  "title",
  "year",
  "authors",
  "citationCount",
  "venue"
] as const;

export const CITATIONS_FIELDS = LINKED_PAPER_FIELD_LIST.join(",");
export const REFERENCES_FIELDS = LINKED_PAPER_FIELD_LIST.join(",");

function safeString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function safeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function truncateText(value: string | null, maxChars: number): string | null {
  if (value === null) {
    return null;
  }

  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars - 3)}...`;
}

function formatAuthors(rawAuthors: unknown): string[] {
  if (!Array.isArray(rawAuthors)) {
    return [];
  }

  const names = rawAuthors
    .map((author) => {
      if (!author || typeof author !== "object") {
        return null;
      }

      return safeString((author as { name?: unknown }).name);
    })
    .filter((name): name is string => Boolean(name));

  if (names.length <= 3) {
    return names;
  }

  const extraCount = names.length - 3;
  return [...names.slice(0, 3), `et al. (${extraCount} more)`];
}

function basePaperShape(raw: Record<string, unknown>): MinimalPaper {
  return {
    paperId: safeString(raw.paperId) ?? "",
    title: safeString(raw.title) ?? "Untitled",
    year: safeNumber(raw.year),
    authors: formatAuthors(raw.authors),
    citationCount: safeNumber(raw.citationCount) ?? 0,
    venue: safeString(raw.venue),
    tldr:
      raw.tldr && typeof raw.tldr === "object"
        ? safeString((raw.tldr as { text?: unknown }).text)
        : null
  };
}

export function shapeMinimalPaper(raw: unknown): MinimalPaper {
  const paper = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return basePaperShape(paper);
}

export function shapeDetailedPaper(raw: unknown): DetailedPaper {
  const paper = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const minimal = basePaperShape(paper);

  const fieldsOfStudy = Array.isArray(paper.fieldsOfStudy)
    ? paper.fieldsOfStudy.filter((field): field is string => typeof field === "string")
    : [];

  let openAccessPdfUrl: string | null = null;
  if (paper.openAccessPdf && typeof paper.openAccessPdf === "object") {
    openAccessPdfUrl = safeString((paper.openAccessPdf as { url?: unknown }).url);
  }

  return {
    ...minimal,
    abstract: truncateText(safeString(paper.abstract), MAX_ABSTRACT_CHARS),
    referenceCount: safeNumber(paper.referenceCount),
    fieldsOfStudy,
    openAccessPdfUrl
  };
}

export function shapeCitationEdge(rawEdge: unknown): MinimalPaper | null {
  if (!rawEdge || typeof rawEdge !== "object") {
    return null;
  }

  const citingPaper = (rawEdge as { citingPaper?: unknown }).citingPaper;
  if (!citingPaper || typeof citingPaper !== "object") {
    return null;
  }

  const shaped = shapeMinimalPaper(citingPaper);
  return shaped.paperId ? shaped : null;
}

export function shapeReferenceEdge(rawEdge: unknown): MinimalPaper | null {
  if (!rawEdge || typeof rawEdge !== "object") {
    return null;
  }

  const citedPaper = (rawEdge as { citedPaper?: unknown }).citedPaper;
  if (!citedPaper || typeof citedPaper !== "object") {
    return null;
  }

  const shaped = shapeMinimalPaper(citedPaper);
  return shaped.paperId ? shaped : null;
}
