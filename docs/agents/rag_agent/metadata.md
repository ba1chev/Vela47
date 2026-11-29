# Metadata

Every chunk's vector is stored with what is known about it besides its text: where in the document it came from, the section it sits in, the general topic it is closest to and the words that set it apart. It is worked out once, when the document is indexed, so anything that reads a search result later gets it without another model call. Today little of it is read (see below); it is there so that reranking and generation can use it without indexing the documents again.

It runs inside `RagIndexer` as the Metadata layer, after the chunks are embedded. `RagMetadataAttacher` places every chunk in the text, then runs three extractors one after another, each filling one field of the chunk's `VectorDbMemoryMetadata`:

1. Place each chunk in the document (source span).
2. Section: the heading path above it.
3. Topic: the nearest of 100 general topics.
4. Keywords: the words that best say what it is about.

Section and topic cost no model call. Keywords cost one embedding batch per document.

## Source span

Chunks are verbatim slices of the text, so each one is found with a string search that starts just after where the previous chunk started; a chunk not found there is searched for in the whole text. Its `source` holds the document id, the title, the chunk's position and the span (`start`, `end`) of the text it is. A chunk that is not in the text at all keeps no span. Since a chunk's neighbours are the chunks whose spans touch it, a passage could be widened after it is found without storing the document whole; nothing does that yet.

## Section

Every loader writes headings as Markdown `#` lines (HTML and Word headings included), so the section is read from them. Lines inside fenced code (```` ``` ```` or `~~~`) are skipped, so a `# comment` is never a heading, and closing hashes are not part of a title.

At any position in the text the heading path is the chain of headings above it, where a heading closes every earlier heading of its own level or deeper. A chunk's section is the part that the paths at its first and last line of text have in common, compared heading by heading rather than by title, joined by ` › `:

```text
Operations Runbook › Error codes
```

So a chunk inside one subsection keeps its whole path, a chunk spanning two subsections is named by their parent, and headings at either edge of a chunk are not counted as its text. A chunk that begins before the first heading, or that has no span, has no section. PDF and plain text carry no `#` lines unless the author wrote them, so their chunks usually have none.

## Topic

The topic register, `rag_topic_register.py`, is one Python dict of 100 general topics, from "Software Development" and "Cybersecurity" to "Medicine and Healthcare". Each topic has a hand-written text and a vector for every environment's embedding model (`qwen3-embedding:0.6b` and `amazon.titan-embed-text-v2:0`), stored as base64 of little-endian float32, about a fifth of the size of a written-out list.

Vectors are never written by hand. `build_topic_register()` embeds every topic's text with the chosen backends (Bedrock in `eu-central-1`) and writes the file back, keeping the vectors of models it was not given. Topics are embedded as queries and chunks as passages, so an asymmetric model compares them the way it was trained to: on `qwen3-embedding` a topic carries the instruction below, and Titan takes the text as it is.

```text
Instruct: Given a topic, retrieve passages that are about it
Query: <topic text>
```

At startup `RagTopicIndex` decodes the vectors of the environment's embedding model and scales them to unit length. A register that lacks that model's vector for any topic stops the server from starting, because a chunk's vector only compares with vectors of the model that made it. For each chunk the extractor reuses the vector the chunk was indexed under, so the topic is a dot product per topic and no model call. The topic with the highest cosine similarity is kept in `topic`, and the similarity in `topic_score`.

The score is kept rather than used to cut weak matches at a threshold: cosine scales differ between embedding models, so only a reader comparing chunks of one model can tell a weak match from a strong one.

## Keywords

Keywords are chosen in two passes.

**Candidates by BM25.** The document is split into sentences, after `.`, `!`, `?` or `…` followed by whitespace and at every line break, and each sentence counts as one document for BM25. Words are Unicode word tokens of at least three characters; bare numbers are left out, while words with digits in them, such as an error code `E1042`, are kept. There is no stop word list, in any language. For a word with frequency $f$ in the chunk, found in $n$ of the $N$ sentences:

$$
\mathrm{score} = \frac{f\,(k_1 + 1)}{f + k_1} \cdot \ln\Big(1 + \frac{N - n + 0.5}{n + 0.5}\Big), \qquad k_1 = 1.5
$$

The 15 best become the chunk's candidates. Words common in the chunk and rare in the document come first.

**Kept by meaning.** A one-chunk document gives those statistics nothing to compare, and there they ranked words such as "means" and "every" first. So the candidates of all chunks, deduplicated, are embedded once per document in one batch, and each chunk keeps the 5 candidates whose vectors are closest to its own. A keyword is written as the document first writes it, so an acronym keeps its capitals.

## What uses it

Only part of it reaches a run. The answer's sources carry each passage's document id, chunk index and section. The security layer names a candidate by its title and chunk position, and so does the deep agent's `search_documents` tool. Topic, topic score, keywords and the span are stored in columns of `knowledge_chunks` and shown in the upload's trace, but retrieval, reranking and generation do not read them yet.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Topics in the register | 100 | `RAG_TOPIC_REGISTER` |
| Section separator | ` › ` | `RagMetadataExtractorSection.SEPARATOR` |
| BM25 candidates per chunk | 15 | `RagMetadataExtractorKeywords` |
| Keywords kept per chunk | 5 | `RagMetadataAttacher`, `RagMetadataExtractorKeywords` |
| Shortest keyword | 3 characters | `RagMetadataExtractorKeywords.MIN_CHARS` |
| BM25 $k_1$ | 1.5 | `RagMetadataExtractorKeywords.K1` |
| Region of the Titan topic vectors | `eu-central-1` | `TOPIC_REGISTER_AWS_REGION` |

## Measured

Embedding topics as queries and chunks as passages separated the topics better on `qwen3-embedding` than embedding both as passages. The price of the metadata is the keyword batch: the project's 63 KB technical documentation (103 chunks, 1,357 candidate words) takes about 32 s to index in development instead of 19 s. Whether the metadata improves retrieval or answers has not been measured, since nothing reads it yet.

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/rag_agent/rag_metadata/rag_metadata_attacher.py` | `RagMetadataAttacher`: places the chunks and runs the extractors |
| `app/intelligence/agents/rag_agent/rag_metadata/rag_metadata_extractor_section.py` | `RagMetadataExtractorSection` |
| `app/intelligence/agents/rag_agent/rag_metadata/rag_metadata_extractor_topic.py` | `RagMetadataExtractorTopic` |
| `app/intelligence/agents/rag_agent/rag_metadata/rag_metadata_extractor_keywords.py` | `RagMetadataExtractorKeywords` |
| `app/intelligence/agents/rag_agent/rag_metadata/rag_topic_register/rag_topic_register.py` | `RAG_TOPIC_REGISTER`: the topics and their vectors |
| `app/intelligence/agents/rag_agent/rag_metadata/rag_topic_register/rag_topic_index.py` | `RagTopicIndex`: the register for one model, nearest topic |
| `app/intelligence/agents/rag_agent/rag_metadata/rag_topic_register/rag_topic_register_writer.py` | `RagTopicRegisterWriter`: embeds the topics and writes the file |
| `app/server/builders/topic_register_builder/topic_register_builder.py` | `build_topic_register`: the writer for the chosen backends |
| `app/intelligence/memory/vector_db_memory/vector_db_memory_metadata.py` | `VectorDbMemoryMetadata`: section, topic, score, keywords |
| `app/intelligence/memory/vector_db_memory/vector_db_memory_source.py` | `VectorDbMemorySource`: document, chunk, span |

The extractors are built by a factory from their type (`RagMetadataType`), so another kind of metadata is a new class, a registry entry and a field.

Tests: `tests/unit/agents/rag_agent/test_rag_metadata.py`, `test_rag_topic_register.py` and `test_rag_indexer.py`, and `tests/unit/server/builders/test_topic_register_builder.py`.

## Trace

The Metadata layer of an upload starts with the placement: how many chunks were found verbatim and the span of each. Each extractor is a step: Section with how many chunks sit under a heading and the distinct sections, Topic with the three most common topics, the count of every topic and the minimum, mean and maximum score, Keywords with how many were kept, how many are distinct and the keywords of every chunk. The layer ends with the chunk table: every chunk's length, span, section, topic and score, keywords and text.
