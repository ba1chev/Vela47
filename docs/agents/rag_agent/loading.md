# Loading

Before a document can be chunked it has to be text. Loading turns what a user sends, a file or a URL, into plain text with paragraphs separated by blank lines and headings written as Markdown `#` lines, which is what the chunker and the section metadata read. Everything that arrives is treated as hostile: a file that cannot be read is refused with a sentence that says why, and the size of every stage is bounded.

It runs once per document, at upload, inside `KnowledgeIngestion`, before `RagIndexer`:

1. Receive the bytes, from the request body or from the web.
2. Resolve the format and pick a loader.
3. Extract the text.
4. Check the text against the limits, then index and store it.

## Two ways in

**Upload.** `POST /api/knowledge` takes a JSON body with a `title` (1 to 200 characters, normally the file name) and exactly one of two contents. A file that already is text (plain text, Markdown, CSV, an HTML page) is sent as its text in `content`. A PDF or a Word document is sent as its bytes, base64 encoded, in `content_base64`, with the media type the browser gave it in `content_type`. Both or neither is a validation error (422). Base64 that does not decode is 400.

Text sent in `content` is encoded to UTF-8 and read by the HTML loader when its format resolves to HTML, and by the text loader otherwise. Bytes sent in `content_base64` go to whichever loader the format resolves to.

**URL import.** `POST /api/knowledge/url` takes a `url` (up to 2,000 characters) and an optional `title`. The server fetches it with the same `WebFetcher` the deep agent uses, and the format is resolved from the final URL and the response's `Content-Type`; a charset in that header is passed to the loader. The document is listed under the given title, else the title the page declares, else the final URL, cut to 200 characters.

Every hop of the fetch, redirects included, goes through `WebAddressGuard`. Only `http` and `https` pass, URLs with a user name or password are refused, and every address the host resolves to must be public: private, loopback, link-local, shared, multicast and reserved ranges are refused, also when an IPv4 address is embedded in an IPv6 one (IPv4-mapped, 6to4, Teredo, NAT64). The request then goes to the approved address with the original name in the `Host` header and as the TLS server name, so the name cannot be rebound between the check and the connection. Proxy settings are ignored. Redirects are followed by hand, at most 5, with a 10 s timeout on each request and a 30 s deadline for the whole read. A fetch that fails, is refused or answers with a status of 400 or more is 400.

**Streaming.** Both routes take `?stream=true`. The response is then `201` with `text/event-stream` from the start: each trace event is relayed as a `trace` frame while the document is processed, and the stream ends with a `document` frame (the document and the owner's new usage) or an `error` frame holding the status and the reason. Without it the route answers with the same JSON or the HTTP status.

## Resolving the format

`resolve_loader_type` asks the media type first, because a URL often has no extension. `text/html` and `application/xhtml+xml` mean HTML, `application/pdf` PDF, the Word media type DOCX, and JSON, XML, YAML and NDJSON types, like every `text/*` type, mean text. An empty or generic type such as `application/octet-stream` says nothing and falls through to the name, whose extension (after any query string or fragment) is looked up: `.html`, `.htm`, `.xhtml` for HTML, `.pdf`, `.docx`, and `.txt`, `.text`, `.md`, `.markdown`, `.rst`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.log`, `.xml`, `.yaml`, `.yml`, `.ini` and `.toml` for text. Neither known is 415.

## The loaders

All four take bytes and return a `LoaderDocument`. A file they cannot read raises `ValueError`, which becomes 400 with the loader's reason.

**Text.** Decodes with the declared charset when there is one and it works, else UTF-8 (a byte order mark is dropped), else cp1252 with every undecodable byte replaced by U+FFFD. The text is then tidied: line endings become `\n`, trailing spaces are removed, and three or more line breaks collapse to one blank line.

**HTML.** Looks for a charset in the header, then in a `<meta charset>` within the first 4,096 bytes, then decodes as above. A single pass of the standard library's `HTMLParser` keeps headings (as `#` lines by level), paragraphs, list items (as `- ` lines), table rows (cells joined by ` | `) and preformatted blocks with their indentation. Scripts, styles, SVG and canvas, navigation, footers, asides, forms, buttons, dialogs and frames are dropped whole, and so are elements with a navigation, banner, contentinfo, complementary or search role and elements marked `hidden` or `aria-hidden="true"`. When the text inside `<main>` or `<article>` is at least 30% of the page's text, that part is used alone. The page's `<title>` becomes the document's title.

**PDF.** Reads the text layer of each page with pypdf and joins the pages with a blank line, rejoining words hyphenated across a line break. An encrypted PDF is opened when it has no user password and refused otherwise. A PDF with no text at all, typically a scan, is refused rather than indexed as empty, since there is no OCR. Any error inside pypdf becomes "not a readable PDF". The title comes from the PDF's metadata.

**Word.** A `.docx` is a zip archive, so the declared uncompressed sizes of its entries are added up first, and an archive that would inflate beyond 64 MB is refused before anything is parsed. A file that is not a zip is refused too. python-docx then reads paragraphs and tables in document order, so a table stays in its section. The `Title` style becomes a `#` line and `Heading n` a line of n `#` (at most six), list styles become `- ` lines, and table rows have their cells joined by ` | `, a merged cell that repeats its neighbour written once. The title comes from the document's core properties.

`LoaderDocument.details` records what the loader saw, for the trace only: the declared and used encodings and the replaced characters (text); the header and `<meta>` encodings, the encoding used and the length of the markup (HTML); the pages, the pages that held text, the characters of each page, whether it was encrypted and how many hyphenations were joined (PDF); the inflated size, paragraphs, tables, headings and list items (Word).

## Limits

Three limits apply, at three points:

- **The raw file**, before extraction: 8 MB. An upload is checked after base64 decoding, and a URL import is fetched with this as its byte limit; a page cut at it is refused. Over it is 413.
- **The extracted text of one document**: 512 KB in UTF-8. Every chunk is embedded before the request returns, so this also bounds how long an upload takes. Over it is 413; no text at all is 400.
- **All of an owner's text**: 2 MB in UTF-8, the sum of the stored documents' text. All of an owner's chunks are loaded for every question, so this bounds the cost of a search. A document that does not fit is 413.

A failure while chunking or embedding is 502.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Raw upload or fetched file | 8 × 1024 × 1024 bytes | `Config.knowledge_max_upload_bytes` |
| Extracted text per document | 512 × 1024 bytes | `Config.knowledge_max_file_bytes` |
| Text per owner | 2 × 1024 × 1024 bytes | `Config.knowledge_max_owner_bytes` |
| Title | 1 to 200 characters | `UploadKnowledgeRequest`, `KnowledgeDocument` |
| Bytes searched for `<meta charset>` | 4,096 | `LoaderHtml.CHARSET_SCAN_BYTES` |
| Share of the page `<main>` must hold | 0.3 | `LoaderHtmlParser.MAIN_SHARE` |
| Uncompressed size of a `.docx` | 64 × 1024 × 1024 bytes | `LoaderDocx.MAX_UNCOMPRESSED_BYTES` |
| Redirects, timeout per request, deadline | 5, 10 s, 30 s | `WebFetcher` |

## Code

| File | Class |
|---|---|
| `app/server/routes/knowledge_routes/knowledge_routes.py` | `knowledge_router`: the upload and import routes, streamed or not |
| `app/server/knowledge/knowledge_ingestion.py` | `KnowledgeIngestion`: receive or fetch, extract, check the limits, index, store |
| `app/intelligence/loaders/loader_type_resolver.py` | `resolve_loader_type`: media type first, then extension |
| `app/intelligence/loaders/loader_text.py` | `LoaderText` |
| `app/intelligence/loaders/loader_html.py`, `loader_html_parser.py` | `LoaderHtml`, `LoaderHtmlParser` |
| `app/intelligence/loaders/loader_pdf.py` | `LoaderPdf` |
| `app/intelligence/loaders/loader_docx.py` | `LoaderDocx` |
| `app/intelligence/loaders/loader_document.py` | `LoaderDocument`: text, title, loader type, details |
| `app/intelligence/web/web_fetcher/web_fetcher.py` | `WebFetcher`: the guarded fetch |
| `app/intelligence/web/web_fetcher/web_address_guard.py` | `WebAddressGuard`: public addresses only |

Loaders are built by `LoadersFactory` from a `LoaderType`, so another format is a new class and a registry entry.

Tests: `tests/unit/loaders/`, `tests/unit/web/test_web_fetcher.py` and `test_web_address_guard.py`, and `tests/unit/server/test_server_knowledge.py`.

## Trace

An upload is a pipeline of its own. The Receive layer records the request (title, media type, bytes, text or base64), the resolved format and the upload limit; a URL import has a Fetch layer instead, with one step per hop holding the address check (every resolved address and its verdict), the status and the headers, followed by the title chosen. The Extraction layer holds the loader, the declared title, the characters, words, lines and paragraphs of the text, its first 1,000 characters and the loader's details. The Validation layer shows the text against the per-document limit and the owner's storage left. The trace is stored with the document and can be read again from `GET /api/knowledge/{document_id}/trace`.
