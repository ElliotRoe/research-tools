const MAX_ABSTRACT_CHARS = 2000;
const MINIMAL_FIELD_LIST = [
    "paperId",
    "title",
    "year",
    "authors.name",
    "citationCount",
    "venue",
    "tldr"
];
const DETAILED_FIELD_LIST = [
    ...MINIMAL_FIELD_LIST,
    "abstract",
    "referenceCount",
    "fieldsOfStudy",
    "openAccessPdf"
];
export const MINIMAL_FIELDS = MINIMAL_FIELD_LIST.join(",");
export const DETAILED_FIELDS = DETAILED_FIELD_LIST.join(",");
const LINKED_PAPER_FIELD_LIST = [
    "paperId",
    "title",
    "year",
    "authors",
    "citationCount",
    "venue"
];
export const CITATIONS_FIELDS = LINKED_PAPER_FIELD_LIST.join(",");
export const REFERENCES_FIELDS = LINKED_PAPER_FIELD_LIST.join(",");
function safeString(value) {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}
function safeNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function truncateText(value, maxChars) {
    if (value === null) {
        return null;
    }
    if (value.length <= maxChars) {
        return value;
    }
    return `${value.slice(0, maxChars - 3)}...`;
}
function formatAuthors(rawAuthors) {
    if (!Array.isArray(rawAuthors)) {
        return [];
    }
    const names = rawAuthors
        .map((author) => {
        if (!author || typeof author !== "object") {
            return null;
        }
        return safeString(author.name);
    })
        .filter((name) => Boolean(name));
    if (names.length <= 3) {
        return names;
    }
    const extraCount = names.length - 3;
    return [...names.slice(0, 3), `et al. (${extraCount} more)`];
}
function basePaperShape(raw) {
    return {
        paperId: safeString(raw.paperId) ?? "",
        title: safeString(raw.title) ?? "Untitled",
        year: safeNumber(raw.year),
        authors: formatAuthors(raw.authors),
        citationCount: safeNumber(raw.citationCount) ?? 0,
        venue: safeString(raw.venue),
        tldr: raw.tldr && typeof raw.tldr === "object"
            ? safeString(raw.tldr.text)
            : null
    };
}
export function shapeMinimalPaper(raw) {
    const paper = raw && typeof raw === "object" ? raw : {};
    return basePaperShape(paper);
}
export function shapeDetailedPaper(raw) {
    const paper = raw && typeof raw === "object" ? raw : {};
    const minimal = basePaperShape(paper);
    const fieldsOfStudy = Array.isArray(paper.fieldsOfStudy)
        ? paper.fieldsOfStudy.filter((field) => typeof field === "string")
        : [];
    let openAccessPdfUrl = null;
    if (paper.openAccessPdf && typeof paper.openAccessPdf === "object") {
        openAccessPdfUrl = safeString(paper.openAccessPdf.url);
    }
    return {
        ...minimal,
        abstract: truncateText(safeString(paper.abstract), MAX_ABSTRACT_CHARS),
        referenceCount: safeNumber(paper.referenceCount),
        fieldsOfStudy,
        openAccessPdfUrl
    };
}
export function shapeCitationEdge(rawEdge) {
    if (!rawEdge || typeof rawEdge !== "object") {
        return null;
    }
    const citingPaper = rawEdge.citingPaper;
    if (!citingPaper || typeof citingPaper !== "object") {
        return null;
    }
    const shaped = shapeMinimalPaper(citingPaper);
    return shaped.paperId ? shaped : null;
}
export function shapeReferenceEdge(rawEdge) {
    if (!rawEdge || typeof rawEdge !== "object") {
        return null;
    }
    const citedPaper = rawEdge.citedPaper;
    if (!citedPaper || typeof citedPaper !== "object") {
        return null;
    }
    const shaped = shapeMinimalPaper(citedPaper);
    return shaped.paperId ? shaped : null;
}
